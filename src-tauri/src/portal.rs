#[cfg(deck_hardware)]
mod access;
pub(super) mod library;
use super::*;
#[cfg(deck_hardware)]
pub(super) mod device {
    use super::*;
    use std::sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Mutex,
    };
    use std::time::Instant;
    struct Prepared {
        release: Value,
        needs_word: bool,
        custom: bool,
        ticket: u64,
        created: Instant,
        port: transfer::Port,
        before: String,
        product: String,
        bytes: Vec<u8>,
    }
    static CHIP: Mutex<Option<(transfer::Port, u32)>> = Mutex::new(None);
    pub(crate) fn remember_chip(value: Option<(transfer::Port, u32)>) {
        *CHIP.lock().unwrap() = value;
    }
    static READY: Mutex<Option<Prepared>> = Mutex::new(None);
    static NEXT: AtomicU64 = AtomicU64::new(1);
    static MIDI: Mutex<()> = Mutex::new(());
    static ACTIVE: AtomicBool = AtomicBool::new(false);
    pub fn writing() -> bool {
        ACTIVE.load(Ordering::SeqCst)
    }
    struct Guard;
    impl Drop for Guard {
        fn drop(&mut self) {
            ACTIVE.store(false, Ordering::SeqCst)
        }
    }
    pub fn lock() -> Result<
        (
            std::sync::MutexGuard<'static, ()>,
            std::os::unix::net::UnixDatagram,
        ),
        String,
    > {
        let local = MIDI.try_lock().map_err(|_| "@deck:busy")?;
        Ok((local, access::acquire()?))
    }

    pub(super) fn stage(
        f: Value,
        bytes: Vec<u8>,
        stock: bool,
        custom: bool,
    ) -> Result<Value, String> {
        check(&bytes, &f)?;
        let product = f["product"].as_str().ok_or("@deck:hashError")?.to_owned();
        let mut summary = serde_json::json!({"product":product,"name":f["name"],"version":f["version"],"size":bytes.len()});
        if custom {
            summary["custom"] = true.into();
            summary["digest"] = f["sha256"].clone();
        }
        let _lock = lock()?;
        *READY.lock().unwrap() = None;
        if !stock && !custom && package(&f).is_err() {
            summary["issue"] = "@deck:noPackage".into();
            return Ok(summary);
        }
        let (port, before) = match transfer::inspect() {
            Ok(pair) => pair,
            Err(reason) => {
                summary["issue"] = reason.into();
                return Ok(summary);
            }
        };
        let chip = CHIP
            .lock()
            .unwrap()
            .as_ref()
            .filter(|(device, _)| device == &port)
            .map(|(_, id)| *id);
        let needs_word = confirmation_policy(custom, &product, chip)?;
        summary["needsWord"] = needs_word.into();
        let ticket = NEXT.fetch_add(1, Ordering::SeqCst);
        summary["stock"] = stock.into();
        summary["legacy"] = (stock && product == "FM-1_014").into();
        summary["before"] = before.clone().into();
        summary["ticket"] = ticket.into();
        *READY.lock().unwrap() = Some(Prepared {
            release: f,
            needs_word,
            custom,
            ticket,
            created: Instant::now(),
            port,
            before,
            product,
            bytes,
        });
        Ok(summary)
    }

    #[tauri::command]
    pub async fn prepare(
        id: String,
        digest: String,
        version: String,
        progress: tauri::ipc::Channel<String>,
    ) -> Result<Value, String> {
        tauri::async_runtime::spawn_blocking(move || {
            let (f, bytes, stock) = acquire(&id, &digest, &version, &progress)?;
            stage(f, bytes, stock, false)
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[tauri::command]
    pub async fn prepare_file(
        app: tauri::AppHandle,
        request: tauri::ipc::Request<'_>,
    ) -> Result<Value, String> {
        let id = request
            .headers()
            .get("x-deck-id")
            .and_then(|v| v.to_str().ok())
            .ok_or("@deck:noId")?
            .to_owned();
        let tauri::ipc::InvokeBody::Raw(raw) = request.body() else {
            return Err("@deck:fileError".into());
        };
        if !(960..=16000000).contains(&raw.len()) {
            return Err("@deck:sizeError".into());
        }
        let bytes = raw.clone();
        tauri::async_runtime::spawn_blocking(move || {
            let c: Value = serde_json::from_str(&cached(&app)).map_err(|e| e.to_string())?;
            let digest = format!("{:x}", Sha256::digest(&bytes));
            let f = match local_match(&c, &id, &digest) {
                Ok(f) => f,
                Err(e) if id.is_empty() && e == "@deck:unknown" => {
                    let f = local::inspect(&bytes, &digest).ok_or("@deck:invalidLocal")?;
                    return stage(f, bytes, false, true);
                }
                Err(e) => return Err(e),
            };
            let stock = STOCK.iter().any(|row| row.3 == digest);
            stage(f, bytes, stock, false)
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[tauri::command]
    pub async fn install(
        app: tauri::AppHandle,
        auto_backup: bool,
        ticket: u64,
        confirmation: String,
        custom_confirmed: bool,
        legacy_confirmed: bool,
        flash_id: String,
        progress: tauri::ipc::Channel<String>,
    ) -> Result<Value, String> {
        tauri::async_runtime::spawn_blocking(move || {
            let _lock = lock()?;
            let mut job = READY.lock().unwrap().take().ok_or("@deck:again")?;
            if !allowed_chip(&job.product, &flash_id) {
                return Err("@deck:chipUnknown".into());
            }
            if (job.custom && !custom_confirmed)
                || (job.product == "FM-1_014" && !legacy_confirmed)
                || job.ticket != ticket
                || job.created.elapsed() > Duration::from_secs(300)
                || !confirmed(job.needs_word, auto_backup, &confirmation)
            {
                return Err("@deck:expired".into());
            }
            ACTIVE.store(true, Ordering::SeqCst);
            let _guard = Guard;
            let mut saved = Value::Null;
            if auto_backup {
                let _ = progress.send("backupBegin".into());
                if transfer::selected()? != job.port {
                    return Err("@deck:deviceChanged".into());
                }
                let (socket, _) = transfer::profile_keys(&job.port);
                let short = if job.before.len() > 8 {
                    job.before[..8].to_owned()
                } else {
                    job.before.clone()
                };
                let (report, back) =
                    reader::session(app.clone(), true, None, socket, short, false, &progress)?;
                check_return(&report, &job.before, &job.product)?;
                job.port = back;
                saved = report["saved"].clone();
                let _ = progress.send(format!(
                    "backupOK:{}",
                    report["saved"]["file"].as_str().unwrap_or_default()
                ));
            }
            let _ = progress.send("flashBegin".into());
            transfer::install(&job.port, &job.before, &job.product, &job.bytes, |s| {
                let _ = progress.send(s);
            })?;
            // Cache only the exact bytes that passed the completed transfer. Disk
            // errors here must never turn a successful write into a retry prompt.
            let kept = library::retain_install(&app, &job.release, &job.bytes).is_ok();
            Ok(serde_json::json!({"id":job.product,"saved":saved,"kept":kept}))
        })
        .await
        .map_err(|e| e.to_string())?
    }
}
#[cfg(deck_hardware)]
pub(crate) use device::{lock, remember_chip, writing};
fn package(f: &Value) -> Result<String, String> {
    let pkg = f["pkg"].as_str().unwrap_or_default();
    let file = pkg.strip_prefix("fw/").unwrap_or_default();
    let id = f["product"]
        .as_str()
        .unwrap_or_default()
        .strip_prefix("FM-1_")
        .unwrap_or_default();
    if !file.ends_with(".fwsc")
        || file.contains("..")
        || !file
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-+".contains(&b))
        || !f["devices"]
            .as_array()
            .is_some_and(|a| a.iter().any(|d| d == "m-vave-fm-1"))
        || f["chip"] != "new"
        || f["beta"] != false
        || !f["format"].is_null()
        || !f["loader"].is_null()
        || id.len() < 3
        || !id.bytes().all(|b| b.is_ascii_digit())
        || !f["size"]
            .as_u64()
            .is_some_and(|n| (960..=16000000).contains(&n))
        || !f["sha256"]
            .as_str()
            .is_some_and(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()))
    {
        return Err("@deck:noPackage".into());
    }
    Ok(format!("https://thefirmwarehub.com/{pkg}"))
}
fn download(
    id: &str,
    digest: &str,
    version: &str,
    progress: &tauri::ipc::Channel<String>,
) -> Result<(Value, Vec<u8>), String> {
    let raw = hub::catalog(|pct| {
        let _ = progress.send(format!("catalog:{pct}"));
    })?;
    let c: Value = serde_json::from_str(&raw).map_err(|_| "@deck:catalogError")?;
    let f = selected(&c, id, digest, version)?;
    let url = package(f)?;
    let _ = progress.send("download".into());
    let bytes = hub::firmware(
        &url,
        f["size"].as_u64().ok_or("@deck:noPackage")? as usize,
        |pct| {
            let _ = progress.send(format!("download:{pct}"));
        },
    )?;
    Ok((f.clone(), bytes))
}

fn selected<'a>(c: &'a Value, id: &str, digest: &str, version: &str) -> Result<&'a Value, String> {
    let mut rows = c["firmwares"]
        .as_array()
        .ok_or("@deck:catalogError")?
        .iter()
        .filter(|f| f["id"] == id);
    let f = rows.next().ok_or("@deck:missing")?;
    if rows.next().is_some() || f["version"] != version {
        return Err("@deck:changed".into());
    }
    if f["sha256"] != digest {
        return Err("@deck:packageReplaced".into());
    }
    Ok(f)
}

#[test]
fn same_version_requires_the_selected_digest() {
    let release = serde_json::json!({"id":"jiant","version":"V10.9.62","sha256":"new"});
    let catalog = serde_json::json!({"firmwares":[release]});
    assert_eq!(
        selected(&catalog, "jiant", "new", "V10.9.62").unwrap(),
        &release
    );
    assert_eq!(
        selected(&catalog, "jiant", "old", "V10.9.62").unwrap_err(),
        "@deck:packageReplaced"
    );
    assert_eq!(
        selected(&catalog, "jiant", "new", "V10.9.57").unwrap_err(),
        "@deck:changed"
    );
    let ambiguous = serde_json::json!({"firmwares":[release,release]});
    assert!(selected(&ambiguous, "jiant", "new", "V10.9.62").is_err());
}

// Fixed identifiers and checksums, never mirrored firmware. The vendor URL is mutable.
const STOCK: [(&str, &str, usize, &str, &str); 4] = [
    (
        "stock16",
        "FM-1_016",
        718196,
        "d017fb65e70aca97ee29d944470c3515a74581df5c0576bf70de917c7b2b61d5",
        "https://yms-file-store.oss-cn-hongkong.aliyuncs.com/software/firmware/FM-1.fwsc",
    ),
    (
        "stock15",
        "FM-1_015",
        699956,
        "db1642b2b6fa5c2cccb11ffd13878068bb28601678d3644049f99dc40e7edb8a",
        "https://thefirmwarehub.com/fw/mvave/FM-1_015.fwsc",
    ),
    (
        "stock14",
        "FM-1_014",
        704052,
        "a1adca99b1f9823ff2873292be74877a7a14ca0846fca3d25a23aba2750162d3",
        "https://community.m-vave.com/bbs/api/software?file=FM1.zip",
    ),
    // The mirror calls this directory v13. The vendor snapshot dated June 24
    // and the embedded FM-1_009 marker identify the file as V09.
    (
        "stock09",
        "FM-1_009",
        704084,
        "5b3ac73bdd5ec6c774ecf9be65f51b2575ad67b775f8fb175c7130ea8af687ae",
        "https://raw.githubusercontent.com/AL-255/FM-1-RE/ec832f281ca165a7d5e0722985f3acb1465046d5/firmware-images/v13/raw_fw/FM-1.fwsc",
    ),
];
fn factory(id: &str) -> Option<(Value, &'static str)> {
    let &(key, product, size, digest, url) = STOCK.iter().find(|row| row.0 == id)?;
    Some((
        serde_json::json!({"id":key,"name":"M-VAVE FM-1","version":format!("V{}",&key[5..]),"product":product,"size":size,"sha256":digest}),
        url,
    ))
}

// The July vendor ZIP stores the V14 package as a resource in its Windows
// updater. Read the relevant ZIP member in memory. Never execute the updater.
// If the format changes, fail closed. Only the exact pinned file is accepted.
fn extract_v14(prefix: &[u8]) -> Result<Vec<u8>, String> {
    use std::io::Read;
    const MEMBER: &[u8] = b"M-UPGRADE-FM1/M-UPGRADE-FM1.exe";
    let bad = "@deck:archiveChanged";
    let header = prefix
        .windows(MEMBER.len())
        .position(|v| v == MEMBER)
        .and_then(|i| i.checked_sub(30))
        .ok_or(bad)?;
    let zip = &prefix[header..];
    if &zip[..4] != b"PK\x03\x04" || zip[8..10] != [8, 0] || zip[6] & 1 != 0 {
        return Err(bad.into());
    }
    let start = 30
        + u16::from_le_bytes([zip[26], zip[27]]) as usize
        + u16::from_le_bytes([zip[28], zip[29]]) as usize;
    let compressed = zip.get(start..).ok_or(bad)?;
    let mut member = Vec::new();
    flate2::read::DeflateDecoder::new(compressed)
        .take(2_000_000)
        .read_to_end(&mut member)
        .map_err(|_| bad)?;
    let (f, _) = factory("stock14").unwrap();
    let size = f["size"].as_u64().unwrap() as usize;
    let tag = (size as u32).to_be_bytes();
    for (pos, _) in member
        .windows(4)
        .enumerate()
        .filter(|(_, b)| *b == tag)
        .take(32)
    {
        if let Some(raw) = member.get(pos + 4..pos + 4 + size) {
            if check(raw, &f).is_ok() {
                return Ok(raw.to_vec());
            }
        }
    }
    Err(bad.into())
}
fn fetch_v14(url: &str, progress: &tauri::ipc::Channel<String>) -> Result<Vec<u8>, String> {
    use std::{io::Read, process::Stdio};
    const LIMIT: usize = 4 * 1024 * 1024;
    let mut child = crate::system_curl()
        .args(["-q", "-fsS", "--max-time", "150", url])
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut data = Vec::with_capacity(LIMIT);
    let mut buf = [0; 32768];
    if let Some(mut out) = child.stdout.take() {
        while data.len() < LIMIT {
            let Ok(n) = out.read(&mut buf) else { break };
            if n == 0 {
                break;
            }
            data.extend_from_slice(&buf[..n]);
            if data.len() / 131072 != (data.len() - n) / 131072 {
                let _ = progress.send(format!("archive:{}", data.len().min(LIMIT)));
            }
        }
    }
    let _ = child.kill();
    let _ = child.wait();
    if data.is_empty() {
        return Err("@deck:unavailable".into());
    }
    extract_v14(&data)
}

fn local_match(c: &Value, id: &str, digest: &str) -> Result<Value, String> {
    for (key, _, _, hash, _) in STOCK {
        if hash == digest && (id.is_empty() || key == id) {
            return Ok(factory(key).unwrap().0);
        }
    }
    let rows = c["firmwares"].as_array().ok_or("@deck:catalogError")?;
    let mut found = rows.iter().filter(|f| {
        f["sha256"] == digest
            && (id.is_empty() || f["id"] == id)
            && f["devices"]
                .as_array()
                .is_some_and(|ds| ds.iter().any(|d| d == "m-vave-fm-1"))
    });
    let first = found.next().ok_or(if id.is_empty() {
        "@deck:unknown"
    } else {
        "@deck:wrongFile"
    })?;
    if found.next().is_some() {
        return Err("@deck:ambiguous".into());
    }
    Ok(first.clone())
}

fn acquire(
    id: &str,
    digest: &str,
    version: &str,
    progress: &tauri::ipc::Channel<String>,
) -> Result<(Value, Vec<u8>, bool), String> {
    let (f, bytes, stock) = if let Some((f, url)) = factory(id) {
        let _ = progress.send("download".into());
        let bytes = if id == "stock14" {
            fetch_v14(url, progress)?
        } else {
            fetch(url, "16000000")?
        };
        (f, bytes, true)
    } else {
        let (f, bytes) = download(id, digest, version, progress)?;
        (f, bytes, false)
    };
    let _ = progress.send("verify".into());

    Ok((f, bytes, stock))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn allowlist() {
        let c: Value = serde_json::from_str(SNAP).unwrap();
        let f = c["firmwares"]
            .as_array()
            .unwrap()
            .iter()
            .find(|f| f["id"] == "felucca")
            .unwrap();
        assert!(package(f).is_ok());
        for (k, v) in [
            ("chip", "old"),
            ("format", "area"),
            ("pkg", "fw/../x.fwsc"),
            ("product", "SMK_123"),
            ("loader", "mvave"),
        ] {
            let mut bad = f.clone();
            bad[k] = v.into();
            assert!(package(&bad).is_err())
        }
        let mut bad = f.clone();
        bad["beta"] = true.into();
        assert!(package(&bad).is_err())
    }
}

#[test]
fn local_release_binding() {
    let c: Value = serde_json::from_str(SNAP).unwrap();
    let stock = local_match(&c, "", STOCK[0].3).unwrap();
    assert_eq!(stock["product"], "FM-1_016");
    assert!(local_match(&c, "stock15", STOCK[0].3).is_err());
    assert_eq!(
        factory("stock15").unwrap().0["sha256"],
        c["stock"]["sha256"]
    );
    assert!(local_match(&c, "", "not-a-digest").is_err());
    let f = c["firmwares"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| f["id"] == "felucca")
        .unwrap();
    let digest = f["sha256"].as_str().unwrap();
    assert_eq!(local_match(&c, "", digest).unwrap()["id"], "felucca");
    assert!(local_match(&c, "sloop", digest).is_err());
    let dup = serde_json::json!({"firmwares":[f,f]});
    assert!(local_match(&dup, "", digest).is_err());
}

#[test]
fn invalid_stock_archive() {
    for bytes in [&b""[..], &b"M-UPGRADE-FM1/M-UPGRADE-FM1.exe"[..], &[0; 400]] {
        assert!(extract_v14(bytes).is_err());
    }
}

fn allowed_chip(product: &str, supplied: &str) -> bool {
    if product != "FM-1_009" {
        return true;
    }
    let id = supplied.trim().to_ascii_lowercase();
    id.strip_prefix("0x").unwrap_or(&id) == "856014"
}
#[test]
fn v09_guard() {
    let (f, _) = factory("stock09").unwrap();
    assert_eq!(f["product"], "FM-1_009");
    assert_eq!(
        local_match(&Value::Null, "", STOCK[3].3).unwrap()["version"],
        "V09"
    );
    assert!(local_match(&Value::Null, "stock14", STOCK[3].3).is_err());
    for id in ["", "unknown", "0xB36014", "0x8560140", "FM-1_009"] {
        assert!(!allowed_chip("FM-1_009", id))
    }
    assert!(allowed_chip("FM-1_009", "0X856014"));
    assert!(allowed_chip("FM-1_016", ""));
}

fn check_return(report: &Value, before: &str, product: &str) -> Result<(), String> {
    if !report["saved"]["sha"]
        .as_str()
        .is_some_and(|s| s.len() == 64 && s.bytes().all(|c| c.is_ascii_hexdigit()))
    {
        return Err("@deck:badBackup".into());
    }
    if report["after"] != before {
        return Err("@deck:firmwareChanged".into());
    }
    if matches!(product, "FM-1_009" | "FM-1_014") && report["chip"] != "0x856014" {
        return Err("@deck:blockedChip".into());
    }
    Ok(())
}
#[test]
fn automatic_backup_gate() {
    let mut info =
        serde_json::json!({"after":"FM-1_918","chip":"0xB36014","saved":{"sha":"a".repeat(64)}});
    assert!(check_return(&info, "FM-1_918", "FM-1_918").is_ok());
    assert!(check_return(&info, "FM-1_918", "FM-1_014").is_err());
    assert!(check_return(&info, "FM-1_900", "FM-1_918").is_err());
    info["saved"] = Value::Null;
    assert!(check_return(&info, "FM-1_918", "FM-1_918").is_err());
}

fn confirmation_policy(custom: bool, product: &str, chip: Option<u32>) -> Result<bool, String> {
    // All other non-custom packages passed the dual-revision or stock checks in stage.
    if matches!(product, "FM-1_009" | "FM-1_014") {
        match chip {
            Some(0x856014) => (),
            Some(_) => return Err("@deck:blockedChip".into()),
            None => return Ok(true),
        }
    }
    Ok(custom)
}

fn confirmed(needs_word: bool, backup: bool, word: &str) -> bool {
    (backup && !needs_word) || matches!(word, "ПРОШИТЬ" | "FLASH")
}

#[test]
fn confirmation_cases() {
    assert_eq!(confirmation_policy(false, "FM-1_918", None), Ok(false));
    assert_eq!(confirmation_policy(true, "FM-1_918", None), Ok(true));
    for product in ["FM-1_009", "FM-1_014"] {
        assert_eq!(confirmation_policy(false, product, None), Ok(true));
        assert_eq!(
            confirmation_policy(false, product, Some(0x856014)),
            Ok(false)
        );
        assert!(confirmation_policy(false, product, Some(0xB36014)).is_err());
    }
    for risk in [true, false] {
        for backup in [true, false] {
            assert_eq!(confirmed(risk, backup, ""), backup && !risk);
            for word in ["ПРОШИТЬ", "FLASH"] {
                assert!(confirmed(risk, backup, word));
            }
        }
    }
}
