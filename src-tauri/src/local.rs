// FWSC interoperability checks based on m-flasher web/lib/formats.js.
// Copyright (c) 2026 Julius Vitkauskas. MIT notice in ../../THIRD_PARTY.md.
use super::*;

pub(super) fn image(raw: &[u8]) -> Vec<u8> {
    raw.iter()
        .enumerate()
        .filter_map(|(i, &b)| (i >= 960 || i % 48 != 47).then_some(b))
        .collect()
}
fn crc(data: &[u8]) -> u16 {
    data.iter().fold(0u16, |mut c, &b| {
        c ^= (b as u16) << 8;
        for _ in 0..8 {
            c = (c << 1) ^ if c & 0x8000 != 0 { 0x1021 } else { 0 };
        }
        c
    })
}
fn record(data: &[u8]) -> Vec<u8> {
    let mut mask = 0xffffu16;
    data.iter()
        .map(|b| {
            let v = b ^ mask as u8;
            mask = (mask << 1) ^ if mask & 0x8000 != 0 { 0x1021 } else { 0 };
            v
        })
        .collect()
}
fn word(b: &[u8], i: usize) -> u16 {
    u16::from_le_bytes([b[i], b[i + 1]])
}
fn size(b: &[u8], i: usize) -> usize {
    u32::from_le_bytes(b[i..i + 4].try_into().unwrap()) as usize
}

// Only the standard 20-marker layout can be served by image.
pub fn inspect(raw: &[u8], digest: &str) -> Option<Value> {
    if !(4096..=16000000).contains(&raw.len()) {
        return None;
    }
    let mut id = String::new();
    let mut ended = false;
    for i in 0..20 {
        let b = raw[i * 48 + 47];
        if b == 125 {
            ended = true;
            continue;
        }
        if ended {
            return None;
        }
        id.push(b.wrapping_sub(i as u8 + 1) as char);
    }
    let v = id.strip_prefix("FM-1_")?;
    if v.len() < 3 || !v.bytes().all(|c| c.is_ascii_digit()) || v.starts_with('0') {
        return None;
    }
    let img = image(raw);
    let h = record(&img[..64]);
    if crc(&h[2..]) != word(&h, 0) || size(&h, 4) != img.len() {
        return None;
    }
    let end = 64 + 80 * word(&h, 8) as usize;
    let list = img.get(64..end)?;
    if crc(list) != word(&h, 2) {
        return None;
    }
    let mut flash = false;
    let mut budget = img.len();
    for row in list.chunks_exact(80) {
        let e = record(row);
        let off = size(&e, 8);
        let len = size(&e, 12);
        budget = budget.checked_sub(len)?;
        let data = img.get(off..off.checked_add(len)?)?;
        if off < end || crc(data) != word(&e, 4) {
            return None;
        }
        if e[64..].starts_with(b"flash.bin\0") {
            if flash || word(&e, 0) != 0 || len <= 0x4000 || len > 0x100000 || len % 4096 != 0 {
                return None;
            }
            flash = true;
        }
    }
    flash.then(||serde_json::json!({"product":id,"name":"FM-1","version":v,"sha256":digest,"size":raw.len()}))
}

#[cfg(test)]
pub(super) fn test_package() -> Vec<u8> {
    let mut img = vec![0u8; 144 + 0x5000];
    let mut row = [0u8; 80];
    row[8] = 144;
    row[13] = 0x50;
    row[64..73].copy_from_slice(b"flash.bin");
    img[64..144].copy_from_slice(&record(&row));
    let mut h = [0u8; 64];
    h[2..4].copy_from_slice(&crc(&img[64..144]).to_le_bytes());
    h[4..8].copy_from_slice(&(img.len() as u32).to_le_bytes());
    h[8] = 1;
    let check = crc(&h[2..]);
    h[..2].copy_from_slice(&check.to_le_bytes());
    img[..64].copy_from_slice(&record(&h));
    let mut raw = Vec::new();
    for (i, c) in img[..940].chunks(47).enumerate() {
        raw.extend(c);
        raw.push(b"FM-1_900".get(i).map_or(125, |b| b + i as u8 + 1));
    }
    raw.extend(&img[940..]);
    raw
}

#[test]
fn validate_local() {
    assert_eq!(crc(b"123456789"), 0x31c3);
    let mut raw = test_package();
    assert_eq!(inspect(&raw, "test").unwrap()["product"], "FM-1_900");
    let marker = 5 * 48 + 47;
    raw[marker] = b'0' + 6;
    assert!(inspect(&raw, "test").is_none());
    raw[marker] = b'9' + 6;
    for i in [0, 47, 80, 4095] {
        raw[i] ^= 1;
        assert!(inspect(&raw, "test").is_none());
        raw[i] ^= 1;
    }
    assert!(inspect(&raw[..5000], "test").is_none());
}
