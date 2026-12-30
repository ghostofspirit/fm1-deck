# Preserve the vendor SHA-256 verified by the Flash ID reader.
%global __brp_strip_comment_note %{nil}
%global __brp_strip %{nil}
%global debug_package %{nil}
Name: fm1-deck
Version: 1.1.0
Release: 0.1.beta1%{?dist}
Summary: Firmware catalog and MIDI identification for the M-VAVE FM-1
License: GPL-3.0-only AND CC-BY-4.0 AND MIT
URL: https://github.com/ghostofspirit/fm1-deck
Source0: payload.tar.gz
ExclusiveArch: x86_64
Requires: /usr/bin/curl

%description
Browse two firmware catalogs, try online demos and verify local files.
The application can query the synth identity over MIDI. Portal firmware installation is experimental and requires confirmation.

%prep
%setup -q -n payload

%install
mkdir -p %{buildroot}%{_prefix}
cp -a bin share lib libexec %{buildroot}%{_prefix}/

%files
%{_bindir}/fm1-deck
%{_libexecdir}/fm1-deck
/usr/lib/udev/rules.d/70-fm1-deck.rules
%{_datadir}/applications/studio.serotoninja.fm1deck.desktop
%{_datadir}/icons/hicolor/256x256/apps/studio.serotoninja.fm1deck.png
%{_datadir}/metainfo/studio.serotoninja.fm1deck.metainfo.xml
%license %{_datadir}/licenses/fm1-deck
%doc %{_datadir}/doc/fm1-deck

%changelog
* Tue Dec 29 2026 ghostofspirit <91846874+ghostofspirit@users.noreply.github.com> - 1.0.0-1
- Music store, recording, comparison, personal collections and backup verification.

* Tue Dec 29 2026 ghostofspirit <91846874+ghostofspirit@users.noreply.github.com> - 0.9.2-1
- Show one-note preview progress on cards, recover stalled Hub downloads and handle replaced releases.

* Tue Dec 29 2026 ghostofspirit <91846874+ghostofspirit@users.noreply.github.com> - 0.9.1-1
- Show live download progress, virtual synth startup, readiness and retries.

* Tue Dec 29 2026 ghostofspirit <91846874+ghostofspirit@users.noreply.github.com> - 0.9.0-1
- Local emulator, snapshot comparison, project transfer, recovery and update assistant.

* Tue Dec 29 2026 ghostofspirit <91846874+ghostofspirit@users.noreply.github.com> - 0.8.2-1
- Add an illustrated device passport with four finishes and direct access to backups and history

* Tue Dec 29 2026 ghostofspirit <91846874+ghostofspirit@users.noreply.github.com> - 0.8.1-1
- Verify Felucca slot state after power cycling and serialize MIDI access across windows

* Tue Dec 29 2026 ghostofspirit <91846874+ghostofspirit@users.noreply.github.com> - 0.8.0-1
- Add snapshot inspection, device history, offline releases and collections

* Wed Dec 23 2026 ghostofspirit <91846874+ghostofspirit@users.noreply.github.com> - 0.7.1-1
- Require typed confirmation only for higher-risk installations

* Wed Dec 23 2026 ghostofspirit <91846874+ghostofspirit@users.noreply.github.com> - 0.7.0-1
- Verify a backup before flashing and show detected firmware updates

* Wed Dec 23 2026 ghostofspirit <91846874+ghostofspirit@users.noreply.github.com> - 0.6.0-1
- Add backups, restore and guided chip identification

* Wed Dec 23 2026 ghostofspirit <91846874+ghostofspirit@users.noreply.github.com> - 0.5.0-1
- Add guided Flash ID reading and instrument profiles

* Wed Dec 23 2026 ghostofspirit <91846874+ghostofspirit@users.noreply.github.com> - 0.4.3-1
- Remember FM-1 profiles and persist theme and language changes

* Wed Dec 23 2026 ghostofspirit <91846874+ghostofspirit@users.noreply.github.com> - 0.4.2-1
- Show flash compatibility and validate uncatalogued FM-1 packages

* Tue Dec 22 2026 ghostofspirit <91846874+ghostofspirit@users.noreply.github.com> - 0.4.1-1
- Add archived V09 with manual flash chip check

* Tue Dec 22 2026 ghostofspirit <91846874+ghostofspirit@users.noreply.github.com> - 0.4.0-1
- Add factory releases, local installation, language settings and themes
