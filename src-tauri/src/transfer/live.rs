// SPDX-License-Identifier: GPL-3.0-only
// PROJECT op 2 never loads, saves or stops a project. The explicit comparison
// uses BACKUP_LIST, which stops playback but never writes to the instrument.
// No arbitrary command bytes come from the webview.
use super::*;

const TEMPO: &[u8] = &[0xf0, 0x7d, 0x46, 0x4c, 2, 1, 0, 0xf7]; // GET global G_BPM
const INVALID: &str = "@deck:liveUnavailable";

fn response(m: &mut impl Wire, request: &[u8]) -> Res<Vec<u8>> {
    m.send(request)?;
    let end = Instant::now() + Duration::from_millis(650);
    while Instant::now() < end {
        let reply = m.packet(end.saturating_duration_since(Instant::now()))?;
        if reply.starts_with(&request[..request.len() - 1])
            && reply.last() == Some(&0xf7)
            && reply.len() > request.len()
        {
            return Ok(reply);
        }
    }
    Err(INVALID.into())
}

fn read_state(m: &mut impl Wire) -> Res<Value> {
    let v = felucca_version(&response(m, ED_INFO)?).ok_or(INVALID)?;
    if !matches!(v.as_str(), "1.8.5" | "1.8.6") {
        return Err(INVALID.into());
    }
    let packet = response(m, TEMPO)?;
    let bpm = match packet.as_slice() {
        [_, _, _, _, _, _, _, lo @ 0..=127, hi @ 0..=127, 0xf7] => {
            i32::from(*lo) + 128 * i32::from(*hi) - 8192
        }
        _ => return Err(INVALID.into()),
    };
    if !(40..=240).contains(&bpm) {
        return Err(INVALID.into());
    }
    let mut used = [false; 4];
    for (i, flag) in used.iter_mut().enumerate() {
        let request = [0xf0, 0x7d, 0x46, 0x4c, 9, 2, i as u8, 0xf7];
        *flag = match response(m, &request)?.as_slice() {
            [_, _, _, _, _, _, _, n @ 0..=1, 0xf7] => *n == 1,
            _ => return Err(INVALID.into()),
        };
    }
    Ok(serde_json::json!({"version":v,"bpm":bpm,"used":used}))
}

// Felucca EDITOR_PROTOCOL.md, BACKUP_LIST (65) and BACKUP_GET (66).
// Only return project checksums and preset slot digests. No arbitrary
// object IDs, offsets, or raw music data cross the IPC boundary.
const LIST: &[u8] = &[240, 125, 70, 76, 65, 247];
fn number(b: &[u8]) -> u32 {
    b.iter()
        .rev()
        .fold(0u32, |n, byte| (n << 7) | u32::from(*byte))
}
struct Inventory {
    checksums: [Option<u32>; 4],
    banks: [(u32, u32); 3],
}
fn inventory(m: &mut impl Wire) -> Res<Inventory> {
    let packet = response(m, LIST)?;
    if packet.len() != 9 + 13 * 11 || packet[5..8] != [1, 0, 13] {
        return Err(INVALID.into());
    }
    let mut result = [None; 4];
    let ids = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 32, 33, 34];
    let mut banks = [(0, 0); 3];
    for (r, id) in packet[8..packet.len() - 1].chunks_exact(11).zip(ids) {
        if r[0] != id || r[5] > 15 || r[10] > 15 || r.iter().any(|b| *b > 127) {
            return Err(INVALID.into());
        }
        if let Some(i) = [6, 7, 9].iter().position(|v| *v == id) {
            banks[i] = (number(&r[1..6]), number(&r[6..]));
        }
        if (2..=5).contains(&id) {
            let crc = number(&r[6..]);
            result[usize::from(id - 2)] = match number(&r[1..6]) {
                0 if crc == 0 => None,
                3840 => Some(crc),
                _ => return Err(INVALID.into()),
            }
        }
    }
    Ok(Inventory {
        checksums: result,
        banks,
    })
}
fn bank_bytes(m: &mut impl Wire, id: u8, (len, crc): (u32, u32)) -> Res<Vec<u8>> {
    let max = match id {
        6 | 7 => 3080,
        9 => 3728,
        _ => return Err(INVALID.into()),
    };
    if len == 0 && crc == 0 {
        return Ok(vec![]);
    }
    if len != max {
        return Err(INVALID.into());
    }
    let mut out = Vec::with_capacity(len as usize);
    while out.len() < len as usize {
        let offset = out.len();
        let count = (len as usize - offset).min(256);
        let mut req = [240, 125, 70, 76, 66, id, 0, 0, 0, 0, 0, 0, 0, 247];
        req[6] = (offset & 127) as u8;
        req[7] = (offset >> 7) as u8;
        req[11] = (count & 127) as u8;
        req[12] = (count >> 7) as u8;
        m.send(&req)?;
        let reply = m.packet(Duration::from_secs(2))?;
        if reply.len() != 15 + count + count.div_ceil(7)
            || reply[..6] != req[..6]
            || reply[6] != 0
            || reply[7..14] != req[6..13]
            || reply.last() != Some(&247)
        {
            return Err(INVALID.into());
        }
        for group in reply[14..reply.len() - 1].chunks(8) {
            if group[0] >> (group.len() - 1) != 0 || group.iter().any(|b| *b > 127) {
                return Err(INVALID.into());
            }
            for (i, &byte) in group[1..].iter().enumerate() {
                out.push(byte | (((group[0] >> i) & 1) << 7));
            }
        }
    }
    if out.len() != len as usize || crc32fast::hash(&out) != crc {
        return Err(INVALID.into());
    }
    Ok(out)
}
fn preset_digests(m: &mut impl Wire, banks: [(u32, u32); 3]) -> Res<Value> {
    let a = bank_bytes(m, 6, banks[0])?;
    let b = bank_bytes(m, 7, banks[1])?;
    let ext = bank_bytes(m, 9, banks[2])?;
    let (presets, partial) = crate::felucca::preset_index([Ok(&a), Ok(&b)], Ok(&ext));
    if partial {
        return Err(INVALID.into());
    }
    let mut slots = vec![Value::Null; 32];
    for p in presets {
        let slot = p["slot"].as_u64().ok_or(INVALID)? as usize;
        slots[slot - 1] = p["digest"].clone();
    }
    Ok(slots.into())
}
#[tauri::command]
pub async fn felucca_status(socket: String, expected: String) -> Res<Value> {
    query(socket, expected, false).await
}
#[tauri::command]
pub async fn felucca_project_checksums(socket: String, expected: String) -> Res<Value> {
    query(socket, expected, true).await
}
async fn query(socket: String, expected: String, compare: bool) -> Res<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = portal::lock()?;
        let port = selected()?;
        if !expected.starts_with("FM-1_")
            || socket != profile_keys(&port).0
            || !fs::read_to_string(port.usb.join("product"))
                .is_ok_and(|s| s.trim().eq_ignore_ascii_case("Felucca"))
        {
            return Err("@deck:connectionChanged".into());
        }
        let mut wire = open(&port)?;
        if ask(&mut wire, QUERY)? != expected || selected()? != port {
            return Err("@deck:connectionChanged".into());
        }
        // Only this editor session can receive the longer ED_INFO response.
        wire.max_packet = 664;
        let mut result = read_state(&mut wire)?;
        if compare {
            if selected()? != port {
                return Err("@deck:connectionChanged".into());
            }
            let Inventory { checksums, banks } = inventory(&mut wire)?;
            if checksums
                .iter()
                .enumerate()
                .any(|(i, crc)| result["used"][i] != crc.is_some())
            {
                return Err(INVALID.into());
            }
            result["checksums"] = serde_json::json!(checksums);
            // Unsupported banks must never appear as an empty synth.
            result["presets"] = preset_digests(&mut wire, banks).unwrap_or(Value::Null);
        }
        if selected()? != port {
            return Err("@deck:connectionChanged".into());
        }
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[derive(Default)]
    struct Capture {
        sent: Vec<Vec<u8>>,
        broken: bool,
    }
    impl Wire for Capture {
        fn send(&mut self, data: &[u8]) -> Res<()> {
            self.sent.push(data.to_vec());
            Ok(())
        }
        fn packet(&mut self, _: Duration) -> Res<Vec<u8>> {
            let mut r = self.sent.last().unwrap().clone();
            r.pop();
            match r[4] {
                1 => r.extend(b"FELUCCA v1.8.6\0"),
                2 => r.extend([120, 64]),
                9 => r.push(if self.broken { 2 } else { u8::from(r[6] == 3) }),
                _ => panic!("unexpected editor command"),
            }
            r.push(0xf7);
            Ok(r)
        }
    }
    #[test]
    fn only_query_tempo_and_slots() {
        let mut m = Capture::default();
        let data = read_state(&mut m).unwrap();
        assert_eq!(
            data,
            serde_json::json!({"version":"1.8.6","bpm":120,"used":[false,false,false,true]})
        );
        assert_eq!(m.sent.len(), 6);
        assert_eq!(m.sent[0], ED_INFO);
        assert_eq!(m.sent[1], [240, 125, 70, 76, 2, 1, 0, 247]);
        for slot in 0..4 {
            assert_eq!(m.sent[slot + 2], [240, 125, 70, 76, 9, 2, slot as u8, 247]);
        }
        m.broken = true;
        assert!(read_state(&mut m).is_err());
    }

    #[test]
    fn exact_comparison_only_uses_list_and_rejects_bad_replies() {
        struct List(Vec<u8>);
        impl Wire for List {
            fn send(&mut self, data: &[u8]) -> Res<()> {
                assert_eq!(data, LIST);
                Ok(())
            }
            fn packet(&mut self, _: Duration) -> Res<Vec<u8>> {
                Ok(self.0.clone())
            }
        }
        let mut v = vec![240, 125, 70, 76, 65, 1, 0, 13];
        for id in [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 32, 33, 34] {
            v.push(id);
            if id == 2 {
                v.extend([0, 30, 0, 0, 0, 127, 127, 127, 127, 15]);
            } else {
                v.extend([0; 10]);
            }
        }
        v.push(247);
        assert_eq!(
            inventory(&mut List(v.clone())).unwrap().checksums,
            [Some(u32::MAX), None, None, None]
        );
        for (index, value) in [(6, 3), (7, 12), (30, 1), (32, 31), (40, 16), (50, 1)] {
            let mut bad = v.clone();
            bad[index] = value;
            assert!(inventory(&mut List(bad)).is_err());
        }
        v.remove(30);
        assert!(inventory(&mut List(v)).is_err());
    }

    #[test]
    fn editor_banks_are_bounded_and_checked_before_comparison() {
        #[derive(Default)]
        struct Mock {
            req: Vec<u8>,
            raw: Vec<u8>,
            wrong: bool,
        }
        impl Wire for Mock {
            fn send(&mut self, data: &[u8]) -> Res<()> {
                assert_eq!(&data[..6], &[240, 125, 70, 76, 66, 6]);
                self.req = data.to_vec();
                Ok(())
            }
            fn packet(&mut self, _: Duration) -> Res<Vec<u8>> {
                let mut v = self.req[..6].to_vec();
                v.push(if self.wrong { 1 } else { 0 });
                v.extend(&self.req[6..13]);
                let off = number(&self.req[6..11]) as usize;
                let n = number(&self.req[11..13]) as usize;
                assert!((1..=256).contains(&n));
                for part in self.raw[off..off + n].chunks(7) {
                    v.push(
                        part.iter()
                            .enumerate()
                            .fold(0, |mask, (i, b)| mask | ((b >> 7) << i)),
                    );
                    v.extend(part.iter().map(|b| b & 127));
                }
                v.push(247);
                Ok(v)
            }
        }
        let mut m = Mock {
            raw: vec![0; 3080],
            ..Default::default()
        };
        m.raw[..8].copy_from_slice(b"UPB1\xc0\0\x10\0");
        m.raw[8..16].copy_from_slice(&[0xa5, 4, 0, 8, b'B', b'A', b'S', b'S']);
        m.raw[24] = 180;
        let meta = (3080, crc32fast::hash(&m.raw));
        let slots = preset_digests(&mut m, [meta, (0, 0), (0, 0)]).unwrap();
        assert_eq!(slots[0].as_str().unwrap().len(), 64);
        assert!(slots[1].is_null());
        assert!(bank_bytes(&mut m, 6, (3080, 1)).is_err());
        assert!(bank_bytes(&mut m, 6, (u32::MAX, 0)).is_err());
        assert!(bank_bytes(&mut m, 0, meta).is_err());
        m.wrong = true;
        assert!(bank_bytes(&mut m, 6, meta).is_err());
    }
}
