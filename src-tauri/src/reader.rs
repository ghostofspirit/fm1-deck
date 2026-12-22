// Fixed, read-only M-Flasher 0.13.0 interface. Never forward arbitrary CLI arguments.
use super::*;
use std::{
    path::{Path, PathBuf},
    process::Stdio,
    sync::atomic::{AtomicBool, Ordering},
    thread::sleep,
    time::Instant,
};
type Res<T> = Result<T, String>;
static BUSY: AtomicBool = AtomicBool::new(false);
pub fn busy() -> bool {
    BUSY.load(Ordering::SeqCst)
}
struct Guard;
impl Drop for Guard {
    fn drop(&mut self) {
        BUSY.store(false, Ordering::SeqCst)
    }
}

fn helper() -> Res<PathBuf> {
    if Path::new("/.flatpak-info").exists() {
        return Err("@deck:readerSandbox".into());
    }
    let exe = std::env::current_exe().map_err(|_| "@deck:readerMissing")?;
    let dir = exe.parent().ok_or("@deck:readerMissing")?;
    let path = if dir == Path::new("/usr/bin") {
        PathBuf::from("/usr/libexec/fm1-deck/m-flasher")
    } else {
        dir.join("m-flasher")
    };
    let bin = fs::read(&path).map_err(|_| "@deck:readerMissing")?;
    if format!("{:x}", Sha256::digest(bin))
        != "b9893dec7f8b3924160da690d4aac4baa2e62e76f70bf5502b7a8a43615e7666"
    {
        return Err("@deck:readerMissing".into());
    }
    if !Path::new("/sys/class/scsi_generic").exists()
        || ![
            "/etc/udev/rules.d/70-m-flasher.rules",
            "/usr/lib/udev/rules.d/70-fm1-deck.rules",
            "/usr/lib/udev/rules.d/70-m-flasher.rules",
        ]
        .iter()
        .any(|f| Path::new(f).exists())
    {
        return Err("@deck:readerAccess".into());
    }
    Ok(path)
}
fn attr(p: &Path, key: &str) -> String {
    fs::read_to_string(p.join(key))
        .unwrap_or_default()
        .trim()
        .to_owned()
}
fn target(root: &Path) -> Option<(String, String)> {
    if attr(root, "idVendor") != "4c4a" || attr(root, "idProduct") != "8057" {
        return None;
    }
    let generation = attr(root, "devnum");
    if generation.is_empty() {
        return None;
    }
    let mut devices = fs::read_dir("/sys/class/scsi_generic")
        .ok()?
        .flatten()
        .filter_map(|entry| {
            let path = entry.path().join("device").canonicalize().ok()?;
            if !path.starts_with(root)
                || attr(&path, "vendor") != "WL82"
                || attr(&path, "model") != "UBOOT1.00"
            {
                return None;
            }
            Some(format!("/dev/{}", entry.file_name().to_str()?))
        });
    let dev = devices.next()?;
    devices.next().is_none().then_some((dev, generation))
}
fn run(tool: &Path, op: &str, path: &str) -> Res<String> {
    let mut child = Command::new(tool)
        .args([op, "--device", path])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "@deck:readerMissing")?;
    let start = Instant::now();
    loop {
        if let Ok(Some(_)) = child.try_wait() {
            break;
        }
        if start.elapsed() > Duration::from_secs(75) {
            let _ = child.kill();
            let _ = child.wait();
            return Err("@deck:readerFailed".into());
        }
        sleep(Duration::from_millis(100));
    }
    let out = child.wait_with_output().map_err(|_| "@deck:readerFailed")?;
    if !out.status.success() {
        return Err("@deck:readerFailed".into());
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}
fn parse(s: &str) -> Res<(String, String)> {
    let field = |k: &str| {
        s.lines()
            .find_map(|line| {
                line.trim()
                    .strip_prefix(k)?
                    .strip_prefix(' ')
                    .map(str::trim)
            })
            .unwrap_or("")
    };
    let chip = field("flash");
    let uid = field("unit id");
    if field("model") != "FM-1"
        || !matches!(chip, "0x856014" | "0xB36014")
        || uid.len() != 16
        || !uid.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return Err("@deck:readerInvalid".into());
    }
    let bytes: Vec<_> = (0..16)
        .step_by(2)
        .map(|i| u8::from_str_radix(&uid[i..i + 2], 16).unwrap())
        .collect();
    if bytes.iter().all(|b| *b == 0) || bytes.iter().all(|b| *b == 255) {
        return Err("@deck:readerInvalid".into());
    }
    Ok((chip.into(), format!("{:x}", Sha256::digest(bytes))))
}
#[tauri::command]
pub async fn read_flash_id(
    socket: String,
    expected: String,
    progress: tauri::ipc::Channel<String>,
) -> Res<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = portal::lock()?;
        let tool = helper()?;
        BUSY.store(true, Ordering::SeqCst);
        let _guard = Guard;
        let port = transfer::enter_reader(&socket, &expected)?;
        let root = port.usb_root();
        let _ = progress.send("readerWait".into());
        let start = Instant::now();
        let device = loop {
            if let Some(device) = target(root) {
                break device;
            }
            if start.elapsed() > Duration::from_secs(18) {
                return Err("@deck:readerTimeout".into());
            }
            sleep(Duration::from_millis(200));
        };
        sleep(Duration::from_millis(650));
        if target(root).as_ref() != Some(&device) {
            return Err("@deck:connectionChanged".into());
        }
        if fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(&device.0)
            .is_err()
        {
            return Err("@deck:readerAccess".into());
        }
        let _ = progress.send("readerCheck".into());
        let result = run(&tool, "info", &device.0).and_then(|s| parse(&s));
        if target(root).as_ref() != Some(&device) {
            return Err("@deck:connectionChanged".into());
        }
        let _ = progress.send("readerReturn".into());
        run(&tool, "restart", &device.0)?;
        let (chip, unit) = result?;
        let (back, id) = transfer::inspect()?;
        if back.usb_root() != root || !id.starts_with(&expected) {
            return Err("@deck:connectionChanged".into());
        }
        portal::remember_chip(Some((back, u32::from_str_radix(&chip[2..], 16).unwrap())));
        Ok(serde_json::json!({"chip":chip,"unit":unit}))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[test]
fn identify_unit() {
    let good = "  model       FM-1\n  flash       0x856014\n  unit id     0102030405060708\n";
    let (chip, key) = parse(good).unwrap();
    assert_eq!(chip, "0x856014");
    assert_eq!(key.len(), 64);
    for bad in [
        good.replace("FM-1", "SMK-37"),
        good.replace("0102030405060708", "0000000000000000"),
        good.replace("856014", "ABCDEF"),
    ] {
        assert!(parse(&bad).is_err())
    }
}

#[tauri::command]
pub async fn reader_ready() -> Res<()> {
    tauri::async_runtime::spawn_blocking(|| helper().map(|_| ()))
        .await
        .map_err(|e| e.to_string())?
}
