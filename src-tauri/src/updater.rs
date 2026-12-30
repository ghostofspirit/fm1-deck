// Release metadata and URLs never come from the webview. A download is not
// authorization to run an installer. Re-check the artifact on every use.
use super::*;
use std::io::Write;
use std::os::unix::fs::{symlink, PermissionsExt};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
type Res<T> = Result<T, String>;
const ERROR: &str = "@deck:badUpdate";
const VERSION: &str = env!("CARGO_PKG_VERSION");
const API: &str = "https://api.github.com/repos/ghostofspirit/fm1-deck/releases/latest";
const DOWNLOAD: &str = "https://github.com/ghostofspirit/fm1-deck/releases/download";
static PENDING: Mutex<Option<Asset>> = Mutex::new(None);
#[derive(Clone)]
struct Asset {
    tag: String,
    name: String,
    hash: String,
    len: u64,
}
fn older(current: &str, stable: &str) -> Option<bool> {
    let (base, beta) = current
        .split_once("-beta.")
        .map_or((current, false), |(v, _)| (v, true));
    let (a, b) = (version(base)?, version(stable)?);
    Some(a < b || (beta && a == b))
}
fn version(v: &str) -> Option<[u32; 3]> {
    let mut parts = v.strip_prefix('v').unwrap_or(v).split('.');
    let mut n = [0; 3];
    for part in &mut n {
        let d = parts.next()?;
        if d.len() > 8
            || !d.bytes().all(|c| c.is_ascii_digit())
            || d.len() > 1 && d.starts_with('0')
        {
            return None;
        }
        *part = d.parse().ok()?;
    }
    parts.next().is_none().then_some(n)
}
fn package(name: &str, v: &str, flatpak: bool) -> bool {
    if flatpak {
        return name == format!("fm1-deck-{v}-x86_64.flatpak");
    }
    let Some(fc) = name
        .strip_prefix(&format!("fm1-deck-{v}-1.fc"))
        .and_then(|n| n.strip_suffix(".x86_64.rpm"))
    else {
        return false;
    };
    (2..=3).contains(&fc.len()) && fc.bytes().all(|b| b.is_ascii_digit())
}
fn asset(data: &Value, flatpak: bool, current: &str) -> Res<Asset> {
    let tag = data["tag_name"].as_str().ok_or(ERROR)?;
    if data["draft"] != false || data["prerelease"] != false || !older(current, tag).ok_or(ERROR)? {
        return Err(ERROR.into());
    }
    let v = tag.strip_prefix('v').unwrap_or(tag);
    let mut rows = data["assets"]
        .as_array()
        .ok_or(ERROR)?
        .iter()
        .filter(|a| a["name"].as_str().is_some_and(|s| package(s, v, flatpak)));
    let row = rows.next().ok_or(ERROR)?;
    let name = row["name"].as_str().ok_or(ERROR)?;
    let hash = row["digest"]
        .as_str()
        .and_then(|s| s.strip_prefix("sha256:"))
        .ok_or(ERROR)?;
    let len = row["size"].as_u64().ok_or(ERROR)?;
    if rows.next().is_some()
        || hash.len() != 64
        || !hash.bytes().all(|b| b.is_ascii_hexdigit())
        || !(1024..=80000000).contains(&len)
        || row["browser_download_url"] != format!("{DOWNLOAD}/{tag}/{name}")
    {
        return Err(ERROR.into());
    }
    Ok(Asset {
        tag: tag.into(),
        name: name.into(),
        hash: hash.to_lowercase(),
        len,
    })
}
impl Asset {
    fn valid(&self, bytes: &[u8]) -> bool {
        bytes.len() as u64 == self.len && format!("{:x}", Sha256::digest(bytes)) == self.hash
    }
    fn checked(&self, path: &Path) -> Res<Vec<u8>> {
        if !path
            .symlink_metadata()
            .is_ok_and(|m| m.is_file() && m.len() == self.len)
        {
            return Err(ERROR.into());
        }
        let b = fs::read(path).map_err(|_| ERROR)?;
        if !self.valid(&b) {
            return Err(ERROR.into());
        }
        Ok(b)
    }
    fn download(&self, dir: &Path) -> Res<PathBuf> {
        fs::create_dir_all(dir).map_err(|_| ERROR)?;
        let dst = dir.join(&self.name);
        if self.checked(&dst).is_ok() {
            return Ok(dst);
        }
        let resp = Command::new("curl")
            .args([
                "-q",
                "-fsSL",
                "--proto",
                "=https",
                "--proto-redir",
                "=https",
                "--max-redirs",
                "4",
                "--max-time",
                "120",
                "--max-filesize",
                &self.len.to_string(),
                &format!("{DOWNLOAD}/{}/{}", self.tag, self.name),
            ])
            .output()
            .map_err(|_| ERROR)?;
        if !resp.status.success() || !self.valid(&resp.stdout) {
            return Err(ERROR.into());
        }
        let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|_| ERROR)?;
        tmp.write_all(&resp.stdout)
            .and_then(|_| tmp.as_file().sync_all())
            .map_err(|_| ERROR)?;
        tmp.persist(&dst).map_err(|_| ERROR)?;
        self.checked(&dst)?;
        Ok(dst)
    }
}
fn managed() -> Option<PathBuf> {
    let root = PathBuf::from(std::env::var_os("HOME")?).join(".local/opt/fm1-deck");
    if fs::read_link(root.join("current")).ok()? != Path::new(VERSION)
        || std::env::current_exe().ok()? != root.join(VERSION).join("fm1-deck")
    {
        return None;
    }
    Some(root)
}
// The user-local launcher has its own version directory. Unpack only known
// regular file contents from the verified package. Never run RPM scriptlets.
fn install_local(root: &Path, old: &str, next: &str, bytes: &[u8]) -> Res<()> {
    if !older(old, next).ok_or(ERROR)? || root.join(next).exists() {
        return Err(ERROR.into());
    }
    let tmp = tempfile::tempdir_in(root).map_err(|_| ERROR)?;
    let mut rpm = tempfile::tempfile_in(root).map_err(|_| ERROR)?;
    use std::io::Seek;
    rpm.write_all(bytes)
        .and_then(|_| rpm.rewind())
        .map_err(|_| ERROR)?;
    let mut archive = tempfile::tempfile_in(root).map_err(|_| ERROR)?;
    let ok = Command::new("/usr/bin/rpm2cpio")
        .stdin(rpm)
        .stdout(archive.try_clone().map_err(|_| ERROR)?)
        .status()
        .map_err(|_| ERROR)?;
    if !ok.success() {
        return Err(ERROR.into());
    }
    let stage = tmp.path().join("payload");
    for (file, rel) in [
        ("bin/fm1-deck", "fm1-deck"),
        ("libexec/fm1-deck/m-flasher", "m-flasher"),
        (
            "share/applications/studio.serotoninja.fm1deck.desktop",
            "studio.serotoninja.fm1deck.desktop",
        ),
        ("share/doc/fm1-deck/README.md", "doc/README.md"),
        ("share/doc/fm1-deck/README.ru.md", "doc/README.ru.md"),
        ("share/licenses/fm1-deck/COPYING", "licenses/COPYING"),
        ("share/licenses/fm1-deck/M-Flasher", "licenses/M-Flasher"),
        (
            "share/licenses/fm1-deck/THIRD_PARTY.md",
            "licenses/THIRD_PARTY.md",
        ),
    ] {
        archive.rewind().map_err(|_| ERROR)?;
        let f = Command::new("/usr/bin/cpio")
            .args(["-i", "--quiet", "--to-stdout", &format!("./usr/{file}")])
            .stdin(archive.try_clone().map_err(|_| ERROR)?)
            .output()
            .map_err(|_| ERROR)?;
        let exe = matches!(rel, "fm1-deck" | "m-flasher");
        if !f.status.success() || f.stdout.is_empty() || exe && !f.stdout.starts_with(b"\x7fELF") {
            return Err(ERROR.into());
        }
        let path = stage.join(rel);
        fs::create_dir_all(path.parent().unwrap()).map_err(|_| ERROR)?;
        fs::write(&path, f.stdout).map_err(|_| ERROR)?;
        if exe {
            fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).map_err(|_| ERROR)?
        }
    }
    let link = root.join("current");
    if fs::read_link(&link).map_err(|_| ERROR)? != Path::new(old) {
        return Err(ERROR.into());
    }
    let pending = tmp.path().join("next");
    symlink(next, &pending).map_err(|_| ERROR)?;
    fs::rename(stage, root.join(next)).map_err(|_| ERROR)?;
    fs::rename(pending, link).map_err(|_| ERROR)?;
    Ok(())
}
#[tauri::command]
pub async fn deck_update(
    app: tauri::AppHandle,
    tag: String,
    apply: bool,
    local_only: bool,
) -> Res<Value> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|_| ERROR)?
        .join("updates");
    tauri::async_runtime::spawn_blocking(move || {
        let mut pending = PENDING.try_lock().map_err(|_| "@deck:busy")?;
        let flatpak = Path::new("/.flatpak-info").exists();
        if !apply {
            let data: Value = serde_json::from_slice(&fetch(API, "4000000")?).map_err(|_| ERROR)?;
            let a = asset(&data, flatpak, VERSION)?;
            if tag != a.tag {
                return Err(ERROR.into());
            }
            a.download(&dir)?;
            let info = serde_json::json!({"name":a.name,"local":managed().is_some()});
            *pending = Some(a);
            return Ok(info);
        }
        let a = pending.as_ref().filter(|a| a.tag == tag).ok_or(ERROR)?;
        let path = dir.join(&a.name);
        let bytes = a.checked(&path)?;
        if let Some(root) = managed() {
            install_local(
                &root,
                VERSION,
                tag.strip_prefix('v').unwrap_or(&tag),
                &bytes,
            )?;
        } else {
            if local_only {
                return Err(ERROR.into());
            }
            let uri = tauri::Url::from_file_path(&path).map_err(|_| ERROR)?;
            gtk::gio::AppInfo::launch_default_for_uri(
                uri.as_str(),
                None::<&gtk::gio::AppLaunchContext>,
            )
            .map_err(|_| "@deck:installerMissing")?;
        }
        *pending = None;
        Ok(Value::Null)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn strict_release() {
        assert_eq!(older("1.1.0-beta.1", "v1.1.0"), Some(true));
        let name = "fm1-deck-0.10.0-x86_64.flatpak";
        let data = vec![8; 1024];
        let j = serde_json::json!({"draft":false,"prerelease":false,"tag_name":"v0.10.0","assets":[{"name":name,"size":1024,"digest":format!("sha256:{:x}",Sha256::digest(&data)),"browser_download_url":format!("{DOWNLOAD}/v0.10.0/{name}")}]});
        let a = asset(&j, true, "0.9.9").unwrap();
        assert!(a.valid(&data));
        assert!(!a.valid(&vec![9; 1024]));
        assert!(asset(&j, false, "0.9.9").is_err() && asset(&j, true, "0.10.0").is_err());
        for key in ["name", "digest", "browser_download_url", "size"] {
            let mut b = j.clone();
            b["assets"][0][key] = "../oops".into();
            assert!(asset(&b, true, "0.8.2").is_err())
        }
        for bad in ["v0.9.1-beta", "2.0", "v1.0.0/", "1.0.00", "v1.2.3.4"] {
            assert!(version(bad).is_none())
        }
        assert!(package(
            "fm1-deck-0.10.0-1.fc45.x86_64.rpm",
            "0.10.0",
            false
        ));
    }
}
