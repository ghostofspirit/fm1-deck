use super::*;
use std::{
    path::{Path, PathBuf},
    sync::Mutex,
};
type Res<T> = Result<T, String>;
static CHOSEN: Mutex<Option<PathBuf>> = Mutex::new(None);
const INVALID: &str = "@deck:badBackup";
const ACCESS: &str = "@deck:folderError";
const SIZE: u64 = 1024 * 1024;
pub fn folder(app: &tauri::AppHandle) -> Res<PathBuf> {
    if let Some(dir) = CHOSEN.lock().unwrap().clone() {
        return Ok(dir);
    }
    Ok(app
        .path()
        .download_dir()
        .map_err(|_| ACCESS)?
        .join("FM1-Backups"))
}
#[tauri::command]
pub fn choose_folder(window: tauri::WebviewWindow) -> Res<bool> {
    use gtk::prelude::*;
    let parent = window.gtk_window().map_err(|_| ACCESS)?;
    let picker = gtk::FileChooserNative::new(
        Some("FM-1 Deck"),
        Some(&parent),
        gtk::FileChooserAction::SelectFolder,
        None,
        None,
    );
    if picker.run() != gtk::ResponseType::Accept {
        return Ok(false);
    }
    let dir = picker.filename().ok_or(ACCESS)?;
    *CHOSEN.lock().unwrap() = Some(dir);
    Ok(true)
}
fn regular(p: &Path, max: u64) -> Res<Vec<u8>> {
    let m = p.symlink_metadata().map_err(|_| INVALID)?;
    if !m.is_file() || m.len() > max {
        return Err(INVALID.into());
    }
    fs::read(p).map_err(|_| INVALID.into())
}
pub struct CopyInfo {
    pub data: Vec<u8>,
    pub meta: Vec<u8>,
    pub unit: String,
    pub chip: String,
    pub display: Value,
}
pub fn verify(path: &Path) -> Res<CopyInfo> {
    let data = regular(path, SIZE)?;
    let meta = regular(&path.with_extension("json"), 16384)?;
    let j: Value = serde_json::from_slice(&meta).map_err(|_| INVALID)?;
    let hash = format!("{:x}", Sha256::digest(&data));
    if data.len() != SIZE as usize || j["sha256"] != hash || j["model"] != "FM-1" {
        return Err(INVALID.into());
    }
    let chip = j["flash"].as_str().ok_or(INVALID)?;
    let uid = j["unit id"].as_str().ok_or(INVALID)?;
    if !uid.bytes().all(|b| b.is_ascii_hexdigit()) || !matches!(chip, "0x856014" | "0xB36014") {
        return Err(INVALID.into());
    }
    let (chip, unit) =
        reader::parse(&format!("model FM-1\nflash {chip}\nunit id {uid}")).map_err(|_| INVALID)?;
    let content = felucca::inspect(&data, j["firmware"].as_str().unwrap_or_default());
    let display = serde_json::json!({"content":content,"file":path.file_name().unwrap().to_string_lossy(),"sha":hash,"unit":unit,"chip":chip,"firmware":j["firmware"],"saved":j["saved"]});
    Ok(CopyInfo {
        data,
        meta,
        unit,
        chip,
        display,
    })
}
pub fn selected(dir: &Path, request: &Value) -> Res<CopyInfo> {
    let name = request["file"].as_str().ok_or(INVALID)?;
    if Path::new(name).file_name().and_then(|n| n.to_str()) != Some(name) || !name.ends_with(".bin")
    {
        return Err(INVALID.into());
    }
    let info = verify(&dir.join(name))?;
    if info.display["sha"] != request["sha"]
        || info.display["unit"] != request["unit"]
        || info.display["chip"] != request["chip"]
        || !matches!(
            request["confirmation"].as_str(),
            Some("RESTORE" | "ВОССТАНОВИТЬ")
        )
    {
        return Err(INVALID.into());
    }
    Ok(info)
}
// A folder can also contain music exports. Report orphaned metadata only
// when it has a backup name or identifies itself as an FM-1 snapshot.
fn scan(dir: &Path) -> Res<Value> {
    let mut rows = vec![];
    if dir.try_exists().map_err(|_| ACCESS)? {
        for entry in fs::read_dir(dir).map_err(|_| ACCESS)? {
            let item = entry.map_err(|_| ACCESS)?;
            let path = item.path();
            let file = item.file_name().to_string_lossy().to_string();
            let native = file.starts_with("fm1-");
            let reason = match path.extension().and_then(|e| e.to_str()) {
                Some("bin") => {
                    let meta = path.with_extension("json");
                    if !meta.exists() {
                        if !native && fs::symlink_metadata(&path).map_or(true, |m| m.len() != SIZE)
                        {
                            continue;
                        }
                        "missingMeta"
                    } else if let Ok(copy) = verify(&path) {
                        rows.push(copy.display);
                        continue;
                    } else if !fs::symlink_metadata(&path)
                        .is_ok_and(|m| m.is_file() && m.len() == SIZE)
                    {
                        "imageSize"
                    } else {
                        match regular(&meta, 16384)
                            .ok()
                            .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
                        {
                            Some(j)
                                if j["model"] == "FM-1"
                                    && j["sha256"].is_string()
                                    && regular(&path, SIZE).is_ok_and(|b| {
                                        format!("{:x}", Sha256::digest(&b)) != j["sha256"]
                                    }) =>
                            {
                                "copyHash"
                            }
                            _ => "copyMeta",
                        }
                    }
                }
                Some("json") if !path.with_extension("bin").exists() => {
                    if !native
                        && !regular(&path, 16384)
                            .ok()
                            .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
                            .is_some_and(|j| j["model"] == "FM-1" && j["sha256"].is_string())
                    {
                        continue;
                    }
                    "missingImage"
                }
                _ => continue,
            };
            rows.push(serde_json::json!({"file":file,"bad":true,"reason":reason}));
        }
    }
    rows.sort_by(|a, b| {
        b["saved"]
            .as_str()
            .cmp(&a["saved"].as_str())
            .then_with(|| a["file"].as_str().cmp(&b["file"].as_str()))
    });
    Ok(serde_json::json!({"dir":dir,"rows":rows}))
}
#[tauri::command]
pub async fn backups(app: tauri::AppHandle) -> Res<Value> {
    let dir = folder(&app)?;
    tauri::async_runtime::spawn_blocking(move || scan(&dir))
        .await
        .map_err(|e| e.to_string())?
}
#[test]
fn report_incomplete_backups_and_skip_exports() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    for file in [
        "fm1-lost.json",
        "fm1-alone.bin",
        "fm1-small.json",
        "fm1-small.bin",
        "Felucca-music-demo.json",
        "other.bin",
    ] {
        fs::write(dir.join(file), b"{}").unwrap();
    }
    let report = scan(dir).unwrap();
    let rows = report["rows"].as_array().unwrap();
    assert_eq!(rows.len(), 3);
    for why in ["missingImage", "missingMeta", "imageSize"] {
        assert!(rows.iter().any(|r| r["bad"] == true && r["reason"] == why));
    }
}
#[test]
fn verify_pair() {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join("unit.bin");
    let bytes = vec![42u8; SIZE as usize];
    fs::write(&p, &bytes).unwrap();
    assert!(verify(&p).is_err());
    let json = serde_json::json!({"model":"FM-1","unit id":"0123456789abcdef","flash":"0x856014","sha256":format!("{:x}",Sha256::digest(&bytes))});
    fs::write(p.with_extension("json"), json.to_string()).unwrap();
    let mut req = verify(&p).unwrap().display;
    assert!(selected(dir.path(), &req).is_err());
    req["confirmation"] = "RESTORE".into();
    assert!(selected(dir.path(), &req).is_ok());
    req["file"] = "../unit.bin".into();
    assert!(selected(dir.path(), &req).is_err());
    fs::write(&p, vec![0u8; SIZE as usize]).unwrap();
    assert!(verify(&p).is_err());
    assert_eq!(scan(dir.path()).unwrap()["rows"][0]["reason"], "copyHash");
}
