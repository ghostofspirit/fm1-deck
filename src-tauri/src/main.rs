#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]
#[cfg(deck_hardware)]
use midir::MidiOutput;
use midir::{Ignore, MidiInput};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{fs, process::Command};
#[cfg(deck_hardware)]
use std::{sync::mpsc, time::Duration};
use tauri::Manager;
const SNAP: &str = include_str!("../../catalog.json");
const QUERY: &[u8] = &[240, 0, 50, 69, 0, 0, 0, 64, 127, 247];
#[cfg(deck_hardware)]
mod backups;
mod details;
#[cfg(deck_hardware)]
mod felucca;
mod hub;
mod local;
mod portal;
#[cfg(deck_hardware)]
mod reader;
mod studio;
#[cfg(deck_hardware)]
mod updater;
mod wave;
// Read-only M-BOOT INFO, see THIRD_PARTY.md. Never switch modes to obtain it.
#[cfg(deck_hardware)]
fn jedec(packet: &[u8]) -> Option<(u32, String)> {
    let d = unpack(packet)?;
    if d.len() < 36
        || d[..3] != [0, 89, 18]
        || d[4..6] != [0, 0]
        || d[3] as usize + 7 != d.len()
        || &d[6..11] != b"MBOOT"
        || d[11] != 1
        || transfer::sum(&d[6..d.len() - 1]) != *d.last()?
    {
        return None;
    }
    let id = u32::from_le_bytes(d[20..24].try_into().ok()?);
    let unit = &d[24..32];
    let key = if unit.iter().all(|b| *b == 0) || unit.iter().all(|b| *b == 255) {
        String::new()
    } else {
        format!("{:x}", Sha256::digest(unit))
    };
    (id > 0 && id < 0xffffff).then_some((id, key))
}
#[cfg(deck_hardware)]
#[test]
fn chip_packet() {
    let mut d = vec![0, 89, 18, 29, 0, 0];
    d.extend(b"MBOOT");
    d.push(1);
    d.resize(35, 0);
    d[20..23].copy_from_slice(&[0x14, 0x60, 0xb3]);
    d.push(transfer::sum(&d[6..]));
    assert_eq!(
        jedec(&transfer::encode(&d)),
        Some((0xb36014, String::new()))
    );
    d[24] = 1;
    d[35] = transfer::sum(&d[6..35]);
    assert_eq!(jedec(&transfer::encode(&d)).unwrap().1.len(), 64);
    d[20] ^= 1;
    assert_eq!(jedec(&transfer::encode(&d)), None);
    assert_eq!(jedec(QUERY), None);
}
#[cfg(deck_hardware)]
mod transfer;
fn unpack(p: &[u8]) -> Option<Vec<u8>> {
    if p.first() != Some(&240) || p.last() != Some(&247) {
        return None;
    }
    let mut d = Vec::new();
    let (mut bits, mut acc) = (0, 0u32);
    for &b in &p[1..p.len() - 1] {
        if b > 127 {
            return None;
        }
        acc |= (b as u32) << bits;
        bits += 7;
        if bits >= 8 {
            d.push(acc as u8);
            bits -= 8;
            acc >>= 8
        }
    }
    Some(d)
}
fn read_id(p: &[u8]) -> Option<String> {
    let d = unpack(p)?;
    if d.len() != 34 || d[..3] != [0, 89, 17] {
        return None;
    }
    let s = std::str::from_utf8(&d[6..33]).ok()?.trim_end_matches('\0');
    let v = s
        .strip_prefix("FM-1_")
        .or_else(|| s.strip_prefix("ota-FM-1_"))?;
    (!v.is_empty() && v.bytes().all(|c| c.is_ascii_digit())).then(|| s.to_owned())
}
#[cfg(test)]
fn identity(p: &[u8]) -> Option<String> {
    read_id(p).filter(|s| s.starts_with("FM-1_"))
}
fn candidate(s: &str) -> bool {
    let n = s.to_ascii_lowercase();
    [
        "fm-1",
        "fm1",
        "felucca",
        "m-bootloader",
        "minifm",
        "melodee",
        "snoop",
        "choralroot",
        "sloop",
        "usb composite",
        "sinco",
        "jieli",
    ]
    .iter()
    .any(|k| n.contains(k))
}
// Felucca editor ED_INFO is a read-only query. FM-1_918 alone cannot
// distinguish patch releases. Only ask ports that identify as Felucca.
const ED_INFO: &[u8] = &[0xf0, 0x7d, 0x46, 0x4c, 1, 0xf7];
fn felucca_version(packet: &[u8]) -> Option<String> {
    let body = packet.strip_prefix(&ED_INFO[..5])?.strip_suffix(&[0xf7])?;
    let name = std::str::from_utf8(&body[..body.iter().position(|b| *b == 0)?]).ok()?;
    let version = name.strip_prefix("FELUCCA v")?;
    (version.len() <= 24
        && version.split('.').count() == 3
        && version
            .split('.')
            .all(|v| !v.is_empty() && v.bytes().all(|c| c.is_ascii_digit())))
    .then(|| version.to_owned())
}
#[test]
fn editor_identity() {
    let mut p = ED_INFO[..5].to_vec();
    p.extend(b"FELUCCA v1.8.5\0\x01\xf7");
    assert_eq!(felucca_version(&p).as_deref(), Some("1.8.5"));
    p[4] = 2;
    assert!(felucca_version(&p).is_none());
    assert!(felucca_version(ED_INFO).is_none());
}
#[cfg(deck_hardware)]
fn probe(only_list: bool) -> Result<String, String> {
    let _lock = portal::lock()?;
    let mut i = MidiInput::new("Deck Input").map_err(|e| e.to_string())?;
    i.ignore(Ignore::None);
    let o = MidiOutput::new("Deck Output").map_err(|e| e.to_string())?;
    let mut pairs = vec![];
    for ip in i.ports() {
        let Ok(n) = i.port_name(&ip) else { continue };
        if candidate(&n) {
            for op in o.ports() {
                if o.port_name(&op).ok().as_ref() == Some(&n) {
                    pairs.push((ip.clone(), op, n.clone()))
                }
            }
        }
    }
    if only_list {
        let mut names = pairs
            .iter()
            .map(|p| p.2.as_str())
            .collect::<Vec<_>>()
            .join("|");
        if !names.is_empty() {
            if let Ok(port) = transfer::selected() {
                names.push_str(&format!("|{port:?}"));
            }
        }
        return Ok(names);
    }
    portal::remember_chip(None);
    let detected_port = transfer::selected().ok();
    if pairs.len() > 1 {
        return Err("@deck:multiple".into());
    }
    let (socket, serial) = detected_port
        .as_ref()
        .map(transfer::profile_keys)
        .unwrap_or_default();
    let (ip, op, name) = pairs.pop().ok_or("@deck:connect")?;
    let (tx, rx) = mpsc::channel();
    let (info, reply) = mpsc::channel();
    let (versions, version_rx) = mpsc::channel();
    let _input = i
        .connect(
            &ip,
            "Deck Read",
            move |_, p, _| {
                if let Some(v) = felucca_version(p) {
                    let _ = versions.send(v);
                }
                if let Some(chip) = jedec(p) {
                    let _ = info.send(chip);
                }
                if let Some(id) = read_id(p) {
                    let _ = tx.send(id);
                }
            },
            (),
        )
        .map_err(|e| e.to_string())?;
    let mut out = o.connect(&op, "Deck Query").map_err(|e| e.to_string())?;
    std::thread::sleep(Duration::from_millis(250));
    for _ in 0..2 {
        out.send(QUERY).map_err(|e| e.to_string())?;
        if let Ok(id) = rx.recv_timeout(Duration::from_secs(1)) {
            let version = if id.starts_with("FM-1_")
                && name.to_ascii_lowercase().contains("felucca")
                && out.send(ED_INFO).is_ok()
            {
                version_rx
                    .recv_timeout(Duration::from_millis(450))
                    .unwrap_or_default()
            } else {
                String::new()
            };
            let request = transfer::encode(&[0, 89, 18, 0, 0, 0, 255]);
            if out.send(&request).is_ok() {
                if let Ok((chip, unit)) = reply.recv_timeout(Duration::from_millis(650)) {
                    portal::remember_chip(detected_port.map(|port| (port, chip)));
                    return Ok(format!(
                        "{id}|0x{chip:06X}|{unit}|{socket}|{serial}|{version}"
                    ));
                }
            }
            return Ok(format!("{id}|||{socket}|{serial}|{version}"));
        }
    }
    Err("@deck:noReply".into())
}
#[cfg(deck_hardware)]
#[tauri::command]
async fn detect(list: bool) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || probe(list))
        .await
        .map_err(|e| e.to_string())?
}
fn valid(raw: &str) -> bool {
    serde_json::from_str::<Value>(raw).ok().is_some_and(|c| {
        c["updated"].is_string()
            && c["firmwares"].as_array().is_some_and(|f| {
                !f.is_empty()
                    && f.iter()
                        .all(|x| x["id"].is_string() && x["name"].is_string())
            })
    })
}
fn cached(app: &tauri::AppHandle) -> String {
    app.path()
        .app_cache_dir()
        .ok()
        .and_then(|d| fs::read_to_string(d.join("catalog.json")).ok())
        .filter(|s| valid(s))
        .unwrap_or_else(|| SNAP.to_owned())
}
#[tauri::command]
async fn catalog(
    app: tauri::AppHandle,
    refresh: bool,
    progress: tauri::ipc::Channel<u8>,
) -> Result<String, String> {
    if !refresh {
        return Ok(cached(&app));
    }
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let s = hub::catalog(|pct| {
            let _ = progress.send(pct);
        })?;
        let tmp = tempfile::NamedTempFile::new_in(&dir).map_err(|e| e.to_string())?;
        fs::write(tmp.path(), &s).map_err(|e| e.to_string())?;
        tmp.persist(dir.join("catalog.json"))
            .map_err(|e| e.to_string())?;
        Ok(s)
    })
    .await
    .map_err(|e| e.to_string())?
}
fn check(raw: &[u8], f: &Value) -> Result<String, String> {
    if raw.len() < 960
        || raw.len() > 16000000
        || raw.len().to_string() != f["size"].as_str().unwrap_or(&f["size"].to_string())
    {
        return Err("@deck:sizeError".into());
    }
    let name: String = (0..20)
        .filter(|i| raw[i * 48 + 47] != 125)
        .map(|i| raw[i * 48 + 47].wrapping_sub(i as u8 + 1) as char)
        .collect();
    if !name.starts_with("FM-1_")
        || name != f["product"]
        || format!("{:x}", Sha256::digest(raw)) != f["sha256"]
    {
        return Err("@deck:hashError".into());
    }
    Ok(format!("{} · @deck:fileOK", name))
}
#[tauri::command]
async fn external(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let u = tauri::Url::parse(&url).map_err(|e| e.to_string())?;
    if u.scheme() != "https" || u.host_str().is_none() {
        return Err("@deck:https".into());
    }
    let title = format!("FM-1 Deck   /   {}", u.host_str().unwrap());
    if let Some(w) = app.get_webview_window("preview") {
        w.navigate(u).map_err(|e| e.to_string())?;
        let _ = w.set_title(&title);
        let _ = w.unminimize();
        return w.set_focus().map_err(|e| e.to_string());
    }
    tauri::WebviewWindowBuilder::new(&app, "preview", tauri::WebviewUrl::External(u))
        .title(title)
        .inner_size(1100., 760.)
        .on_navigation(|u| u.scheme() == "https")
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
        .build()
        .map(|_| ())
        .map_err(|e| e.to_string())
}
fn fetch(url: &str, limit: &str) -> Result<Vec<u8>, String> {
    let response = system_curl()
        .args([
            "-q",
            "-fsS",
            "--max-time",
            "18",
            "--max-filesize",
            limit,
            url,
        ])
        .output()
        .map_err(|e| e.to_string())?;
    if !response.status.success() {
        return Err("@deck:unavailable".into());
    }
    Ok(response.stdout)
}
#[tauri::command]
async fn editor(app: tauri::AppHandle, refresh: bool) -> Result<String, String> {
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let path = dir.join("editor.html");
        if !refresh {
            if let Ok(s) = fs::read_to_string(&path) {
                return Ok(s);
            }
        }
        let bytes = fetch("https://fm1-editor.com/firmware/", "12000000")?;
        let html = String::from_utf8(bytes).map_err(|e| e.to_string())?;
        if !html.contains("firmware-entry")
            || !html.contains("firmware-title-link")
            || !html.contains("</html>")
        {
            return Err("@deck:formatChanged".into());
        }
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let tmp = dir.join("editor.tmp");
        fs::write(&tmp, &html)
            .and_then(|_| fs::rename(tmp, path))
            .map_err(|e| e.to_string())?;
        Ok(html)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn artwork(app: tauri::AppHandle, url: String) -> Result<tauri::ipc::Response, String> {
    if !(url.starts_with("https://thefirmwarehub.com/img/")
        || url.starts_with("https://thefirmwarehub.com/fw/cards/")
        || url.starts_with("https://fm1-editor.com/assets/"))
        || url.contains("..")
    {
        return Err("@deck:imageAddress".into());
    }
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join("covers");
    tauri::async_runtime::spawn_blocking(move || {
        let path = dir.join(format!("{:x}", Sha256::digest(url.as_bytes())));
        if let Ok(bytes) = fs::read(&path) {
            return Ok(tauri::ipc::Response::new(bytes));
        }
        let bytes = fetch(&url, "4000000")?;
        if !bytes.starts_with(b"RIFF")
            && !bytes.starts_with(b"\x89PNG")
            && !bytes.starts_with(&[255, 216])
        {
            return Err("@deck:format".into());
        }
        if fs::create_dir_all(&dir).is_ok() {
            let tmp = path.with_extension("tmp");
            if fs::write(&tmp, &bytes).is_ok() {
                let _ = fs::rename(tmp, path);
            }
        }
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(|e| e.to_string())?
}
// Linux message locale. Resolve on each launch so System follows desktop changes.
fn resolve_locale(get: impl Fn(&str) -> Option<String>) -> &'static str {
    let locale = ["LC_ALL", "LC_MESSAGES", "LANG"]
        .into_iter()
        .filter_map(&get)
        .find(|v| !v.is_empty())
        .unwrap_or_default();
    let primary = |s: &str| {
        s.split(['.', '@', '-', '_'])
            .next()
            .unwrap_or("")
            .to_ascii_lowercase()
    };
    if matches!(primary(&locale).as_str(), "c" | "posix") {
        return "en";
    }
    let preferences = get("LANGUAGE").unwrap_or_default();
    for name in preferences
        .split(':')
        .chain(std::iter::once(locale.as_str()))
    {
        match primary(name).as_str() {
            "ru" => return "ru",
            "en" | "c" | "posix" => return "en",
            _ => (),
        }
    }
    "en"
}
#[tauri::command]
fn system_language() -> &'static str {
    resolve_locale(|name| std::env::var(name).ok())
}
#[test]
fn message_locale() {
    let resolve = |env: &[(&str, &str)]| {
        resolve_locale(|key| env.iter().find(|p| p.0 == key).map(|p| p.1.to_string()))
    };
    assert_eq!(resolve(&[("LANG", "ru_RU.UTF-8")]), "ru");
    assert_eq!(
        resolve(&[("LANG", "en_US.UTF-8"), ("LC_MESSAGES", "ru-KZ")]),
        "ru"
    );
    assert_eq!(resolve(&[("LANG", "ru_RU"), ("LC_ALL", "C.UTF-8")]), "en");
    assert_eq!(resolve(&[("LANG", "de_DE"), ("LANGUAGE", "ru:en")]), "ru");
    assert_eq!(resolve(&[("LANG", "es_ES.UTF-8")]), "en");
    assert_eq!(resolve(&[]), "en");
}

#[tauri::command]
fn fullscreen(window: tauri::WebviewWindow) -> Result<(), String> {
    let active = window.is_fullscreen().map_err(|e| e.to_string())?;
    window.set_fullscreen(!active).map_err(|e| e.to_string())
}
#[tauri::command]
fn player_mode() -> u8 {
    if cfg!(deck_hardware) {
        0
    } else if std::env::args().any(|arg| arg == "--check-player") {
        2
    } else {
        1
    }
}

#[tauri::command]
fn player_check(app: tauri::AppHandle, ok: bool) {
    if player_mode() == 2 {
        app.exit(if ok { 0 } else { 1 })
    }
}

// Hide child-process consoles in the Windows player.
fn system_curl() -> Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let mut cmd = Command::new(
            std::path::PathBuf::from(
                std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into()),
            )
            .join("System32/curl.exe"),
        );
        cmd.creation_flags(0x08000000);
        cmd
    }
    #[cfg(not(windows))]
    {
        Command::new("/usr/bin/curl")
    }
}

fn busy() -> bool {
    #[cfg(deck_hardware)]
    {
        portal::writing() || reader::busy()
    }
    #[cfg(not(deck_hardware))]
    {
        false
    }
}

fn main() {
    if std::env::args().any(|a| a == "--compat") {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
    let commands: Box<dyn Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync> =
        Box::new(tauri::generate_handler![
            player_mode,
            player_check,
            system_language,
            wave::wav_activity,
            wave::digest_bytes,
            wave::export_session,
            wave::wav_chunk,
            wave::recordings_folder,
            studio::midi_inputs,
            studio::studio_input,
            studio::studio_engine,
            portal::library::preview_package,
            fullscreen,
            details::release_details,
            #[cfg(deck_hardware)]
            updater::deck_update,
            details::translate_description,
            #[cfg(deck_hardware)]
            reader::read_flash_id,
            #[cfg(deck_hardware)]
            reader::reader_ready,
            #[cfg(deck_hardware)]
            reader::connection_report,
            #[cfg(deck_hardware)]
            backups::backups,
            #[cfg(deck_hardware)]
            felucca::export_music,
            #[cfg(deck_hardware)]
            felucca::library::save_selection,
            #[cfg(deck_hardware)]
            transfer::live::felucca_status,
            #[cfg(deck_hardware)]
            transfer::live::felucca_project_checksums,
            #[cfg(deck_hardware)]
            backups::choose_folder,
            catalog,
            #[cfg(deck_hardware)]
            detect,
            #[cfg(deck_hardware)]
            portal::device::prepare_file,
            portal::library::keep_release,
            portal::library::list_releases,
            #[cfg(deck_hardware)]
            portal::library::prepare_saved,
            portal::library::forget_release,
            external,
            editor,
            artwork,
            #[cfg(deck_hardware)]
            portal::device::prepare,
            #[cfg(deck_hardware)]
            portal::device::install
        ]);
    tauri::Builder::default()
        .on_window_event(|w, e| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = e {
                if w.label() == "main" && (busy() || wave::closing(w)) {
                    api.prevent_close()
                }
            }
        })
        .invoke_handler(move |invoke| {
            if invoke.message.webview().label() != "main" {
                invoke.resolver.reject("Unavailable");
                return true;
            }
            commands(invoke)
        })
        .run(tauri::generate_context!())
        .expect("FM-1 Deck");
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn snapshot() {
        assert!(valid(SNAP));
        assert!(!valid("{}"))
    }
    #[test]
    fn file() {
        let mut data = vec![125u8; 1000];
        for (i, b) in b"FM-1_014".iter().enumerate() {
            data[48 * i + 47] = b + i as u8 + 1;
        }
        let f = serde_json::json!({"product":"FM-1_014","size":"1000","sha256":format!("{:x}",Sha256::digest(&data))});
        assert!(check(&data, &f).is_ok());
        data[1] += 1;
        assert!(check(&data, &f).is_err());
        assert!(check(&[], &f).is_err());
    }
    #[test]
    fn midi() {
        fn packet(text: &str) -> Vec<u8> {
            let mut d = [0u8; 34];
            d[1] = 89;
            d[2] = 17;
            d[6..6 + text.len()].copy_from_slice(text.as_bytes());
            let mut v = vec![240];
            let (mut n, mut acc) = (0, 0u32);
            for x in d {
                acc |= (x as u32) << n;
                n += 8;
                while n >= 7 {
                    v.push((acc & 127) as u8);
                    n -= 7;
                    acc >>= 7
                }
            }
            if n > 0 {
                v.push(acc as u8)
            }
            v.push(247);
            v
        }
        assert_eq!(identity(&packet("FM-1_015")).as_deref(), Some("FM-1_015"));
        assert!(identity(&packet("SMK_015")).is_none());
        assert!(identity(QUERY).is_none());
    }
}
