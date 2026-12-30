// SPDX-License-Identifier: GPL-3.0-only
// Read-only inspection of Felucca 1.8.x snapshots. Format reference:
// https://github.com/hugelton/Felucca (storage.c, project.c and upreset.c).
// Never build a new flash image from this index.
use serde_json::{json, Value};

pub mod library;
const BLOCK: usize = 4096;
fn word(data: &[u8], at: usize) -> u32 {
    u32::from_le_bytes(data[at..at + 4].try_into().unwrap())
}
fn half(data: &[u8], at: usize) -> u16 {
    u16::from_le_bytes(data[at..at + 2].try_into().unwrap())
}
fn record(page: &[u8], object: u16, slot: u16) -> Option<(u32, &[u8])> {
    if page.len() != BLOCK
        || &page[..4] != b"FELU"
        || half(page, 4) != object
        || half(page, 6) != slot
        || word(page, 28) != crc32fast::hash(&page[..28])
    {
        return None;
    }
    let length = word(page, 12) as usize;
    if length > BLOCK - 256 {
        return None;
    }
    let body = &page[256..256 + length];
    (crc32fast::hash(body) == word(page, 16)).then_some((word(page, 8), body))
}
fn latest(data: &[u8], offset: usize, object: u16) -> Result<&[u8], ()> {
    let pair = data.get(offset..offset + 2 * BLOCK).ok_or(())?;
    let a = record(&pair[..BLOCK], object, 0);
    let b = record(&pair[BLOCK..], object, 1);
    match (a, b) {
        (Some((x, _)), Some((y, p))) if (1..0x80000000).contains(&y.wrapping_sub(x)) => Ok(p),
        (Some((_, p)), _) | (_, Some((_, p))) => Ok(p),
        _ if pair.iter().all(|v| *v == 255) => Ok(&[]),
        _ => Err(()),
    }
}
fn name(field: &[u8]) -> String {
    let b = field.split(|x| *x == 0).next().unwrap_or_default();
    if b.iter().all(|x| (32..=126).contains(x)) {
        String::from_utf8_lossy(b).trim().to_uppercase()
    } else {
        String::new()
    }
}
fn project(body: Result<&[u8], ()>) -> Value {
    let Ok(data) = body else {
        return json!({"unknown":true});
    };
    if data.is_empty() {
        return Value::Null;
    }
    if data.len() < 16 {
        return json!({"unknown":true});
    }
    let end = data.len() - 4;
    let valid = matches!(
        (word(data, 0), data.len()),
        (0x46554e41, 3840) | (0x46554e39, 3648) | (0x46554e38, 3584) | (0x46554e37, 3388)
    ) && word(data, 4) as usize == data.len()
        && data[..end].iter().fold(0x811c9dc5u32, |h, &v| {
            (h ^ u32::from(v)).wrapping_mul(16777619)
        }) == word(data, end)
        && (40..=240).contains(&half(data, 8));
    if !valid {
        return json!({"unknown":true});
    }
    json!({"name":name(&data[end-12..end]),"bpm":half(data,8),"crc":crc32fast::hash(data)})
}
pub fn inspect(data: &[u8], firmware: &str) -> Value {
    if data.len() != 1024 * 1024 || !firmware.to_ascii_uppercase().starts_with("FELUCCA V1.8.") {
        return Value::Null;
    }
    let projects: Vec<_> = (0..4)
        .map(|i| project(latest(data, 0x97000 + i * 2 * BLOCK, 1 + i as u16)))
        .collect();
    let banks = [latest(data, 0xdc000, 5), latest(data, 0xde000, 6)];
    let patches = library::patches(data);
    let (presets, unreadable) = preset_index(banks, patches.as_deref().map_err(|_| ()));
    json!({"projects":projects,"autosave":project(latest(data,0xe5000,9)),"presets":presets,"partial":unreadable})
}

// The editor returns the same saved banks as the flash records, without headers.
pub(crate) fn preset_index(
    banks: [Result<&[u8], ()>; 2],
    ext: Result<&[u8], ()>,
) -> (Vec<Value>, bool) {
    let mut presets = Vec::new();
    let mut unreadable = ext.is_err();
    let ext = ext.unwrap_or_default();
    if !ext.is_empty()
        && (ext.len() != 3728 || &ext[..4] != b"UPF6" || half(ext, 4) != 1 || half(ext, 6) != 32)
    {
        return (presets, true);
    }
    for (bank, bytes) in banks.into_iter().enumerate() {
        let Ok(b) = bytes else {
            unreadable = true;
            continue;
        };
        if b.is_empty() {
            continue;
        }
        if b.len() != 3080 || &b[..4] != b"UPB1" || half(b, 4) != 192 || half(b, 6) != 16 {
            unreadable = true;
            continue;
        }
        for (i, p) in b[8..].chunks_exact(192).enumerate() {
            if p[0] != 0xa5 {
                continue;
            }
            let n = p[3] as usize;
            let title = name(&p[4..16]);
            if !(1..=5).contains(&p[1])
                || n < 8
                || n > if p[1] >= 4 { 144 } else { 72 }
                || title.is_empty()
                || (p[1] >= 4 && p[16..16 + n].iter().any(|b| *b > 191))
            {
                unreadable = true;
                continue;
            }
            presets.push(json!({"slot":bank*16+i+1,"name":title,"engine":p[2],"digest":library::signature(p,ext,bank*16+i)}));
        }
    }
    (presets, unreadable)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn page(slot: u16, seq: u32, body: &[u8]) -> Vec<u8> {
        let mut p = vec![0xff; BLOCK];
        p[..4].copy_from_slice(b"FELU");
        p[4..6].copy_from_slice(&1u16.to_le_bytes());
        p[6..8].copy_from_slice(&slot.to_le_bytes());
        p[8..12].copy_from_slice(&seq.to_le_bytes());
        p[12..16].copy_from_slice(&(body.len() as u32).to_le_bytes());
        p[16..20].copy_from_slice(&crc32fast::hash(body).to_le_bytes());
        p[256..256 + body.len()].copy_from_slice(body);
        let h = crc32fast::hash(&p[..28]);
        p[28..32].copy_from_slice(&h.to_le_bytes());
        p
    }
    #[test]
    fn pair_wrap_torn_writes_and_deletion() {
        let mut bytes = [page(0, u32::MAX, b"previous"), page(1, 0, b"new")].concat();
        assert_eq!(latest(&bytes, 0, 1).unwrap(), b"new");
        bytes[BLOCK + 256] ^= 1;
        assert_eq!(latest(&bytes, 0, 1).unwrap(), b"previous");
        bytes[BLOCK..].copy_from_slice(&page(1, 1, b""));
        assert!(latest(&bytes, 0, 1).unwrap().is_empty());
        bytes[0] ^= 1;
        bytes[BLOCK + 12] ^= 1;
        assert!(latest(&bytes, 0, 1).is_err());
    }
    #[test]
    fn project_metadata() {
        let mut data = vec![255; 1048576];
        let mut b = vec![0; 3840];
        b[..4].copy_from_slice(b"ANUF");
        b[4..8].copy_from_slice(&3840u32.to_le_bytes());
        b[8] = 125;
        b[3824..3828].copy_from_slice(b"TEST");
        let sum = b[..3836].iter().fold(0x811c9dc5u32, |h, &v| {
            (h ^ u32::from(v)).wrapping_mul(16777619)
        });
        b[3836..].copy_from_slice(&sum.to_le_bytes());
        data[0x97000..0x98000].copy_from_slice(&page(0, 12, &b));
        let index = inspect(&data, "FELUCCA v1.8.6");
        assert_eq!(index["projects"][0]["bpm"], 125);
        assert_eq!(index["projects"][0]["name"], "TEST");
        assert!(index["projects"][1].is_null());
        assert!(inspect(&data, "SLOOP").is_null());
        b[8] = 120;
        assert_eq!(project(Ok(&b))["unknown"], true);
        assert!(inspect(&data[..1024], "FELUCCA v1.8.6").is_null());
    }
}

// A portable Felucca archive is *not* a flash image. Export only the objects
// accepted by its editor. No bootloader, firmware, raw unit ID or factory sector.
use super::backups;
use base64::{engine::general_purpose::STANDARD, Engine};
const INVALID: &str = "@deck:unreadableArchive";
fn sample(bytes: &[u8]) -> Result<&[u8], String> {
    if bytes.len() != 0x14000 {
        return Err(INVALID.into());
    }
    if bytes[..512].iter().all(|&b| b == 255) {
        return Ok(&[]);
    }
    let n = bytes[6] as usize;
    let size = word(bytes, 16) as usize;
    if &bytes[..4] != b"FSMP"
        || half(bytes, 4) != 1
        || !(1..=16).contains(&n)
        || size > bytes.len() - 512
        || crc32fast::hash(&bytes[512..512 + size]) != word(bytes, 20)
    {
        return Err(INVALID.into());
    }
    for i in 0..n {
        let at = 32 + 28 * i;
        let len = word(bytes, at + 4);
        let begin = word(bytes, at);
        let lo = word(bytes, at + 8);
        let hi = word(bytes, at + 12);
        let rate = word(bytes, at + 16);
        if !(1..=163840).contains(&len)
            || begin > size as u32
            || len.div_ceil(2) > size as u32 - begin
            || lo > hi
            || hi >= len
            || !(1..=262144).contains(&rate)
            || bytes[at + 24] > 88
            || bytes[at + 25] > bytes[at + 26]
        {
            return Err(INVALID.into());
        }
    }
    Ok(&bytes[..512 + size])
}
fn archive(data: &[u8], firmware: &str, slot: usize) -> Result<Value, String> {
    if !matches!(firmware, "FELUCCA v1.8.6" | "FELUCCA v1.8.5") || data.len() != 1048576 || slot > 4
    {
        return Err(INVALID.into());
    }
    let mut objects = vec![];
    let mut put = |id: usize, p: &[u8]| {
        objects.push(
            json!({"id":id,"data":STANDARD.encode(p),"size":p.len(),"crc":crc32fast::hash(p)}),
        )
    };
    let mut projects = vec![latest(data, 0xe5000, 9).map_err(|_| INVALID)?];
    for i in 0..4 {
        projects.push(latest(data, 0x97000 + 2 * i * BLOCK, 1 + i as u16).map_err(|_| INVALID)?)
    }
    if projects[slot].is_empty()
        || projects
            .iter()
            .any(|b| !b.is_empty() && (b.len() != 3840 || project(Ok(b))["bpm"].is_null()))
    {
        return Err(INVALID.into());
    }
    put(0, projects[slot]);
    let settings = latest(data, 0xfc000, 0).map_err(|_| INVALID)?;
    if settings.len() != 572 || &settings[..4] != b"4REP" {
        return Err(INVALID.into());
    }
    put(1, settings);
    for (i, p) in projects.iter().enumerate().skip(1) {
        put(i + 1, p)
    }
    for i in 0..2 {
        let bank = latest(data, 0xdc000 + 2 * i * BLOCK, 5 + i as u16).map_err(|_| INVALID)?;
        if !bank.is_empty()
            && (bank.len() != 3080
                || &bank[..4] != b"UPB1"
                || half(bank, 4) != 192
                || half(bank, 6) != 16)
        {
            return Err(INVALID.into());
        }
        put(i + 6, bank);
    }
    put(8, &[]);
    let fm6 = [&data[0x9f000..0xa0000], &data[0xfe000..0xff000]].concat();
    let bank = latest(&fm6, 0, 8).map_err(|_| INVALID)?;
    if !bank.is_empty()
        && (bank.len() != 3728
            || &bank[..4] != b"UPF6"
            || half(bank, 4) != 1
            || half(bank, 6) != 32)
    {
        return Err(INVALID.into());
    }
    put(9, bank);
    for i in 0..3 {
        let at = 0xa0000 + i * 0x14000;
        put(32 + i, sample(&data[at..at + 0x14000])?);
    }
    Ok(json!({"format":"felucca-backup","version":1,"firmware":firmware,"objects":objects}))
}
#[tauri::command]
pub async fn export_music(
    app: tauri::AppHandle,
    file: String,
    sha: String,
    slot: usize,
) -> Result<String, String> {
    let dir = backups::folder(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        use std::{io::Write, path::Path};
        if Path::new(&file).file_name().and_then(|s| s.to_str()) != Some(file.as_str())
            || !file.ends_with(".bin")
        {
            return Err(INVALID.to_string());
        }
        let copy = backups::verify(&dir.join(&file))?;
        if copy.display["sha"] != sha {
            return Err(INVALID.to_string());
        }
        let music = archive(
            &copy.data,
            copy.display["firmware"].as_str().ok_or(INVALID)?,
            slot,
        )?;
        let dest = dir.join(format!("Felucca-music-{}-{}.json", &sha[..16], slot));
        let out = serde_json::to_vec_pretty(&music).map_err(|_| INVALID)?;
        let mut tmp = tempfile::NamedTempFile::new_in(&dir).map_err(|_| "@deck:folderError")?;
        tmp.write_all(&out).map_err(|_| "@deck:folderError")?;
        tmp.as_file().sync_all().map_err(|_| "@deck:folderError")?;
        if !dest.exists() {
            tmp.persist_noclobber(&dest)
                .map_err(|_| "@deck:folderError")?;
        }
        if !dest
            .symlink_metadata()
            .is_ok_and(|m| m.is_file() && m.len() == out.len() as u64)
            || std::fs::read(&dest).map_err(|_| INVALID)? != out
        {
            return Err("@deck:folderError".into());
        }
        Ok(dest.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[test]
fn export_refuses_missing_or_malformed_objects() {
    assert!(archive(&vec![255; 1048576], "FELUCCA v1.8.6", 0).is_err());
    assert!(archive(&[], "SLOOP", 3).is_err());
    assert!(sample(&vec![255; 0x14000]).unwrap().is_empty());
    assert!(sample(&vec![0; 0x14000]).is_err());
}
