// Audio comes exclusively from the virtual instrument. No capture devices.
// Each chunk leaves a playable PCM file on disk, even during long sessions.
use super::*;
use std::io::{Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::Mutex;

const ERROR: &str = "@deck:wavError";
const RATE: u32 = 44_100;
const MAX_CHUNK: usize = 30 * RATE as usize * 4;
struct Take {
    id: String,
    path: PathBuf,
    file: fs::File,
    bytes: u32,
}
static ACTIVE: Mutex<Option<Take>> = Mutex::new(None);

// A close request may arrive before the first block, or while the last
// block is still in the webview. Defer that request until the writer drains.
const IDLE: u8 = 0;
const SAVING: u8 = 1;
const FINISH: u8 = 2;
static AUDIO: AtomicU8 = AtomicU8::new(IDLE);

pub fn closing(w: &tauri::Window) -> bool {
    match AUDIO.compare_exchange(SAVING, FINISH, Ordering::SeqCst, Ordering::SeqCst) {
        Ok(_) => {
            if w.get_webview_window("main")
                .is_some_and(|view| view.eval("window.finishDeckRecording()").is_ok())
            {
                return true;
            }
            AUDIO.store(IDLE, Ordering::SeqCst);
            false
        }
        Err(state) => state == FINISH,
    }
}

#[tauri::command]
pub fn wav_activity(window: tauri::Window, pending: bool, failed: bool) {
    if pending {
        let _ = AUDIO.compare_exchange(IDLE, SAVING, Ordering::SeqCst, Ordering::SeqCst);
    } else if AUDIO.swap(IDLE, Ordering::SeqCst) == FINISH && !failed {
        // Use the ordinary close path so hardware operations still veto it.
        let _ = window.close();
    }
}

fn folder(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .download_dir()
        .map_err(|_| ERROR)?
        .join("FM1-Recordings"))
}
fn header(bytes: u32) -> [u8; 44] {
    let mut h = *b"RIFF....WAVEfmt ....................data....";
    h[4..8].copy_from_slice(&(bytes + 36).to_le_bytes());
    h[16..20].copy_from_slice(&16u32.to_le_bytes());
    h[20..24].copy_from_slice(&[1, 0, 2, 0]);
    h[24..28].copy_from_slice(&RATE.to_le_bytes());
    h[28..32].copy_from_slice(&(RATE * 4).to_le_bytes());
    h[32..36].copy_from_slice(&[4, 0, 16, 0]);
    h[40..44].copy_from_slice(&bytes.to_le_bytes());
    h
}
fn append(
    dir: &Path,
    active: &mut Option<Take>,
    id: &str,
    offset: u32,
    pcm: &[u8],
    last: bool,
) -> Result<String, String> {
    #[cfg(unix)]
    use std::os::unix::fs::OpenOptionsExt;
    if id.is_empty()
        || id.len() > 100
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
        || pcm.len() > MAX_CHUNK
        || !pcm.len().is_multiple_of(4)
        || (pcm.is_empty() && (!last || offset == 0))
    {
        return Err(ERROR.into());
    }
    let bytes = offset
        .checked_add(pcm.len() as u32)
        .filter(|n| *n <= u32::MAX - 44)
        .ok_or(ERROR)?;
    // A one-shot retrospective clip may be saved during a longer take.
    let mut take = if offset == 0 {
        fs::create_dir_all(dir).map_err(|_| ERROR)?;
        let path = dir.join(format!("FM1-{id}.wav"));
        let mut opts = fs::OpenOptions::new();
        opts.create_new(true).write(true);
        #[cfg(unix)]
        opts.mode(0o600);
        let file = opts.open(&path).map_err(|_| ERROR)?;
        Take {
            id: id.to_owned(),
            path,
            file,
            bytes: 0,
        }
    } else {
        if !active
            .as_ref()
            .is_some_and(|t| t.id == id && t.bytes == offset)
        {
            return Err(ERROR.into());
        }
        active.take().ok_or(ERROR)?
    };
    let result = (|| -> std::io::Result<()> {
        take.file.seek(SeekFrom::Start(44 + offset as u64))?;
        take.file.write_all(pcm)?;
        take.file.rewind()?;
        take.file.write_all(&header(bytes))?;
        if last {
            take.file.sync_all()?
        }
        Ok(())
    })();
    if result.is_err() {
        if offset == 0 {
            let _ = fs::remove_file(&take.path);
        } else {
            let _ = take.file.set_len(44 + offset as u64);
        }
        return Err(ERROR.into());
    }
    let path = take.path.to_string_lossy().into_owned();
    if !last {
        take.bytes = bytes;
        *active = Some(take);
    }
    Ok(path)
}

#[tauri::command]
pub async fn wav_chunk(
    app: tauri::AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<String, String> {
    let get = |key: &str| {
        request
            .headers()
            .get(key)
            .and_then(|v| v.to_str().ok())
            .ok_or(ERROR)
    };
    let id = get("x-take")?.to_owned();
    let offset = get("x-offset")?.parse::<u32>().map_err(|_| ERROR)?;
    let last = get("x-final")? == "1";
    let tauri::ipc::InvokeBody::Raw(raw) = request.body() else {
        return Err(ERROR.into());
    };
    if raw.len() > MAX_CHUNK {
        return Err(ERROR.into());
    }
    let bytes = raw.clone();
    let dir = folder(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut active = ACTIVE.lock().map_err(|_| ERROR)?;
        append(&dir, &mut active, &id, offset, &bytes, last)
    })
    .await
    .map_err(|_| ERROR)?
}

#[tauri::command]
pub fn recordings_folder(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    use gtk::gio::prelude::*;
    let dir = folder(&app)?;
    fs::create_dir_all(&dir).map_err(|_| ERROR)?;
    #[cfg(not(target_os = "linux"))]
    {
        let opener = if cfg!(windows) {
            "explorer.exe"
        } else {
            "/usr/bin/open"
        };
        Command::new(opener).arg(dir).spawn().map_err(|_| ERROR)?;
        Ok(())
    }
    #[cfg(target_os = "linux")]
    {
        let uri = gtk::gio::File::for_path(dir).uri();
        gtk::gio::AppInfo::launch_default_for_uri(&uri, None::<&gtk::gio::AppLaunchContext>)
            .map_err(|_| ERROR.into())
    }
}

#[test]
fn wav_stream_and_clip_are_separate() {
    let d = tempfile::tempdir().unwrap();
    let mut a = None;
    let mut send =
        |id: &str, offset, pcm: &[u8], last| append(d.path(), &mut a, id, offset, pcm, last);
    assert!(send("../escape", 0, &[0; 4], true).is_err());
    assert!(send("test", 0, &[0; 3], true).is_err());
    let file = send("take", 0, &[1; 8], false).unwrap();
    let clip = send("clip", 0, &[7; 12], true).unwrap();
    assert!(send("clip", 0, &[1; 4], true).is_err());
    assert!(send("take", 4, &[2; 4], true).is_err());
    send("take", 8, &[2; 4], true).unwrap();
    let bytes = fs::read(file).unwrap();
    assert_eq!(&bytes[..4], b"RIFF");
    assert_eq!(&bytes[4..8], &48u32.to_le_bytes());
    assert_eq!(&bytes[24..28], &44100u32.to_le_bytes());
    assert_eq!(&bytes[40..44], &12u32.to_le_bytes());
    assert_eq!(&bytes[44..], &[1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2]);
    assert_eq!(&fs::read(clip).unwrap()[44..], &[7; 12]);
}

// Session files are user exports, never input to the firmware writer.
#[tauri::command]
pub fn digest_bytes(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(raw) = request.body() else {
        return Err(ERROR.into());
    };
    if raw.len() > 16 << 20 {
        return Err(ERROR.into());
    }
    Ok(format!("{:x}", Sha256::digest(raw)))
}
#[tauri::command]
pub async fn export_session(
    app: tauri::AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(raw) = request.body() else {
        return Err(ERROR.into());
    };
    if raw.len() > 16 << 20 {
        return Err(ERROR.into());
    }
    let bytes = raw.clone();
    let dir = folder(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let record: Value = serde_json::from_slice(&bytes).map_err(|_| ERROR)?;
        if record["format"] != "fm1-emulator-save" || record["version"] != 1 {
            return Err(ERROR.into());
        }
        fs::create_dir_all(&dir).map_err(|_| ERROR)?;
        let mut file = tempfile::Builder::new()
            .prefix("FM1-")
            .suffix(".fm1save")
            .tempfile_in(&dir)
            .map_err(|_| ERROR)?;
        file.write_all(&bytes)
            .and_then(|_| file.as_file().sync_all())
            .map_err(|_| ERROR)?;
        let (_, path) = file.keep().map_err(|_| ERROR)?;
        Ok(path.to_string_lossy().into_owned())
    })
    .await
    .map_err(|_| ERROR)?
}
