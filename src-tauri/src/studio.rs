// The virtual instrument never sends to a MIDI output. Open only one input,
// selected explicitly by its current ALSA name. Never forward system / SysEx.
use super::*;
use std::sync::Mutex;
static INPUT: Mutex<Option<(String, midir::MidiInputConnection<()>)>> = Mutex::new(None);
const NONE: &str = "@deck:midiGone";
#[tauri::command]
pub fn studio_engine() -> tauri::ipc::Response {
    tauri::ipc::Response::new(include_bytes!("../emu/fm1_web.wasm").to_vec())
}
fn keyboard(name: &str) -> bool {
    !candidate(name) && !name.to_lowercase().contains("midi through")
}
#[tauri::command]
pub fn midi_inputs() -> Result<Vec<String>, String> {
    let i = MidiInput::new("Deck keyboard").map_err(|_| NONE)?;
    Ok(i.ports()
        .iter()
        .filter_map(|p| i.port_name(p).ok())
        .filter(|n| keyboard(n))
        .collect())
}
fn voice(b: &[u8]) -> bool {
    matches!(b,[0x80..=0xbf|0xe0..=0xef,0..=127,0..=127]|[0xc0..=0xdf,0..=127])
}
#[tauri::command]
pub fn studio_input(
    session: String,
    name: Option<String>,
    events: tauri::ipc::Channel<Vec<u8>>,
) -> Result<(), String> {
    let mut active = INPUT.lock().map_err(|_| NONE)?;
    if name.is_none() {
        if active.as_ref().is_some_and(|(id, _)| id == &session) {
            *active = None
        }
        return Ok(());
    }
    *active = None;
    let name = name.filter(|n| keyboard(n)).ok_or(NONE)?;
    let mut i = MidiInput::new("Deck keyboard").map_err(|_| NONE)?;
    i.ignore(Ignore::Sysex | Ignore::Time | Ignore::ActiveSense);
    let ports: Vec<_> = i
        .ports()
        .into_iter()
        .filter(|p| i.port_name(p).ok().as_ref() == Some(&name))
        .collect();
    if ports.len() != 1 {
        return Err(NONE.into());
    }
    let conn = i
        .connect(
            &ports[0],
            "FM-1 Deck",
            move |_, b, _| {
                if voice(b) {
                    let _ = events.send(b.to_vec());
                }
            },
            (),
        )
        .map_err(|_| NONE)?;
    *active = Some((session, conn));
    Ok(())
}
#[test]
fn keyboard_is_input_only() {
    assert!(voice(&[144, 60, 78]) && voice(&[128, 60, 0]));
    assert!(!voice(&[240, 0, 247]) && !voice(&[144, 60, 255]) && !voice(&[248]));
    assert!(!keyboard("FM-1") && !keyboard("Felucca MIDI") && keyboard("Controller 1"));
}
