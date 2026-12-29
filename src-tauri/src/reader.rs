// Fixed M-Flasher 0.13.0 interface. Never forward arbitrary CLI arguments.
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

fn flatpak() -> bool {
    Path::new("/.flatpak-info").exists()
}
fn helper() -> Res<PathBuf> {
    if flatpak() {
        if !Path::new("/dev/bus/usb").is_dir() {
            return Err("@deck:readerSandbox".into());
        }
        let dir = Path::new("/app/libexec/fm1-deck");
        let path = dir.join("m-flasher");
        let bin = fs::read(&path).map_err(|_| "@deck:readerMissing")?;
        if format!("{:x}", Sha256::digest(bin)) != attr(dir, "m-flasher.sha256") {
            return Err("@deck:readerMissing".into());
        }
        return Ok(path);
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
fn usb_address(bus: &str, dev: &str) -> Option<(String, String)> {
    let bus = bus.parse::<u8>().ok()?;
    let addr = dev.parse::<u8>().ok()?;
    if bus == 0 || addr == 0 {
        return None;
    }
    Some((
        format!("usb:{bus}-{addr}"),
        format!("/dev/bus/usb/{bus:03}/{addr:03}"),
    ))
}
fn target(root: &Path) -> Option<(String, String)> {
    if attr(root, "idVendor") != "4c4a" || attr(root, "idProduct") != "8057" {
        return None;
    }
    let generation = attr(root, "devnum");
    if generation.is_empty() {
        return None;
    }
    if flatpak() {
        return usb_address(&attr(root, "busnum"), &generation);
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
fn run(tool: &Path, op: &str, path: &str, folder: Option<&Path>) -> Res<String> {
    let mut command = Command::new(tool);
    command.args([op, "--device", path]);
    if let Some(dir) = folder {
        command.arg(dir);
    }
    let out = command
        .stdin(Stdio::null())
        .output()
        .map_err(|_| "@deck:readerMissing")?;
    if !out.status.success() {
        return Err("@deck:readerFailed".into());
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

// These ranges are specific to the FM-1. Retain the current bootloader
// and never replace the factory identity/calibration with different bytes.
fn changed_sectors(live: &[u8], target: &[u8]) -> Res<usize> {
    if live.len() != 0x100000 || target.len() != live.len() {
        return Err("@deck:badBackup".into());
    }
    if live[0xff000..] != target[0xff000..] {
        return Err("@deck:protectedMismatch".into());
    }
    Ok(live[0x4000..]
        .chunks_exact(4096)
        .zip(target[0x4000..].chunks_exact(4096))
        .filter(|(a, b)| a != b)
        .count())
}
fn verified_write(out: &str, expected: usize) -> bool {
    let plan = format!("Writes {expected} sectors ({} KiB): ", expected * 4);
    expected > 0
        && out.lines().any(|line| line.starts_with(&plan))
        && out.lines().any(|line| {
            matches!(
                line.trim(),
                "Done: everything written was read back and matches"
                    | "Done: everything written is verified (the chip's CRC32 matches)"
            )
        })
}
fn restore(
    tool: &Path,
    device: &str,
    dir: &Path,
    copy: &backups::CopyInfo,
    sectors: usize,
) -> Res<()> {
    // Stage exactly the bytes verified before entering download mode.
    let temp = tempfile::tempdir().map_err(|_| "@deck:folderError")?;
    let image = temp.path().join("verified.bin");
    fs::write(&image, &copy.data).map_err(|_| "@deck:folderError")?;
    fs::write(image.with_extension("json"), &copy.meta).map_err(|_| "@deck:folderError")?;
    let out = Command::new(tool)
        .arg("restore")
        .arg(image)
        .args([
            "--device",
            device,
            "--keep-bootloader",
            "--yes",
            "--backup-dir",
        ])
        .arg(dir)
        .stdin(Stdio::null())
        .output()
        .map_err(|_| "@deck:restoreFailed")?;
    if !out.status.success() || !verified_write(&String::from_utf8_lossy(&out.stdout), sectors) {
        return Err("@deck:restoreFailed".into());
    }
    Ok(())
}
pub(super) fn parse(s: &str) -> Res<(String, String)> {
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
    app: tauri::AppHandle,
    backup: bool,
    restore_request: Option<Value>,
    socket: String,
    expected: String,
    manual: bool,
    progress: tauri::ipc::Channel<String>,
) -> Res<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = portal::lock()?;
        session(
            app,
            backup,
            restore_request,
            socket,
            expected,
            manual,
            &progress,
        )
        .map(|(summary, _)| summary)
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

#[test]
fn usb_addresses() {
    assert_eq!(
        usb_address("1", "16"),
        Some(("usb:1-16".into(), "/dev/bus/usb/001/016".into()))
    );
    for bad in ["0", "-1", "256", "../sg0", ""] {
        assert!(usb_address("1", bad).is_none())
    }
}

fn await_midi(root: &Path, reset_ok: bool) -> Res<(transfer::Port, String)> {
    let start = Instant::now();
    loop {
        if let Ok(p) = transfer::selected() {
            if p.usb_root() != root {
                return Err("@deck:connectionChanged".into());
            }
            if let Ok((back, id)) = transfer::inspect() {
                if back == p {
                    return Ok((back, id));
                }
            }
        }
        if start.elapsed() > Duration::from_secs(12) {
            return Err(if reset_ok {
                "@deck:readerNoMidi"
            } else {
                "@deck:readerFailed"
            }
            .into());
        }
        sleep(Duration::from_millis(300));
    }
}

pub(super) fn session(
    app: tauri::AppHandle,
    backup: bool,
    restore_request: Option<Value>,
    socket: String,
    expected: String,
    manual: bool,
    progress: &tauri::ipc::Channel<String>,
) -> Res<(Value, transfer::Port)> {
    let tool = helper()?;
    let dir = if backup || restore_request.is_some() {
        backups::folder(&app)?
    } else {
        PathBuf::new()
    };
    let copy = restore_request
        .as_ref()
        .map(|r| backups::selected(&dir, r))
        .transpose()?;
    let saving = backup || copy.is_some();
    if saving {
        fs::create_dir_all(&dir).map_err(|_| "@deck:folderError")?;
        let _test = tempfile::NamedTempFile::new_in(&dir).map_err(|_| "@deck:folderError")?;
    }
    BUSY.store(true, Ordering::SeqCst);
    let _guard = Guard;
    let port = transfer::enter_reader(&socket, &expected, manual)?;
    let root = port.usb_root();
    let _ = progress.send(if manual { "octWait" } else { "readerWait" }.into());
    let start = Instant::now();
    let device = loop {
        if let Some(device) = target(root) {
            break device;
        }
        if start.elapsed() > Duration::from_secs(if manual { 60 } else { 18 }) {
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
        .open(if flatpak() { &device.1 } else { &device.0 })
        .is_err()
    {
        return Err(if flatpak() {
            "@deck:usbAccess"
        } else {
            "@deck:readerAccess"
        }
        .into());
    }
    let _ = progress.send("readerCheck".into());
    let mut sectors = 0;
    let result = (|| -> Res<(String, String, Value, String)> {
        let output = run(
            &tool,
            if saving { "backup" } else { "info" },
            &device.0,
            saving.then_some(dir.as_path()),
        )?;
        let (chip, unit) = parse(&output)?;
        let mut saved = Value::Null;
        if saving {
            let path = Path::new(
                output
                    .lines()
                    .find_map(|l| l.strip_prefix("Backup saved: "))
                    .ok_or("@deck:badBackup")?,
            );
            if path.parent() != Some(dir.as_path()) {
                return Err("@deck:badBackup".into());
            }
            let fresh = backups::verify(path)?;
            if fresh.chip != chip || fresh.unit != unit {
                return Err("@deck:badBackup".into());
            }
            if let Some(old) = &copy {
                if old.unit != unit || old.chip != chip {
                    return Err("@deck:otherUnit".into());
                }
                sectors = changed_sectors(&fresh.data, &old.data)?;
            }
            saved = fresh.display;
        }
        if let Some(old) = copy.as_ref().filter(|_| sectors > 0) {
            if target(root).as_ref() != Some(&device) {
                return Err("@deck:connectionChanged".into());
            }
            let _ = progress.send("restoreWriting".into());
            restore(&tool, &device.0, &dir, old, sectors)?;
        }
        let firmware = output
            .lines()
            .find_map(|line| line.trim().strip_prefix("firmware "))
            .unwrap_or("")
            .trim()
            .to_owned();
        Ok((chip, unit, saved, firmware))
    })();
    if matches!(&result,Err(e) if e=="@deck:restoreFailed") {
        return Err("@deck:restoreFailed".into());
    }
    if target(root).as_ref() != Some(&device) {
        return Err("@deck:connectionChanged".into());
    }
    let _ = progress.send("readerReturn".into());
    // libusb may report the disconnect caused by a successful reset.
    // Never send another reset. Confirm on the original physical port.
    let reset = run(&tool, "restart", &device.0, None);
    let (chip, unit, saved, firmware) = result?;
    let (back, id) = await_midi(root, reset.is_ok())?;
    if copy.is_none() && !id.starts_with(&expected) {
        return Err("@deck:connectionChanged".into());
    }
    portal::remember_chip(Some((
        back.clone(),
        u32::from_str_radix(&chip[2..], 16).unwrap(),
    )));
    Ok((
        serde_json::json!({"chip":chip,"unit":unit,"saved":saved,"firmware":firmware,"after":id,"restored":sectors>0,"sectors":sectors}),
        back,
    ))
}

#[test]
fn restore_arguments_and_snapshot() {
    use std::os::unix::fs::PermissionsExt;
    // A fake CLI only inspects its inputs. No device is opened.
    let folder = tempfile::tempdir().unwrap();
    let tool = folder.path().join("mock");
    fs::write(
        &tool,
        r#"#!/bin/sh
set -eu
test "$1" = restore
test "$(cat "$2")" = verified
test "$(cat "${2%.bin}.json")" = metadata
test "$3" = --device
test "$4" = fake
test "$5" = --keep-bootloader
test "$6" = --yes
test "$7" = --backup-dir
test -d "$8"
echo 'Writes 1 sectors (4 KiB): 0x04000-0x04fff'
echo 'Done: everything written was read back and matches'
"#,
    )
    .unwrap();
    fs::set_permissions(&tool, fs::Permissions::from_mode(0o700)).unwrap();
    let copy = backups::CopyInfo {
        data: b"verified".to_vec(),
        meta: b"metadata".to_vec(),
        unit: String::new(),
        chip: String::new(),
        display: Value::Null,
    };
    restore(&tool, "fake", folder.path(), &copy, 1).unwrap();
    assert!(restore(&tool, "wrong", folder.path(), &copy, 1).is_err());
}

#[test]
fn restore_ranges_and_evidence() {
    let source = vec![42u8; 0x100000];
    let mut target = source.clone();
    target[0x3fff] = 0;
    assert_eq!(changed_sectors(&source, &target), Ok(0));
    target[0x4000] = 0;
    target[0x4001] = 0;
    target[0xfefff] = 0;
    assert_eq!(changed_sectors(&source, &target), Ok(2));
    target[0xff000] = 0;
    assert!(changed_sectors(&source, &target).is_err());
    assert!(changed_sectors(&[], &[]).is_err());
    assert!(!verified_write(
        "Nothing to write: the flash already holds this.",
        1
    ));
    assert!(!verified_write(
        "Writes 2 sectors (8 KiB): 0x04000-0x05fff",
        2
    ));
    let msg="Writes 2 sectors (8 KiB): 0x04000-0x05fff\nDone: everything written is verified (the chip's CRC32 matches)";
    assert!(verified_write(msg, 2));
    assert!(!verified_write(msg, 3));
}

// Passive Linux diagnostics. This USB loader is shared by other devices;
// its descriptor must never be treated as proof of the connected model.
#[tauri::command]
pub fn connection_report() -> Value {
    let mut loaders = 0;
    let mut accessible = 0;
    for item in fs::read_dir("/sys/bus/usb/devices")
        .into_iter()
        .flatten()
        .flatten()
    {
        if item.file_name().to_string_lossy().contains(':') {
            continue;
        }
        let Ok(path) = item.path().canonicalize() else {
            continue;
        };
        if attr(&path, "idVendor") != "4c4a" || attr(&path, "idProduct") != "8057" {
            continue;
        }
        loaders += 1;
        if let Some((scsi, usb)) = target(&path) {
            let path = if flatpak() { usb } else { scsi };
            if let Ok(p) = std::ffi::CString::new(path) {
                // Only query access flags. Never open a transport or send a command.
                if unsafe { libc::access(p.as_ptr(), libc::R_OK | libc::W_OK) } == 0 {
                    accessible += 1
                }
            }
        }
    }
    serde_json::json!({"loaders":loaders,"available":accessible,"reader":helper().is_ok(),"flatpak":flatpak()})
}
