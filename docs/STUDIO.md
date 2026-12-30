# FM-1 Deck Studio 1.1 beta

Windows x64 (WebView2 required) and macOS (Apple Silicon and Intel). Extract the archive before launching. Development builds are not signed by a publisher or notarized. The Mac app is ad-hoc signed. Use your normal OS trust checks. The player has MIDI input only. Device scanning, firmware installation, access to a physical FM-1 and Linux updates are excluded from these builds. To try it locally on Linux use `cargo run --features player --manifest-path src-tauri/Cargo.toml`.

# FM-1 Deck Студия

Распакуйте ZIP и запустите приложение. На Windows x64 нужен WebView2. На Mac поддерживаются процессоры Apple и Intel. У тестовых сборок нет подписи издателя и нотариального заверения Apple. Версии для Windows и macOS работают с виртуальным синтом. Клавиатуру можно подключить через MIDI. Запись прошивки и доступ к памяти физического FM-1 есть только в Linux.

## Playing a set

- Open Music store and play an instrument. Last 30 s exports the recent mix as a WAV. After switching instruments, the previous take is in Memory & DAW for one switch.
- In Looper, click an empty pad, play, then click again. Layer four clips up to 30 seconds each. Shift + 1–4 triggers pads. Loops run freely, without tempo sync. Pads stay on this computer.
- Record up to 12 seconds in My phrase. Add two or three instruments to Compare and switch on Blind test. The letters stay in the same order when you reveal the names. Match levels uses RMS with a peak limit.
- Select your MIDI input, then open MIDI Learn. Pick a control and turn a knob, or pick a pad and play a note. Presets are starting points for specific CC and channel layouts. Assignments are kept per input.
- Use the firmware's own save controls. Wait for Memory saved before switching. Each exact build has separate virtual flash. Export a private .fm1save to open it in a compatible fm1-emu plugin or in Deck. It can contain firmware and personal data. Imported files use a separate memory from the catalog. A physical FM-1 backup is a different file.
- Linux only, Felucca 1.8.5–1.8.6. In the passport, Check projects via MIDI includes a save guide. In a backup, check slots and optionally compare saved projects and user presets. In the restore dialog, expand “What will change on the synth?” to preview affected slots. Only the explicit checksum action stops playback. A soft restart can leave old projects in RAM. Follow the power-off prompt after a verified restore.

## Как играть

- Откройте «Музыкальный магазин» и выберите инструмент. «Последние 30 с» сохраняет недавнее звучание в WAV. После смены инструмента предыдущий фрагмент доступен в «Память и DAW» до следующего переключения.
- В «Лупере» нажмите пустой пэд, сыграйте и нажмите его снова. Четыре пэда хранят до 30 секунд каждый. Клавиши Shift + 1–4 запускают пэды. Петли играют без привязки к темпу. Записи остаются на компьютере.
- Запишите до 12 секунд в «Моя фраза». Добавьте в сравнение два или три инструмента и выберите «Вслепую». Раскройте названия, чтобы узнать, кто был под каждой буквой. Выравнивание громкости учитывает средний уровень сигнала и ограничивает пики.
- Выберите MIDI-вход и откройте MIDI Learn. Для ручки выберите параметр и поверните регулятор. Для пэда выберите его номер и сыграйте ноту. Настройки сохраняются отдельно для каждого входа.
- Сохраните проект средствами самой прошивки и дождитесь сообщения «Память сохранена». У каждой сборки своя виртуальная память. Файл .fm1save можно открыть в Deck или совместимом плагине fm1-emu. Он может содержать прошивку и личные данные. Импорт открывается отдельно от каталога. У копий физического синта свой формат.
- В Linux для Felucca 1.8.5–1.8.6 в паспорте выберите «Проверить проекты по MIDI». Там же есть подсказка по сохранению. В резервной копии после проверки слотов можно сверить проекты и пресеты. Перед восстановлением откройте «Что изменится на синте?», чтобы увидеть список затронутых слотов. Эта дополнительная проверка остановит воспроизведение. После восстановления в оперативной памяти могут остаться старые проекты. Если Deck попросит отключить питание после успешной записи, следуйте подсказке.
