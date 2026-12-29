// SPDX-License-Identifier: GPL-3.0-only
// One operation at a time across native and Flatpak launches. The app already
// shares the Linux network namespace for catalog access. An abstract Unix
// socket disappears on close or process exit, with no stale lock file.
// It is used only for exclusive binding. No data is sent or received.
use std::io::ErrorKind;
use std::os::linux::net::SocketAddrExt;
use std::os::unix::net::{SocketAddr, UnixDatagram};

fn claim(name: &str) -> Result<UnixDatagram, String> {
    let addr = SocketAddr::from_abstract_name(name).map_err(|e| e.to_string())?;
    UnixDatagram::bind_addr(&addr).map_err(|err| match err.kind() {
        ErrorKind::AddrInUse => "@deck:otherInstance".into(),
        _ => format!("@deck:midiLockFailed {err}"),
    })
}

pub(super) fn acquire() -> Result<UnixDatagram, String> {
    // SAFETY: geteuid takes no arguments and cannot fail on Linux.
    let uid = unsafe { libc::geteuid() };
    claim(&format!("studio.serotoninja.fm1deck.midi.{uid}"))
}

#[test]
fn exclusive_and_automatically_released() {
    let key = format!("studio.serotoninja.fm1deck.test.{}", std::process::id());
    let first = claim(&key).unwrap();
    assert_eq!(claim(&key).unwrap_err(), "@deck:otherInstance");
    drop(first);
    assert!(claim(&key).is_ok());
}
