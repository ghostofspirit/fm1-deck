// SPDX-License-Identifier: GPL-3.0-only
// FM-1 transport adapted from fm1ota.js and fm1pkg.js, The Firmware Hub.
// Copyright (C) 2026 Leo Kuroshita (@kurogedelic), Hügelton Instruments
use super::*;
use std::{
    io::{ErrorKind, Read, Write},
    os::unix::fs::OpenOptionsExt,
    path::PathBuf,
    thread::sleep,
    time::Instant,
};
type Res<T> = Result<T, String>;
const UPGRADE: &[u8] = &[240, 34, 36, 53, 127, 247];
const FULL: &[u8] = &[240, 0, 50, 69, 8, 0, 0, 64, 0, 126, 1, 247];
const FIRST: u32 = 0xe0000000;
const LAST: u32 = 0xf0000000;
#[derive(Clone, Debug, PartialEq)]
pub struct Port {
    path: PathBuf,
    usb: PathBuf,
    generation: String,
}
// Only expose digests to the UI. USB location is a hint, never a device ID.
pub fn profile_keys(p: &Port) -> (String, String) {
    let socket = format!("{:x}", Sha256::digest(p.usb.as_os_str().as_encoded_bytes()));
    let serial = fs::read_to_string(p.usb.join("serial")).unwrap_or_default();
    let s = serial.trim();
    let key = if s.len() < 6
        || s.bytes().all(|b| b == s.as_bytes()[0])
        || matches!(s, "123456" | "12345678" | "123456789" | "0123456789")
    {
        String::new()
    } else {
        format!("{:x}", Sha256::digest(s.as_bytes()))
    };
    (socket, key)
}
fn ports() -> Vec<Port> {
    let mut ports = vec![];
    for item in fs::read_dir("/sys/class/sound")
        .into_iter()
        .flatten()
        .flatten()
    {
        let name = item.file_name();
        let n = name.to_string_lossy();
        if !n.starts_with("midiC") || !n.ends_with("D0") {
            continue;
        }
        let Ok(usb) = item.path().join("../../../..").canonicalize() else {
            continue;
        };
        if let Ok(generation) = fs::read_to_string(usb.join("devnum")) {
            ports.push(Port {
                path: PathBuf::from("/dev/snd").join(name),
                usb,
                generation,
            })
        }
    }
    ports
}
pub fn selected() -> Res<Port> {
    let mut ps = ports();
    ps.retain(|p| fs::read_to_string(p.usb.join("product")).is_ok_and(|s| candidate(&s)));
    if ps.len() != 1 {
        return Err("@deck:normal".into());
    }
    Ok(ps.remove(0))
}
trait Wire {
    fn send(&mut self, buf: &[u8]) -> Res<()>;
    fn packet(&mut self, timeout: Duration) -> Res<Vec<u8>>;
}
pub(super) mod live;
struct Midi {
    file: fs::File,
    max_packet: usize,
}
fn open(p: &Port) -> Res<Midi> {
    let f = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .custom_flags(libc::O_NONBLOCK)
        .open(&p.path)
        .map_err(|e| format!("@deck:portBusy {e}"))?;
    if !ports().contains(p) {
        return Err("@deck:connectionChanged".into());
    }
    Ok(Midi { file: f, max_packet: 128 })
}
impl Wire for Midi {
    fn send(&mut self, mut b: &[u8]) -> Res<()> {
        let end = Instant::now() + Duration::from_secs(3);
        while !b.is_empty() {
            match self.file.write(b) {
                Ok(0) => return Err("@deck:closed".into()),
                Ok(n) => b = &b[n..],
                Err(e) if e.kind() == ErrorKind::WouldBlock && Instant::now() < end => {
                    sleep(Duration::from_millis(2))
                }
                Err(e) => return Err(e.to_string()),
            }
        }
        Ok(())
    }
    fn packet(&mut self, timeout: Duration) -> Res<Vec<u8>> {
        let end = Instant::now() + timeout;
        let mut v = vec![];
        let mut b = [0];
        while Instant::now() < end {
            match self.file.read(&mut b) {
                Ok(0) => return Err("@deck:disconnected".into()),
                Ok(_) => match b[0] {
                    240 => {
                        v.clear();
                        v.push(240)
                    }
                    247 if !v.is_empty() => {
                        v.push(247);
                        return Ok(v);
                    }
                    0..=127 if !v.is_empty() && v.len() < self.max_packet => v.push(b[0]),
                    248..=255 => (),
                    _ => v.clear(),
                },
                Err(e) if e.kind() == ErrorKind::WouldBlock => sleep(Duration::from_millis(2)),
                Err(e) => return Err(e.to_string()),
            }
        }
        Err("@deck:timeout".into())
    }
}
fn ask(m: &mut impl Wire, q: &[u8]) -> Res<String> {
    m.send(q)?;
    let end = Instant::now() + Duration::from_millis(1100);
    while Instant::now() < end {
        let packet = m.packet(end.saturating_duration_since(Instant::now()))?;
        if let Some(id) = read_id(&packet) {
            return Ok(id);
        }
    }
    Err("@deck:noIdentity".into())
}
fn handshake(m: &mut impl Wire) -> Res<String> {
    let id = ask(m, QUERY)?;
    if id.starts_with("FM-1_") && id.len() == 8 && !id.starts_with("FM-1_0") {
        if let Ok(long) = ask(m, FULL) {
            if long.starts_with(&id) {
                return Ok(long);
            }
        }
    }
    Ok(id)
}
pub fn inspect() -> Res<(Port, String)> {
    let port = selected()?;
    let id = handshake(&mut open(&port)?)?;
    if !id.starts_with("FM-1_") {
        return Err("@deck:normalMode".into());
    }
    Ok((port, id))
}
pub(super) fn encode(data: &[u8]) -> Vec<u8> {
    let mut out = vec![240];
    let (mut bits, mut acc) = (0, 0u32);
    for &x in data {
        acc |= (x as u32) << bits;
        bits += 8;
        while bits >= 7 {
            out.push((acc & 127) as u8);
            bits -= 7;
            acc >>= 7
        }
    }
    if bits > 0 {
        out.push(acc as u8)
    }
    out.push(247);
    out
}
pub(super) fn sum(bytes: &[u8]) -> u8 {
    !bytes.iter().copied().fold(0u8, u8::wrapping_add)
}
fn reply(addr: u32, data: &[u8], flags: u8) -> Vec<u8> {
    let mut body = vec![0, 89, 48];
    body.extend_from_slice(&((data.len() + 8) as u16).to_le_bytes());
    body.extend([0, flags]);
    body.extend(addr.to_le_bytes());
    body.extend(&(data.len() as u32).to_le_bytes()[..3]);
    body.extend(data);
    body.push(sum(&body[6..]));
    encode(&body)
}
fn request(packet: &[u8]) -> Option<(u32, usize, u8)> {
    let d = unpack(packet)?;
    if d.len() != 15 || d[..3] != [0, 89, 48] || d[14] != sum(&d[6..14]) {
        return None;
    }
    Some((
        u32::from_le_bytes(d[7..11].try_into().ok()?),
        u32::from_le_bytes([d[11], d[12], d[13], 0]) as usize,
        d[6],
    ))
}
pub(super) fn image(raw: &[u8]) -> Vec<u8> {
    raw.iter()
        .enumerate()
        .filter_map(|(i, &b)| (i >= 960 || i % 48 != 47).then_some(b))
        .collect()
}
fn serve(m: &mut impl Wire, img: &[u8], finish: u32, report: &impl Fn(String)) -> Res<()> {
    let first = finish == FIRST;
    let idle = Duration::from_secs(if first { 10 } else { 180 });
    let mut until = Instant::now() + idle;
    let mut count = 0;
    while Instant::now() < until {
        let pkt = m.packet(until.saturating_duration_since(Instant::now()))?;
        let Some((addr, n, flags)) = request(&pkt) else {
            continue;
        };
        if addr == FIRST || addr == LAST {
            if addr != finish || count == 0 {
                return Err("@deck:unexpected".into());
            }
            m.send(&reply(addr, b"success\0", 0))?;
            return Ok(());
        }
        let start = addr as usize;
        if n == 0 || n > 512 || start + n > img.len() {
            return Err("@deck:range".into());
        }
        sleep(Duration::from_millis(10));
        m.send(&reply(addr, &img[start..start + n], flags))?;
        count += 1;
        if count == 1 || count % 10 == 0 {
            report(format!(
                "{} · @deck:blocks: {count}",
                if first {
                    "@deck:deviceCheck"
                } else {
                    "@deck:writing"
                }
            ))
        }
        until = Instant::now() + idle;
    }
    Err("@deck:silent".into())
}
fn reconnect(port: &Port, loader: bool, expected: &str) -> Res<Midi> {
    let end = Instant::now() + Duration::from_secs(50);
    sleep(Duration::from_secs(3));
    while Instant::now() < end {
        for p in ports().into_iter().filter(|p| p.usb == port.usb) {
            if let Ok(mut m) = open(&p) {
                if let Ok(id) = handshake(&mut m) {
                    if (loader && id.starts_with("ota-FM-1_")) || (!loader && id == expected) {
                        return Ok(m);
                    }
                }
            }
        }
        sleep(Duration::from_millis(750));
    }
    Err(if loader {
        "@deck:loaderTimeout"
    } else {
        "@deck:mismatch"
    }
    .into())
}
pub fn install(
    port: &Port,
    before: &str,
    product: &str,
    raw: &[u8],
    report: impl Fn(String),
) -> Res<()> {
    let img = image(raw);
    if &selected()? != port {
        return Err("@deck:deviceChanged".into());
    }
    let mut device = open(port)?;
    if handshake(&mut device)? != before {
        return Err("@deck:firmwareChanged".into());
    }
    report("@deck:preparingDevice".into());
    device.send(UPGRADE)?;
    sleep(Duration::from_secs(2));
    serve(&mut device, &img, FIRST, &report)?;
    drop(device);
    report("@deck:waitingLoader".into());
    let mut loader = reconnect(port, true, product)?;
    loader.send(UPGRADE)?;
    sleep(Duration::from_secs(2));
    serve(&mut loader, &img, LAST, &report)?;
    drop(loader);
    report("@deck:reboot".into());
    reconnect(port, false, product)?;
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::VecDeque;
    #[derive(Default)]
    struct Fake {
        requests: VecDeque<Vec<u8>>,
        sent: Vec<Vec<u8>>,
    }
    impl Wire for Fake {
        fn send(&mut self, buf: &[u8]) -> Res<()> {
            self.sent.push(buf.to_vec());
            Ok(())
        }
        fn packet(&mut self, _: Duration) -> Res<Vec<u8>> {
            self.requests.pop_front().ok_or("timeout".into())
        }
    }
    fn ask_block(addr: u32, n: u32) -> Vec<u8> {
        let mut d = vec![0, 89, 48, 8, 0, 0, 3];
        d.extend(addr.to_le_bytes());
        d.extend(&n.to_le_bytes()[..3]);
        d.push(sum(&d[6..]));
        encode(&d)
    }
    #[test]
    fn both_stages() {
        for finish in [FIRST, LAST] {
            let mut m = Fake::default();
            m.requests.extend([ask_block(1, 3), ask_block(finish, 0)]);
            serve(&mut m, &[0, 128, 255, 42], finish, &|_| {}).unwrap();
            assert_eq!(m.sent.len(), 2);
            let bytes = unpack(&m.sent[0]).unwrap();
            assert_eq!(
                bytes[..17],
                [0, 89, 48, 11, 0, 0, 3, 1, 0, 0, 0, 3, 0, 0, 128, 255, 42]
            );
            assert_eq!(bytes[17], sum(&bytes[6..17]));
            assert_eq!(m.sent[1], reply(finish, b"success\0", 0));
        }
    }
    #[test]
    fn rejects_bad_requests() {
        for packet in [
            ask_block(8, 1),
            ask_block(0, 513),
            ask_block(FIRST, 0),
            ask_block(u32::MAX, 512),
            vec![240, 247],
        ] {
            let mut m = Fake::default();
            m.requests.push_back(packet);
            assert!(serve(&mut m, &[1; 8], FIRST, &|_| {}).is_err());
            assert!(m.sent.is_empty());
        }
        let mut bad = ask_block(0, 5);
        bad[10] ^= 1;
        assert!(request(&bad).is_none());
    }
    #[test]
    fn marker_removal() {
        let mut data = [42; 1000];
        for i in 0..20 {
            data[i * 48 + 47] = 125
        }
        assert_eq!(image(&data), vec![42; 980])
    }
    #[test]
    fn loader_is_not_normal_device() {
        let mut data = [0; 34];
        data[1] = 89;
        data[2] = 17;
        data[6..18].copy_from_slice(b"ota-FM-1_900");
        let pkt = encode(&data);
        assert!(identity(&pkt).is_none());
        assert_eq!(read_id(&pkt).as_deref(), Some("ota-FM-1_900"));
    }
}

// M-Flasher's soft download request is distinct from the firmware write mode.
pub(super) fn enter_reader(socket: &str, expected: &str, manual: bool) -> Res<Port> {
    let p = selected()?;
    if profile_keys(&p).0 != socket || !expected.starts_with("FM-1_") {
        return Err("@deck:connectionChanged".into());
    }
    let mut device = open(&p)?;
    if ask(&mut device, QUERY)? != expected || selected()? != p {
        return Err("@deck:connectionChanged".into());
    }
    if !manual {
        device.send(&[0xf0, 0x22, 0x24, 0x35, 0x7d, 0xf7])?;
    }
    Ok(p)
}
impl Port {
    pub(super) fn usb_root(&self) -> &std::path::Path {
        &self.usb
    }
}
