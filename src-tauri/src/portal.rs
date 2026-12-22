use super::*;
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering},
    Mutex,
};
use std::time::Instant;
struct Prepared {
    ticket: u64,
    created: Instant,
    port: transfer::Port,
    before: String,
    product: String,
    bytes: Vec<u8>,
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
pub fn lock() -> Result<std::sync::MutexGuard<'static, ()>, String> {
    MIDI.try_lock().map_err(|_| "MIDI занят".into())
}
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
        return Err("Нет поддерживаемого стабильного пакета .fwsc для этой версии.".into());
    }
    Ok(format!("https://thefirmwarehub.com/{pkg}"))
}
fn download(id: &str, digest: &str, version: &str) -> Result<(Value, Vec<u8>), String> {
    let raw = fetch("https://thefirmwarehub.com/catalog.json", "12000000")?;
    let c: Value = serde_json::from_slice(&raw).map_err(|e| e.to_string())?;
    let mut rows = c["firmwares"]
        .as_array()
        .ok_or("Ошибка каталога")?
        .iter()
        .filter(|f| f["id"] == id);
    let f = rows.next().ok_or("Релиз отсутствует")?;
    if rows.next().is_some() || f["sha256"] != digest || f["version"] != version {
        return Err("Релиз изменился. Обновите Firmware Hub и выберите версию заново.".into());
    }
    let bytes = fetch(&package(f)?, "16000000")?;
    check(&bytes, f)?;
    Ok((f.clone(), bytes))
}
#[tauri::command]
pub async fn prepare(id: String, digest: String, version: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let ticket = NEXT.fetch_add(1, Ordering::SeqCst);
        *READY.lock().unwrap() = None;
        let (f, bytes) = download(&id, &digest, &version)?;
        let _lock = lock()?;
        let (port, before) = transfer::inspect()?;
        let product = f["product"].as_str().unwrap().to_string();
        let summary = serde_json::json!({
        "ticket":ticket,"before":before,"product":product,
        "name":f["name"],"version":f["version"],"size":bytes.len()
        });
        *READY.lock().unwrap() = Some(Prepared {
            ticket,
            created: Instant::now(),
            port,
            before,
            product,
            bytes,
        });
        Ok(summary)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn install(
    ticket: u64,
    confirmation: String,
    progress: tauri::ipc::Channel<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = lock()?;
        let job = READY.lock().unwrap().take().ok_or("Повторите подготовку")?;
        if job.ticket != ticket
            || job.created.elapsed() > Duration::from_secs(300)
            || confirmation != "ПРОШИТЬ"
        {
            return Err("Подтверждение устарело. Повторите подготовку.".into());
        }
        ACTIVE.store(true, Ordering::SeqCst);
        let _guard = Guard;
        transfer::install(&job.port, &job.before, &job.product, &job.bytes, |s| {
            let _ = progress.send(s);
        })?;
        Ok(job.product)
    })
    .await
    .map_err(|e| e.to_string())?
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
