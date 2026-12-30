# FM-1 Deck

**English** · [Русский](README.ru.md)

**Play a firmware release on your computer before installing it on your M-VAVE FM-1.** With FM-1 Deck, you can compare the same phrase on three virtual instruments, record a take and return to your saved projects on the synth. All you need to try the emulator is a Linux computer.

**Studio 1.1 beta** · [Playing a set](docs/STUDIO.md) · [Test builds in Actions](https://github.com/ghostofspirit/fm1-deck/actions/workflows/studio-beta.yml?query=branch%3Afeature%2Fdeck-1.1-studio)

This development branch adds saved virtual instruments, four loop pads, personal MIDI phrases, blind comparison with level matching, MIDI Learn and .fm1save exchange. Windows x64 and universal macOS builds are unsigned by a publisher and support virtual instruments only. Linux retains hardware support. The stable downloads and videos below describe 1.0.

**Get 1.0.0 for Linux x86_64**　 [Fedora 45 · RPM](https://github.com/ghostofspirit/fm1-deck/releases/download/v1.0.0/fm1-deck-1.0.0-1.fc45.x86_64.rpm) · [Flatpak](https://github.com/ghostofspirit/fm1-deck/releases/download/v1.0.0/fm1-deck-1.0.0-x86_64.flatpak) · [SHA256SUMS](https://github.com/ghostofspirit/fm1-deck/releases/download/v1.0.0/SHA256SUMS)

**Video tour** · English · 1:36 · 1080p

https://github.com/user-attachments/assets/7cb5e91a-382a-4cc5-b8bc-c5fde93b9e90

<details>
<summary><strong>Смотреть на русском</strong> · 1:36 · 1080p</summary>

https://github.com/user-attachments/assets/0deb0d39-0318-472b-ad4a-843b4de696c0

</details>

Download MP4 · [English](https://github.com/ghostofspirit/fm1-deck/releases/download/v1.0.0/FM1-Deck-1.0-EN.mp4) · [Русский](https://github.com/ghostofspirit/fm1-deck/releases/download/v1.0.0/FM1-Deck-1.0-RU.mp4)

At 0:23, hear the same phrase on Felucca, JIANT FM and SLOOP, recorded directly from the emulator. The device profile and backup contents are examples.

> [!WARNING]
> **Flash firmware and restore backups at your own risk.** A failed write can erase projects and presets or prevent your FM-1 from starting. Save your edits and back up your device first. Keep power and USB connected throughout the write.

## Start here

| I want to | In Deck |
| --- | --- |
| Try an instrument | Open **Virtual FM-1**, pick an instrument and use ← → to switch firmware as you play |
| Compare sounds | **Compare → Pick instruments → Play in order** |
| Keep a phrase I just played | Choose **Last 30 s** in the virtual instrument. Find the WAV in `Downloads/FM1-Recordings` |
| Switch firmware | Save your project on the synth. Select **Flash** and leave the backup enabled |
| Restore firmware and projects together | **My FM-1 → Saved states** |

## Device passport

[![FM-1 device passport in Lagoon with sample data](docs/screenshots/en-passport.png)](docs/screenshots/en-passport.png)

**My FM-1** shows the connection, current firmware, Flash ID and activity log. Open the recovery assistant, create a backup or choose a saved state to restore from here.

The screenshot shows sample data and the Lagoon finish. Amber, Iris and Graphite are also available. The virtual FM-1 panel uses the same finish. Deck remembers your choice on this computer.

| Firmware catalog | FM-1 memory and Flash ID | Language and themes |
| --- | --- | --- |
| [![Firmware catalog](docs/screenshots/en-catalog.png)](docs/screenshots/en-catalog.png) | [![FM-1 memory and Flash ID](docs/screenshots/en-chip.png)](docs/screenshots/en-chip.png) | [![Language and themes](docs/screenshots/en-settings.png)](docs/screenshots/en-settings.png) |

## Features

- Search The Firmware Hub and FM1 Editor, save favorites, sort by installs or GitHub stars and try the built-in virtual instrument or open an author demo in a separate Deck window.
- Read the Flash ID, save it in a synth profile and filter releases by hardware compatibility.
- See available updates in the header and firmware card when Deck can identify the installed version. Refresh the catalog manually to check for new releases.
- Install directly from The Firmware Hub or a local file. Choose factory V16, V15, V14 or V09 subject to flash chip compatibility.
- Create and verify a backup automatically before installation, save one manually or restore firmware and data from a previous backup.
- Follow the system locale or select English or Russian. Choose from 17 themes including Nord.

## Listen before installing

Choose **Listen** on a supported card for a short preview. Deck plays notes for synths, a rhythm for drum machines or tries the sequencer for grooveboxes. If there is no sound, Deck tries once more, switching to keys for a silent sequencer. Select **Stop** to cancel.

Open **Compare → Pick instruments**. Choose A, B or C, or use **Play in order**. All instruments get the same key presses. Switch between Notes and Rhythm to change the phrase. Results depend on the starting sound, key layout and firmware settings.

### Music store

Choose **Virtual FM-1** or **Play** on a card. Search for instruments, browse favorites, recent plays or your comparison selection, or open a local `.fwsc`. Switch instruments within the selection with ← →. Deck retains the monitor volume and selected MIDI input between instruments. Use the heart to save a favorite.

Turn on **Control guide** and hover a control or focus it with Tab. Some controls have specific hints for [Felucca 1.8.x](https://github.com/hugelton/Felucca/wiki/Controls), [JIANT FM 10.x](https://juanjiant-bit.github.io/JIANT/), [SLOOP 2.x](https://github.com/isod89/sloop-fm1) and [Skiff 2.x](https://github.com/illuminus5/skiff). Other controls show basic panel labels.

The panel shows download progress and synth startup. When **Ready to play** appears, use the keys. If startup fails, choose **Try again** or select another firmware.

[![Felucca running in the virtual FM-1](docs/screenshots/en-studio.png)](docs/screenshots/en-studio.png)

| Instrument picker | Compare by ear | Emulator startup |
| --- | --- | --- |
| [![Instrument picker](docs/screenshots/en-shop.png)](docs/screenshots/en-shop.png) | [![Compare by ear](docs/screenshots/en-compare.png)](docs/screenshots/en-compare.png) | [![Emulator startup](docs/screenshots/en-starting.png)](docs/screenshots/en-starting.png) |

Play with the mouse, use A S D F and Z/X for octaves, or select a MIDI input. The virtual instrument never sends commands to your synth. Closing it clears virtual memory and disconnects the input. Emulation support varies and the result can sound or behave differently on hardware.

Choose **Record WAV**, then **Save WAV** to finish. Switching instruments or closing the panel also finishes the take. A take lasts up to six hours. Wait for the saved message before quitting the app.

Forgot to record? **Last 30 s** saves the current instrument’s last 30 seconds or the available audio since startup. Switching instruments clears this buffer. Files go to **Downloads → FM1-Recordings** as stereo 16-bit PCM at 44.1 kHz directly from the emulator. The volume slider only affects monitoring. Deck does not record your microphone or other apps.

First use from the catalog requires a connection. Deck checks model, size and SHA-256, caching up to 12 recent preview packages. Save a version to **Offline** to keep it available.

Deck tries to resume interrupted Firmware Hub downloads. If a file changes without a new version number, choose **Refresh catalog and open card**. Review the updated card and select the installation again. Refreshing never starts a write.

## Return to a saved firmware state

| Installation review | Backup check | Offline library |
| --- | --- | --- |
| [![Installation review](docs/screenshots/en-confirm.png)](docs/screenshots/en-confirm.png) | [![Backup check](docs/screenshots/en-audit.png)](docs/screenshots/en-audit.png) | [![Offline library](docs/screenshots/en-offline.png)](docs/screenshots/en-offline.png) |

The screenshots use sample data. Checking backups in the selected folder leaves the synth untouched.

1. Save your changes on the synth. Check the profile and version in **My FM-1**. If no profile exists, create a backup or read Flash ID and save the profile.
2. Keep backups enabled before switching firmware. **My FM-1 → Saved states** shows the newest snapshot of each recognized version of this instrument in the selected folder. **Backups** keeps the full list.
3. Check the date and contents. A restore replaces firmware, settings and projects together and requires a separate **RESTORE** confirmation. Deck saves the current state and checks unit ID, chip and factory data. It preserves the bootloader and skips writing if the rest already matches.
4. After restart check the version and open a saved project. **Recovery** checks MIDI and USB, filters backups for your FM-1 and previews the restore. A USB loader alone cannot establish the model, so writing is blocked in that mode. Keep power connected after a write error.

When Deck recognizes a version in the catalog or offline library and finds a backup for this synth, it offers **Restore saved state** or **Install firmware only**. Restoration backs up current memory automatically. Save pending edits on the synth first.

Local history starts with 0.8.0 and keeps up to 200 events. Review rollback requires a backup for the same unit with a matching file name and SHA-256 in the selected folder. Existing snapshots do not imply past installs. Identical images are grouped without deleting any files.

### Felucca projects

Open **Backups → Compare & copy** to see changes. With a single readable backup choose **Projects & presets**. Both files need Felucca 1.8.5 or 1.8.6, readable banks and an autosave or populated project slot to build a new archive.

[![Comparing two backups with sample projects](docs/screenshots/en-vault.png)](docs/screenshots/en-vault.png)

1. Select the source on the left and the base on the right. Pick projects and presets, then choose destination slots. Deck lists replacements and rejects duplicate destinations.
2. **Create archive** saves a separate JSON alongside the backups. It retains settings, samples and unselected slots from the right backup. FM6 patches move with presets. If the base lacks an autosave, its first populated project becomes active.
3. Open the JSON with the Felucca editor. Source images and hardware remain unchanged. The separate **Export** menu saves a single project, preset or pattern in Deck format for inspection. These fragments cannot be flashed or used as full backups.

For other firmware, compare names, chips and full image hashes. The examples use fictional data.

For Felucca 1.8.5 and 1.8.6, **My FM-1 → Check projects via MIDI** shows tempo and occupied slots A–D without restarting. After a restore, Deck queries these values again and compares them with the backup. Slot occupancy alone cannot confirm the contents of a project. M-Flasher separately verifies the written sectors.

Open **Backups → Backup contents** for Felucca 1.8.x to inspect autosave, tempo, four project slots and user presets. Unreadable records are marked separately. For supported 1.8.5 and 1.8.6 files, choose an active project and export a JSON music archive next to the backup. It also contains other project slots, settings, preset banks and user samples. Keep it private. An autosave or populated project slot is required.

The Felucca editor's archive reader accepted the exported files. Import through the editor on hardware remains untested. Keep the original .bin and .json pair and any source samples.

### Library and discovery

- **Collections** includes your last 30 instruments and personal notes. Search the catalog by note text. History and notes stay on this computer.
- After refreshing Firmware Hub, open **What changed** for new and removed instruments, version changes and files replaced under the same version. Favorites appear first within each group.
- After a successful installation, Deck automatically keeps the package in **Offline**, including installations from local files. If saving the package fails, there is no need to flash again.
- Choose **Save for offline use** on a card or ↓ for factory versions. **Offline** stores installers without personal projects. Each preparation checks size, model and SHA-256 again. Releases outside the current catalog require additional checks. Confirm removal twice to delete a local installer.
- Compare up to three cards for polyphony, tracks, sequencer and effects. Deck extracts explicit details from the descriptions and checks [Felucca 1.8.6 source](https://github.com/hugelton/Felucca/tree/v1.8.6/firmware/src) for that version. A dash means information is missing. Create collections, sort by date or follow available links.
- **Release notes** reads the selected GitHub release on demand and caches the result. **Settings → Check for Deck updates** checks GitHub when requested. Enable **Update Deck automatically** to check GitHub daily while the app runs. Deck verifies release asset size and SHA-256. User installations with the ~/.local/opt/fm1-deck/current symlink and rpm2cpio and cpio update on next launch. For RPM and Flatpak, open the prepared package and confirm in your system installer. Catalog refresh and synth firmware updates stay manual.
- Optional translation uses local Ollama on 127.0.0.1:11434 with an installed Qwen 2.5/3, Gemma 3, Llama 3.2 or Mistral model. Deck does not install models. Results are cached by text and language. Refer to the original for technical details.
- Outside dialogs and input fields, use / for search, L for list or cards, F for favorites, B for backups and F11 for full screen.

## Installation

Choose one package. The packages are unsigned. Download SHA256SUMS alongside your package and run `sha256sum --ignore-missing -c SHA256SUMS` to check the download.

### Fedora 45 · RPM

```sh
sudo dnf install ./fm1-deck-1.0.0-1.fc45.x86_64.rpm
fm1-deck
```

### Flatpak · GNOME Platform 51

```sh
flatpak install --user ./fm1-deck-1.0.0-x86_64.flatpak
flatpak run studio.serotoninja.fm1deck
```

The runtime may require Flathub. Flatpak uses a separate profile for preferences, favorites and the catalog cache. Deck uses network access for catalogs and demos, the audio socket for sound and ALSA MIDI, GPU acceleration and Wayland or X11. For a blank window, try the launcher’s compatibility mode or append `--compat` to the launch command.

## Explore the catalogs

Search by author or firmware, filter by category, save favorites and sort by installs, GitHub stars or date. The Firmware Hub opens from a cached or bundled snapshot. FM1 Editor loads on first use. Refresh updates the selected catalog. Cover art is cached as you browse. Online demos open in a separate Deck window.

When repository and name match unambiguously, FM1 Editor entries can use Hub install counts and demos. File verification also requires matching versions. A dash means no data.

**Settings** follows the system message locale on each launch. Russian locales default to Russian, other locales to English. Override the language or preview any of 17 themes, including Nord. Match the accent to the installed firmware optionally. Transitions respect reduced motion. Changes are saved immediately. Done, × and Escape keep them. Cancel restores the choices you opened the dialog with. Catalog descriptions retain their original language.

### Remember your FM-1

Flash ID identifies the memory model. Many units share it. A missing reading alone is no cause for alarm if your projects survive a power cycle.

1. Save your project and connect one FM-1. In the RPM or Flatpak open **Flash ID → Read via bootloader → Restart and read**. Leave power and USB connected. Tested with Felucca 1.8.5 and the stock M-VAVE loader.
2. Deck requests download mode via MIDI. The bundled [M-Flasher 0.13.0](https://github.com/jvitkauskas/m-flasher/releases/tag/v0.13.0) reads memory locally and restarts the instrument. This leaves firmware and bootloader intact. Unsaved edits are lost. The RPM requires the sg driver and udev access. Reconnect USB after RPM installation.
3. Name the synth, optionally reserve a USB port and click **Save profile**. If the serial number is unavailable, select the profile manually when switching ports.
4. With an INFO-capable m-bootloader already installed, hold PLAY at power-on, choose MIDI MODE and click **Query via MIDI**. The stock loader has no such menu.

Check the profile name when swapping instruments on the same port. Profiles stay local and guide catalog filtering. V09 still requires a direct reading or manual ID verification.

**Flash ID → Guided check** walks through power-on with PLAY. Deck checks the MIDI response on reconnection. If Felucca or SLOOP loads normally, click **Wait for OCT** and hold OCT− and OCT+ together for five seconds until the countdown ends. Deck waits for the USB loader for one minute. Automatic reading needs no key presses.

### Updates and automatic backups

Deck compares the exact running version against the local catalog. Felucca exposes its version through MIDI ED_INFO. Factory releases use their release number. Other firmware needs a unique match and an exact name and version after a loader read. Unknown versions never inherit the catalog version. Refresh the catalog to check for releases.

**Back up before flashing** is checked by default. Save edits on the synth first. Before writing, Deck restarts the synth, verifies the backup and checks the returning device and running firmware. A failed check stops the installation. Opting out applies to that installation only.

### Backups and restore

**Backups → Check all backups** checks file pairs, image sizes, metadata and SHA-256 in the selected folder. The report distinguishes file integrity from a device match. A match with a saved profile is provisional. The check does not restart or write to the instrument.

Use **Backups → Create backup** before flashing. Save edits on the synth first. This operation restarts it. The default destination is FM1-Backups in Downloads. You can choose a different folder. Keep the 1 MiB .bin and matching .json together and private. They contain projects, settings and a unit identifier.

**Review and restore** previews the selected copy. After typing RESTORE and clicking the write button, Deck backs up current memory, checks chip and unit ID and restores firmware and data while preserving the installed bootloader. SHA-256 checks file integrity. Use only your own trusted backups.

**Hardware check with Felucca 1.8.6.** Deck 0.8.0 restored one modified sector for project A on an FM-1 with the stock bootloader and Flash ID 0x856014. After power cycling, A was empty again and the running version and tempo matched the backup. A separate test of the 1.1 restore path recovered a populated slot A on Felucca 1.8.6. A temporary tempo change altered one sector. After removing power, all 3,840 project bytes read over MIDI matched the original backup. Cross-version restores still need a hardware test.

In the 1.1 beta, **What will change on the synth?** can compare saved slots A–D and user presets U01–U32 for a matching Felucca version. Selecting **Stop and compare** stops playback and reads the editor's current memory. The automatic check only reads version, tempo and occupied slots. Neither comparison includes settings, samples or the autosave image.

[Felucca retains its project slots in RAM across a soft restart](https://github.com/hugelton/Felucca/blob/v1.8.6/firmware/src/project.c#L3-L6). A project can remain visible after a verified write. Only after Deck confirms the write and the FM-1 is running again, power it off, unplug USB for 10 seconds, reconnect to the same port and power on. Leave the report open for an automatic check in Deck 0.8.1 or later. You can also use **Backups → Backup contents → Compare via MIDI** at any time without restarting or writing. If a write error appears, keep power and USB connected.

### Flatpak USB

Requires Flatpak 1.15.11 or newer. The bundle requests --device=usb and the xdg-download/FM1-Backups and xdg-download/FM1-Recordings folders. The USB permission covers USB devices accessible to the user. Deck selects loader 4c4a:8057 on the original synth port. If no M-Flasher rule is installed, add the [udev rule](packaging/70-fm1-deck.rules) on the host and reconnect USB.

```bash
sudo install -m644 packaging/70-fm1-deck.rules /etc/udev/rules.d/
sudo udevadm control --reload
```

## Flashing · experimental

**Tested on an FM-1.** Deck automatically created a backup and successfully updated Felucca from 1.8.5 to 1.8.6.

Flashing can cause data loss. Back up your work before proceeding. Connect a single FM-1 in normal mode and close other MIDI apps. Deck cannot resume an interrupted write or recover a device stuck in bootloader mode.

- **Flash** or **Update** on a catalog tile opens the saved state choice when available, or begins download and verification.
- Open a detail card for **Flash from web** or **From file**. Local files must match the selected release.
- **Flash from file** above the grid identifies a local file by SHA-256. If several releases match, choose the correct card. An uncatalogued standard FM-1 .fwsc with a non-factory ID (100 and up) requires header, file list and payload CRC checks, a 20-marker layout, a flash image and a separate trust confirmation. The displayed SHA-256 is for independent comparison. CRC cannot establish authenticity or hardware compatibility.
- **Compatible only** uses Firmware Hub chip metadata. Deck requests read-only M-BOOT INFO after MIDI identification. Without a reading or saved profile, the filter shows releases listed for both revisions. Deck does not restart the device to read Flash ID. See [M-Flasher](https://github.com/jvitkauskas/m-flasher) and [credits](THIRD_PARTY.md).
- **Factory firmware** offers V16 from [M-VAVE](https://www.m-vave.com/product?id=fm-1), V15 from The Firmware Hub pinned to the [vendor archive](https://github.com/m-vave/fm1_open/blob/main/sdk/firmware/FM-1_015.fwsc), and V14 read from the M-VAVE updater archive in memory without running the Windows program. Each version has a pinned digest, size and model identifier. Factory firmware can replace the bootloader. Confirm hardware compatibility before using V14. Skip V14 if unsure about your chip revision. See the [manufacturer's compatibility notice](https://forum.m-vave.com/topic/89).
- **V09** matches the [archived M-VAVE file](https://web.archive.org/web/20260718061235id_/https://yms-file-store.oss-cn-hongkong.aliyuncs.com/software/firmware/FM-1.fwsc). Check Flash Chip in M-Flasher Device Info. If the device does not report its ID, enter the verified original chip ID manually. Compatibility is unconfirmed even on early devices.

### Confirming installation

Check the firmware name and version. For a verified, compatible release, leave **Back up before flashing** checked and click **Flash** or **Update**. No typing is needed. You have five minutes to confirm.

Deck asks for a confirmation word only when:

- The local file’s checksum does not match a known release.
- The release requires a specific flash chip and Deck cannot confirm compatibility.
- You turned off the backup for this installation.

Deck blocks installation if it detects an incompatible chip.

Keep power and USB connected, leave Deck open and prevent sleep. The progress bar shows stages. During transfer, Deck counts blocks and waits for the expected identifier on restart. Multiple projects can share an identifier. A matching reply does not verify the device's memory.

Community installation supports stable FM-1 `.fwsc` releases marked `chip=new` without a special loader. Beta releases and `.area` files are unsupported. Community files and checksums come from the same source. Integrity checks do not guarantee safe firmware.

## Build on Fedora 45

```sh
sudo dnf install gcc cargo rust pkgconf-pkg-config gtk3-devel webkit2gtk4.1-devel alsa-lib-devel rpm-build flatpak desktop-file-utils appstream
flatpak install flathub org.gnome.Platform//51
cargo test --manifest-path src-tauri/Cargo.toml --locked
./packaging/build.sh
```

The script compiles on the host and places the RPM, Flatpak bundle and SHA256SUMS in `dist/`.

## Credits and licensing

- Firmware list: [The Firmware Hub – thefirmwarehub.com](https://thefirmwarehub.com/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Unmodified snapshot with custom filtering and presentation in Deck.
- [FM1 Editor](https://fm1-editor.com/firmware/) is loaded on demand. The embedded [FM-1 emulator](https://github.com/joakimeriksson/fm1-emu) runs locally. See [build instructions](src-tauri/emu/README.md).
- Protocol and package handling adapted from fm1ota.js and fm1pkg.js, The Firmware Hub and Felucca, © 2026 Leo Kuroshita (@kurogedelic), Hügelton Instruments, GPL-3.0-only.
- Application code is [GPL-3.0-only](COPYING). Descriptions, images and firmware belong to their authors. Firmware images are not bundled. Independent project, unaffiliated with the manufacturer.
