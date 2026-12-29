// Exports never create .bin files. Work only on verified editor objects in memory.
use super::*;
use sha2::{Digest, Sha256};
use std::path::Path;
type Res<T> = Result<T, String>;
const IO: &str = "@deck:folderError";
fn pick(dir: &Path, r: &Value) -> Res<backups::CopyInfo> {
    let name = r["file"].as_str().ok_or(INVALID)?;
    if !name.ends_with(".bin") || Path::new(name).file_name().and_then(|s| s.to_str()) != Some(name)
    {
        return Err(INVALID.into());
    }
    let copy = backups::verify(&dir.join(name))?;
    if copy.display["sha"] != r["sha"]
        || copy.display["content"]["partial"] != false
        || !matches!(
            copy.display["firmware"].as_str(),
            Some("FELUCCA v1.8.5" | "FELUCCA v1.8.6")
        )
    {
        return Err(INVALID.into());
    }
    Ok(copy)
}
pub(super) fn patches(data: &[u8]) -> Res<Vec<u8>> {
    let pair = [&data[0x9f000..0xa0000], &data[0xfe000..0xff000]].concat();
    let bytes = latest(&pair, 0, 8).map_err(|_| INVALID)?;
    if bytes.is_empty() {
        return Ok(vec![]);
    }
    if bytes.len() != 3728 || &bytes[..4] != b"UPF6" || half(bytes, 4) != 1 || half(bytes, 6) != 32
    {
        return Err(INVALID.into());
    }
    Ok(bytes.to_vec())
}
fn object(base: &Value, id: usize) -> Res<Vec<u8>> {
    STANDARD
        .decode(base["objects"][id]["data"].as_str().ok_or(INVALID)?)
        .map_err(|_| INVALID.into())
}
fn replace(base: &mut Value, id: usize, data: &[u8]) {
    base["objects"][id] =
        json!({"id":id,"data":STANDARD.encode(data),"size":data.len(),"crc":crc32fast::hash(data)});
}
fn read_slot(value: &Value, max: usize) -> Res<usize> {
    value
        .as_u64()
        .and_then(|n| usize::try_from(n).ok())
        .filter(|n| *n <= max)
        .ok_or_else(|| INVALID.into())
}
fn preset(body: &[u8], slot: usize) -> Res<&[u8]> {
    let start = 8 + slot % 16 * 192;
    body.get(start..start + 192)
        .filter(|r| r[0] == 0xa5)
        .ok_or_else(|| INVALID.into())
}
fn fm6(body: &[u8], slot: usize) -> &[u8] {
    if body.len() != 3728 || word(body, 8) & (1 << slot) == 0 {
        return &[];
    }
    let at = 16 + slot * 116;
    &body[at..at + 116]
}
pub(super) fn signature(bytes: &[u8], patches: &[u8], slot: usize) -> String {
    format!(
        "{:x}",
        Sha256::new()
            .chain_update(bytes)
            .chain_update(fm6(patches, slot))
            .finalize()
    )
}
fn set_preset(base: &mut Value, to: usize, r: &[u8], patch: &[u8]) -> Res<()> {
    let bank = 6 + to / 16;
    let mut records = object(base, bank)?;
    if records.is_empty() {
        records.resize(3080, 0);
        records[..8].copy_from_slice(b"UPB1\xc0\0\x10\0");
    }
    let at = 8 + to % 16 * 192;
    records[at..at + 192].copy_from_slice(r);
    replace(base, bank, &records);
    let mut ext = object(base, 9)?;
    if ext.is_empty() && patch.is_empty() {
        return Ok(());
    }
    if ext.is_empty() {
        ext.resize(3728, 0);
        ext[..8].copy_from_slice(b"UPF6\x01\0\x20\0");
    }
    let mut used = word(&ext, 8) & !(1 << to);
    let at = 16 + to * 116;
    ext[at..at + 116].fill(0);
    if !patch.is_empty() {
        used |= 1 << to;
        ext[at..at + 116].copy_from_slice(patch);
    }
    ext[8..12].copy_from_slice(&used.to_le_bytes());
    replace(base, 9, &ext);
    Ok(())
}
fn part(source: &Value, op: &Value, base: Option<&mut Value>) -> Res<Value> {
    let kind = op["kind"].as_str().ok_or(INVALID)?;
    let from = read_slot(&op["from"], if kind == "project" { 4 } else { 31 })?;
    let (data, patch) = match kind {
        "project" => {
            let bytes = object(source, if from == 0 { 0 } else { from + 1 })?;
            if bytes.len() != 3840 || project(Ok(&bytes))["bpm"].is_null() {
                return Err(INVALID.into());
            }
            if let Some(base) = base {
                let to = read_slot(&op["to"], 4)?;
                replace(base, if to == 0 { 0 } else { to + 1 }, &bytes);
            }
            (bytes, vec![])
        }
        "preset" | "pattern" => {
            let bank = object(source, 6 + from / 16)?;
            let record = preset(&bank, from)?;
            let ext = object(source, 9)?;
            let patch = fm6(&ext, from);
            if kind == "pattern" {
                if base.is_some() {
                    return Err(INVALID.into());
                }
                return Ok(
                    json!({"format":"fm1-deck-pattern","version":1,"firmware":source["firmware"],"grid":matches!(record[1],3|5),"name":name(&record[4..16]),"notesOrHits":&record[160..176],"flagsOrAccents":&record[176..192]}),
                );
            }
            if let Some(base) = base {
                set_preset(base, read_slot(&op["to"], 31)?, record, patch)?;
            }
            (record.to_vec(), patch.to_vec())
        }
        _ => return Err(INVALID.into()),
    };
    Ok(
        json!({"format":"fm1-deck-part","version":1,"firmware":source["firmware"],"kind":kind,"slot":from,"data":STANDARD.encode(&data),"crc":crc32fast::hash(&data),"fm6":STANDARD.encode(patch)}),
    )
}
fn music(c: &backups::CopyInfo) -> Res<Value> {
    let content = &c.display["content"];
    let slot = if content["autosave"]["bpm"].is_number() {
        0
    } else {
        1 + content["projects"]
            .as_array()
            .and_then(|arr| arr.iter().position(|p| p["bpm"].is_number()))
            .ok_or(INVALID)?
    };
    archive(
        &c.data,
        c.display["firmware"].as_str().ok_or(INVALID)?,
        slot,
    )
}
fn merge(source: &Value, mut base: Value, ops: &[Value]) -> Res<Value> {
    let mut used = std::collections::HashSet::new();
    if ops.is_empty() || ops.len() > 37 {
        return Err(INVALID.into());
    }
    for op in ops {
        let key = (
            op["kind"].as_str().ok_or(INVALID)?,
            read_slot(&op["to"], 31)?,
        );
        if !used.insert(key) {
            return Err(INVALID.into());
        }
        part(source, op, Some(&mut base))?;
    }
    Ok(base)
}
#[tauri::command]
pub async fn save_selection(
    app: tauri::AppHandle,
    source: Value,
    target: Option<Value>,
    items: Vec<Value>,
) -> Res<String> {
    let dir = backups::folder(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::Write;
        let src = music(&pick(&dir, &source)?)?;
        let (prefix, export) = if let Some(row) = target {
            let base = music(&pick(&dir, &row)?)?;
            ("mix", merge(&src, base, &items)?)
        } else if items.len() == 1 {
            ("part", part(&src, &items[0], None)?)
        } else {
            return Err(INVALID.into());
        };
        let bytes = serde_json::to_vec_pretty(&export).map_err(|_| INVALID)?;
        let digest = format!("{:x}", Sha256::digest(&bytes));
        let dest = dir.join(format!("Felucca-{}-{}.json", prefix, &digest[..16]));
        let mut tmp = tempfile::NamedTempFile::new_in(&dir).map_err(|_| IO)?;
        tmp.write_all(&bytes).map_err(|_| IO)?;
        tmp.as_file().sync_all().map_err(|_| IO)?;
        if !dest.exists() {
            tmp.persist_noclobber(&dest).map_err(|_| IO)?;
        }
        if !dest
            .symlink_metadata()
            .is_ok_and(|m| m.is_file() && m.len() == bytes.len() as u64)
            || std::fs::read(&dest).map_err(|_| IO)? != bytes
        {
            return Err(IO.into());
        }
        Ok(dest.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    fn empty() -> Value {
        let mut x = json!({"objects":vec![Value::Null;10]});
        for i in 0..10 {
            replace(&mut x, i, &[])
        }
        x
    }
    #[test]
    fn patch_moves_with_preset_and_stale_patch_is_removed() {
        let mut x = empty();
        let mut rec = [0u8; 192];
        rec[0] = 0xa5;
        rec[1] = 5;
        rec[160] = 12;
        set_preset(&mut x, 0, &rec, &[7; 116]).unwrap();
        set_preset(&mut x, 1, &rec, &[]).unwrap();
        let op = json!({"kind":"preset","from":0,"to":31});
        let y = merge(&x, empty(), std::slice::from_ref(&op)).unwrap();
        assert_eq!(fm6(&object(&y, 9).unwrap(), 31), [7; 116]);
        assert_eq!(preset(&object(&y, 7).unwrap(), 31).unwrap(), rec);
        let z = merge(&x, y, &[json!({"kind":"preset","from":1,"to":31})]).unwrap();
        assert!(fm6(&object(&z, 9).unwrap(), 31).is_empty());
        assert!(merge(&x, empty(), &[op.clone(), op]).is_err());
        assert!(merge(&x, empty(), &[json!({"kind":"preset","from":0,"to":32})]).is_err());
        assert_eq!(
            part(&x, &json!({"kind":"pattern","from":0}), None).unwrap()["notesOrHits"][0],
            12
        );
    }
}
