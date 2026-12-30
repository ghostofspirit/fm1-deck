// Only fixed Hub endpoints from the backend are accepted. The catalog is
// revalidated before installation even if the UI is showing cached metadata.
use std::{
    process::{Command, Stdio},
    sync::Mutex,
    time::Instant,
};

const CATALOG: &str = "https://thefirmwarehub.com/catalog.json";
const CHUNK: usize = 16 * 1024;
const PARALLEL: usize = 5;
const FAILED: &str = "@deck:hubTransfer";
const STALE: &str = "@deck:packageGone";
static LAST: Mutex<Option<(String, String)>> = Mutex::new(None);

pub fn catalog(notify: impl Fn(u8)) -> Result<String, String> {
    let mut last = LAST.lock().map_err(|_| FAILED)?;
    let previous = last.as_ref().map(|(tag, _)| tag.as_str());
    let Some((tag, raw)) = download(CATALOG, None, previous, notify)? else {
        return last
            .as_ref()
            .map(|(_, text)| text.clone())
            .ok_or(FAILED.into());
    };
    let text = String::from_utf8(raw).map_err(|_| "@deck:catalogError")?;
    if !super::valid(&text) {
        return Err("@deck:catalogError".into());
    }
    *last = tag.map(|t| (t, text.clone()));
    Ok(text)
}

// The caller must still check the complete package size, FM-1 product and SHA-256.
pub fn firmware(url: &str, size: usize, notify: impl Fn(u8)) -> Result<Vec<u8>, String> {
    download(url, Some(size), None, notify)?
        .map(|(_, bytes)| bytes)
        .ok_or(FAILED.into())
}

fn strong_tag(s: &str) -> Option<&str> {
    let tag = s.strip_prefix('"')?.strip_suffix('"')?;
    (!tag.is_empty() && tag.len() <= 160 && tag.bytes().all(|b| b.is_ascii_graphic() && b != b'"'))
        .then_some(s)
}

fn curl() -> Command {
    let mut cmd = crate::system_curl();
    cmd.args([
        "-q",
        "-fs",
        "--connect-timeout",
        "8",
        "--write-out",
        "%{stderr}%{http_code}\n%header{etag}\n%header{content-length}\n%header{content-range}\n",
    ]);
    cmd
}

fn valid_part(meta: &str, tag: &str, start: usize, end: usize, total: usize) -> bool {
    let mut fields = meta.lines();
    fields.next() == Some("206")
        && fields.next() == Some(tag)
        && fields.next().and_then(|v| v.parse::<usize>().ok()) == Some(end - start + 1)
        && fields.next() == Some(format!("bytes {start}-{end}/{total}").as_str())
}

fn chunk(url: &str, tag: &str, start: usize, size: usize) -> Result<Vec<u8>, String> {
    let end = (start + CHUNK).min(size) - 1;
    let length = end - start + 1;
    let response = curl()
        .args([
            "--max-time",
            "10",
            "--max-filesize",
            &length.to_string(),
            "--range",
            &format!("{start}-{end}"),
            "-H",
            &format!("If-Match: {tag}"),
            url,
        ])
        .output()
        .map_err(|_| FAILED)?;
    let meta = std::str::from_utf8(&response.stderr).map_err(|_| FAILED)?;
    if !response.status.success()
        || response.stdout.len() != length
        || !valid_part(meta, tag, start, end, size)
    {
        return Err(FAILED.into());
    }
    Ok(response.stdout)
}

type Download = Option<(Option<String>, Vec<u8>)>;

// Start with one ordinary transfer. On a partial read only, resume in bounded
// ranges with the original strong ETag. Never splice two catalog revisions.
fn download(
    url: &str,
    expected: Option<usize>,
    previous: Option<&str>,
    notify: impl Fn(u8),
) -> Result<Download, String> {
    let started = Instant::now();
    let mut req = curl();
    let max = expected.unwrap_or(12_000_000);
    req.args([
        "--speed-limit",
        "1024",
        "--speed-time",
        "3",
        "--max-time",
        "40",
        "--max-filesize",
        &max.to_string(),
    ]);
    if let Some(tag) = previous {
        req.args(["-H", &format!("If-None-Match: {tag}")]);
    }
    let mut child = req
        .arg(url)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| FAILED)?;
    let mut bytes = Vec::new();
    let report = |pct| {
        if expected.is_some() {
            notify(pct)
        }
    };
    let read = receive(child.stdout.take().unwrap(), &mut bytes, max, max, &report);
    if read.is_err() {
        let _ = child.kill();
    }
    let out = child.wait_with_output().map_err(|_| FAILED)?;
    read.map_err(|_| FAILED)?;
    let meta = std::str::from_utf8(&out.stderr).map_err(|_| FAILED)?;
    let mut fields = meta.lines();
    match fields.next() {
        Some("304") if previous.is_some() && out.status.success() && bytes.is_empty() => {
            return Ok(None)
        }
        Some("404" | "410") if expected.is_some() => return Err(STALE.into()),
        Some("200") => (),
        _ => return Err(FAILED.into()),
    }
    let tag = fields.next().and_then(strong_tag);
    let length = fields.next().and_then(|v| v.parse::<usize>().ok());
    if let (Some(want), Some(got)) = (expected, length) {
        if want != got {
            return Err("@deck:sizeError".into());
        }
    }
    if out.status.success() {
        if expected.or(length).is_some_and(|size| size != bytes.len()) {
            return Err(FAILED.into());
        }
        return Ok(Some((tag.map(String::from), bytes)));
    }
    let size = expected.or(length).ok_or(FAILED)?;
    let tag = tag.ok_or(FAILED)?;
    if !matches!(out.status.code(), Some(18 | 28 | 56 | 92))
        || bytes.is_empty()
        || size > max
        || bytes.len() >= size
    {
        return Err(FAILED.into());
    }
    let mut last = 100 * bytes.len() / size;
    while bytes.len() < size {
        if started.elapsed().as_secs() >= 110 {
            return Err(FAILED.into());
        }
        let parts = std::thread::scope(|scope| {
            let jobs: Vec<_> = (bytes.len()..size)
                .step_by(CHUNK)
                .take(PARALLEL)
                .map(|start| scope.spawn(move || chunk(url, tag, start, size)))
                .collect();
            jobs.into_iter()
                .map(|j| j.join().map_err(|_| FAILED)?)
                .collect::<Result<Vec<_>, String>>()
        })?;
        for part in parts {
            bytes.extend_from_slice(&part);
            let pct = 100 * bytes.len() / size;
            if pct > last && pct < 100 {
                notify(pct as u8);
                last = pct;
            }
        }
    }
    Ok(Some((Some(tag.to_owned()), bytes)))
}

#[test]
fn refuses_mixed_or_misaligned_ranges() {
    let tag = r#""a1-b2""#;
    assert_eq!(strong_tag(tag), Some(tag));
    for raw in ["", "W/\"a\"", "a", "\"a\n\"", "\"a\"b\""] {
        assert!(strong_tag(raw).is_none())
    }
    let meta = format!("206\n{tag}\n4\nbytes 10-13/14\n");
    assert!(valid_part(&meta, tag, 10, 13, 14));
    for bad in [
        meta.replace("206", "200"),
        meta.replace("a1", "a2"),
        meta.replace("10-13", "9-12"),
        meta.replace("/14", "/15"),
        meta.replace("\n4\n", "\n5\n"),
    ] {
        assert!(!valid_part(&bad, tag, 10, 13, 14));
    }
}

// Count bytes as curl delivers them, including bytes received before a resume.
// Use the catalog size for the whole package. Completion requires verification.
fn receive(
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
fn reports_live_and_resumed_progress() {
    use std::cell::RefCell;
    let samples = RefCell::new(Vec::new());
    let report = |p| samples.borrow_mut().push(p);
    let mut bytes = Vec::new();
    let data = vec![42u8; 65536];
    receive(&data[..32768], &mut bytes, data.len(), data.len(), &report).unwrap();
    receive(&data[32768..], &mut bytes, 32768, data.len(), &report).unwrap();
    assert_eq!(bytes, data);
    assert_eq!(*samples.borrow(), [25, 50, 75]);
    assert!(receive(&data[..2], &mut vec![], 1, data.len(), &report).is_err());
}
