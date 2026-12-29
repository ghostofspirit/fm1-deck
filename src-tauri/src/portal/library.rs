// Download only on request. Store each release independently of the volatile catalog
// cache. A digest names a record, never an arbitrary path passed by a webview.
use super::*;
use std::io::Write;
use std::path::{Path, PathBuf};
const ERROR: &str = "@deck:libraryError";
const CORRUPT: &str = "@deck:corruptRelease";
fn folder(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|_| ERROR)?
        .join("releases"))
}
fn key(sha: &str) -> Result<&str, String> {
    if sha.len() == 64
        && sha
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
    {
        Ok(sha)
    } else {
        Err(CORRUPT.into())
    }
}
fn write_file(dir: &Path, name: &str, bytes: &[u8]) -> Result<(), String> {
    let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|_| ERROR)?;
    tmp.write_all(bytes).map_err(|_| ERROR)?;
    tmp.as_file().sync_all().map_err(|_| ERROR)?;
    tmp.persist(dir.join(name)).map_err(|_| ERROR)?;
    Ok(())
}
fn store(dir: &Path, f: &Value, bytes: &[u8]) -> Result<Value, String> {
    let digest = key(f["sha256"].as_str().ok_or(CORRUPT)?)?;
    check(bytes, f)?;
    let id = f["id"].as_str().ok_or(CORRUPT)?;
    if let Some((known, _)) = factory(id) {
        if *f != known {
            return Err(CORRUPT.into());
        }
    } else {
        package(f)?;
    }
    fs::create_dir_all(dir).map_err(|_| ERROR)?;
    let meta = serde_json::to_vec(f).map_err(|_| ERROR)?;
    if meta.len() > 65536 {
        return Err(ERROR.into());
    }
    write_file(dir, &format!("{digest}.fwsc"), bytes)?;
    write_file(dir, &format!("{digest}.json"), &meta)?;
    Ok(summary(f))
}
fn summary(f: &Value) -> Value {
    serde_json::json!({"id":f["id"],"name":f["name"],"product":f["product"],"version":f["version"],"sha256":f["sha256"],"size":f["size"],"stock":f["id"].as_str().and_then(factory).is_some()})
}
fn read_bytes(path: &Path, max: u64) -> Result<Vec<u8>, String> {
    let m = fs::symlink_metadata(path).map_err(|_| CORRUPT)?;
    if !m.is_file() || m.len() > max {
        return Err(CORRUPT.into());
    }
    fs::read(path).map_err(|_| CORRUPT.into())
}
fn load(dir: &Path, digest: &str) -> Result<(Value, Vec<u8>, bool), String> {
    key(digest)?;
    let meta = read_bytes(&dir.join(format!("{digest}.json")), 65536)?;
    let f: Value = serde_json::from_slice(&meta).map_err(|_| CORRUPT)?;
    if f["sha256"] != digest {
        return Err(CORRUPT.into());
    }
    let id = f["id"].as_str().ok_or(CORRUPT)?;
    let stock = if let Some((known, _)) = factory(id) {
        if f != known {
            return Err(CORRUPT.into());
        }
        true
    } else {
        package(&f)?;
        // A non-stock package may not impersonate a stock release.
        if STOCK.iter().any(|r| r.1 == f["product"] || r.3 == digest) {
            return Err(CORRUPT.into());
        }
        false
    };
    let bytes = read_bytes(&dir.join(format!("{digest}.fwsc")), 16000000)?;
    check(&bytes, &f)?;
    Ok((f, bytes, stock))
}
#[tauri::command]
pub async fn keep_release(
    app: tauri::AppHandle,
    id: String,
    digest: String,
    version: String,
    progress: tauri::ipc::Channel<String>,
) -> Result<Value, String> {
    let dir = folder(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let (f, bytes, _) = acquire(&id, &digest, &version, &progress)?;
        store(&dir, &f, &bytes)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn list_releases(app: tauri::AppHandle) -> Result<Vec<Value>, String> {
    let dir = folder(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut rows = vec![];
        if dir.exists() {
            for p in fs::read_dir(&dir).map_err(|_| ERROR)?.flatten() {
                let path = p.path();
                if path.extension().is_none_or(|ext| ext != "json") {
                    continue;
                }
                let Some(sha) = path
                    .file_stem()
                    .and_then(|f| f.to_str())
                    .and_then(|f| key(f).ok())
                else {
                    continue;
                };
                rows.push(match load(&dir, sha) {
                    Ok((f, _, _)) => summary(&f),
                    Err(_) => serde_json::json!({"bad":true,"sha256":sha}),
                })
            }
        }
        Ok(rows)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn prepare_saved(app: tauri::AppHandle, digest: String) -> Result<Value, String> {
    let dir = folder(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let (f, bytes, stock) = load(&dir, &digest)?;
        // A saved release keeps its pinned hash after a catalog refresh.
        // If a non-stock record is no longer recognised, require explicit trust.
        let catalog: Value = serde_json::from_str(&cached(&app)).unwrap_or_default();
        let same =
            local_match(&catalog, f["id"].as_str().unwrap_or_default(), &digest).is_ok_and(|r| {
                r["product"] == f["product"] && r["version"] == f["version"] && package(&r).is_ok()
            });
        let custom = !stock && !same;
        if custom && local::inspect(&bytes, &digest).is_none() {
            return Err("@deck:invalidLocal".into());
        }
        stage(f, bytes, stock, custom)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub fn forget_release(app: tauri::AppHandle, digest: String) -> Result<(), String> {
    let dir = folder(&app)?;
    key(&digest)?;
    for ext in ["fwsc", "json"] {
        match fs::remove_file(dir.join(format!("{digest}.{ext}"))) {
            Ok(()) => (),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
            Err(_) => return Err(ERROR.into()),
        }
    }
    Ok(())
}
#[test]
fn rejects_paths_and_wrong_files() {
    let dir = tempfile::tempdir().unwrap();
    let digest = "b".repeat(64);
    for id in ["../bad", &".".repeat(64), &"F".repeat(64), ""] {
        assert!(load(dir.path(), id).is_err())
    }
    let path = dir.path().join(format!("{digest}.json"));
    let (meta, _) = factory("stock16").unwrap();
    fs::write(&path, meta.to_string()).unwrap();
    assert!(load(dir.path(), &digest).is_err());
    assert!(store(dir.path(), &meta, b"bad").is_err());
}

#[test]
fn round_trip_and_tamper() {
    let dir = tempfile::tempdir().unwrap();
    let mut raw = vec![0u8; 4096];
    for i in 0..20 {
        raw[48 * i + 47] = b"FM-1_918".get(i).map_or(125, |b| b + i as u8 + 1);
    }
    let digest = format!("{:x}", Sha256::digest(&raw));
    let f = serde_json::json!({"id":"test","pkg":"fw/test.fwsc","devices":["m-vave-fm-1"],"product":"FM-1_918","chip":"new","beta":false,"size":4096,"sha256":digest});
    store(dir.path(), &f, &raw).unwrap();
    let (meta, bytes, stock) = load(dir.path(), &digest).unwrap();
    assert_eq!(meta, f);
    assert_eq!(bytes, raw);
    assert!(!stock);
    raw[12] ^= 1;
    fs::write(dir.path().join(format!("{digest}.fwsc")), raw).unwrap();
    assert!(load(dir.path(), &digest).is_err());
}

// Keep at most twelve verified preview packages. The offline library and
// installation path never trust a preview cache hit.
fn cache_preview(dir: &Path, digest: &str, data: &[u8]) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|_| ERROR)?;
    write_file(dir, &format!("{digest}.fwsc"), data)?;
    let mut files: Vec<_> = fs::read_dir(dir)
        .map_err(|_| ERROR)?
        .flatten()
        .filter_map(|e| {
            let path = e.path();
            let name = path.file_name()?.to_str()?.strip_suffix(".fwsc")?;
            key(name).ok()?;
            let meta = path.symlink_metadata().ok()?;
            meta.is_file().then_some((meta.modified().ok()?, path))
        })
        .collect();
    files.sort_unstable_by(|a, b| b.cmp(a));
    for (_, file) in files.into_iter().skip(12) {
        let _ = fs::remove_file(file);
    }
    Ok(())
}
#[test]
fn preview_cache_is_bounded() {
    let dir = tempfile::tempdir().unwrap();
    for i in 0..15 {
        cache_preview(dir.path(), &format!("{i:064x}"), &[1; 1000]).unwrap()
    }
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 12);
}

// Count bytes as curl delivers them, including bytes received before a resume.
// Use the catalog size for the whole package. Completion requires verification.
fn receive_preview(
    mut stream: impl std::io::Read,
    bytes: &mut Vec<u8>,
    limit: usize,
    size: usize,
    notify: &impl Fn(u8),
) -> std::io::Result<()> {
    let end = bytes.len() + limit;
    let mut last = 100 * bytes.len() / size;
    let mut buf = [0; 16384];
    loop {
        let n = stream.read(&mut buf)?;
        if n == 0 {
            return Ok(());
        }
        if bytes.len() + n > end {
            return Err(std::io::ErrorKind::InvalidData.into());
        }
        bytes.extend_from_slice(&buf[..n]);
        let percent = 100 * bytes.len() / size;
        if percent > last && percent < 100 {
            last = percent;
            notify(percent as u8);
        }
    }
}
#[test]
fn preview_reports_live_and_resumed_progress() {
    use std::cell::RefCell;
    let samples = RefCell::new(Vec::new());
    let report = |p| samples.borrow_mut().push(p);
    let mut bytes = Vec::new();
    let data = vec![42u8; 65536];
    receive_preview(&data[..32768], &mut bytes, data.len(), data.len(), &report).unwrap();
    receive_preview(&data[32768..], &mut bytes, 32768, data.len(), &report).unwrap();
    assert_eq!(bytes, data);
    assert_eq!(*samples.borrow(), [25, 50, 75]);
    assert!(receive_preview(&data[..2], &mut vec![], 1, data.len(), &report).is_err());
}
// Some connections repeatedly stall after the first few KiB. Only a
// partially received, timed-out download is eligible for a bounded resume.
// Never use the bytes until the complete package passes check().
fn preview_download(url: &str, size: usize, notify: impl Fn(u8)) -> Result<Vec<u8>, String> {
    let fail = "@deck:unavailable";
    let started = Instant::now();
    let mut bytes = Vec::new();
    for _ in 0..=64 {
        let start = bytes.len();
        let limit = if start == 0 {
            size
        } else {
            (size - start).min(16384)
        };
        let remaining = 120u64.saturating_sub(started.elapsed().as_secs());
        if remaining == 0 {
            break;
        }
        let mut req = Command::new("curl");
        req.args([
            "-q",
            "-fsS",
            "--connect-timeout",
            "10",
            "--speed-limit",
            "128",
            "--speed-time",
            "5",
            "--max-time",
            &remaining.to_string(),
            "--max-filesize",
            &limit.to_string(),
        ]);
        if start > 0 {
            req.args(["--range", &format!("{}-{}", start, start + limit - 1)]);
        }
        let mut child = req
            .arg(url)
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::null())
            .spawn()
            .map_err(|_| fail)?;
        let stream = child.stdout.take().expect("piped curl output");
        let read = receive_preview(stream, &mut bytes, limit, size, &notify);
        if read.is_err() {
            let _ = child.kill();
        }
        let status = child.wait().map_err(|_| fail)?;
        read.map_err(|_| fail)?;
        if status.success() {
            if bytes.len() - start != limit {
                return Err(fail.into());
            }
        } else if start != 0
            || status.code() != Some(28)
            || bytes.len() < 4096
            || size - bytes.len() > 64 * 16384
        {
            return Err(fail.into());
        }
        if bytes.len() == size {
            return Ok(bytes);
        }
    }
    Err(fail.into())
}

// Fetch only a catalog package with a matching digest, or use a verified
// local copy. Preview never stages an install or queries the device.
#[tauri::command]
pub async fn preview_package(
    app: tauri::AppHandle,
    id: String,
    digest: String,
    version: String,
    progress: tauri::ipc::Channel<u8>,
) -> Result<tauri::ipc::Response, String> {
    let dir = folder(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        key(&digest)?;
        if let Ok((meta, bytes, _)) = load(&dir, &digest) {
            if meta["id"] == id && meta["version"] == version {
                return Ok(tauri::ipc::Response::new(bytes));
            }
        }
        let raw: Value = serde_json::from_str(&cached(&app)).map_err(|_| CORRUPT)?;
        let f = raw["firmwares"]
            .as_array()
            .and_then(|a| {
                a.iter()
                    .find(|f| f["id"] == id && f["version"] == version && f["sha256"] == digest)
            })
            .ok_or("@deck:changed")?;
        let url = package(f)?;
        let cache = app
            .path()
            .app_cache_dir()
            .map_err(|_| ERROR)?
            .join("previews");
        if let Ok(b) = read_bytes(&cache.join(format!("{digest}.fwsc")), 16000000) {
            if check(&b, f).is_ok() {
                return Ok(tauri::ipc::Response::new(b));
            }
        }
        let bytes = preview_download(&url, f["size"].as_u64().ok_or(CORRUPT)? as usize, |pct| {
            let _ = progress.send(pct);
        })?;
        check(&bytes, f)?;
        let _ = cache_preview(&cache, &digest, &bytes);
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(|e| e.to_string())?
}
