# Native app (APK) to-do: do these together when the native app is built

Things the web pages cannot fix and that need a LifeOS-Mobile build. Collected from CLAUDE.md. Nothing here is started.

## Rule for the native phase: rebuild as rarely as possible
- Every APK change needs a rebuild and a reinstall, so the app stays a THIN shell. Pages, server, sync, trackers and the agent prompt are updated by `git pull` (inside the app's Linux or Termux), never by a new APK. Only things that need Android itself go in the APK.
- Freeze the page-to-app bridge (`postMessage` types) now and keep it small and versioned: `stt`, `tts`, `health`, `menu`, `theme`, `capture`, `share`, `openApp`. New page features must reuse these, not add new ones. Pages already probe the app and fall back when it does not answer, so an old APK keeps working with a new page.
- Ask for permissions and manifest entries ONCE, generously (`<queries>` for every app we may open, microphone, camera, notifications, foreground service, share target, Quick Settings tile). Adding one later means a rebuild.
- Put the version check in the app: the page can say "this needs app >= X" instead of failing silently.

## Capture from anywhere (YATA idea, Jess loves it)
- Quick Settings tile that opens a small overlay box (works from the shade, app not opened) and saves to today's Captures (later Rough). Share-to-LifeOS target (text, links, photos) and a home-screen widget. Needs the manifest entries above, so build them in the first native release even if the pages come later.

## In-app Linux (decision pending, after the restructure)
- Embed a proot rootfs (Termux's proot pieces, GPL is fine for personal use) so Renee and the server run inside the app: no Termux, no `RUN_COMMAND`. Does not make the agent faster; fixes startup and reliability. Costs: hundreds of MB, foreground service so Android does not kill it, our own packaging.

## Health Connect / Samsung
- Read runs from Samsung Health (ExerciseSession type running, with distance, time) and post them so the Cardio page gets runs. Unknown whether Samsung shares runs with Health Connect: check on the phone first. Until then runs come from GymMane (sets with km) or the Runs note.
- Sleep and resting heart rate arrive empty on the real phone (Samsung may not share them). Check what Health Connect really holds.
- Today's calories are an estimate (Samsung writes a whole-day entry).

## Speed and feel
- Taps that need a second press, slow dock and page changes (1 s wait for the next page): a native shell with its own navigation and tap handling would avoid page reloads. Measure page load on the phone first.
- Raw `{{hdr.date}}` text on the first frame when the app opens (needs a native splash held until the page has drawn).

## Voice
- Android listening is the only listening in the app (no Whisper). Error 11 (server disconnected) on the first start is retried by the page; a native recognizer that is kept alive between turns would be better.
- Speaking twice on the first conversation after opening the app: cause never found (trace lines in the server log, `grep "voice timing"`).
- Phone voice (Samsung text-to-speech through the app) did not work and was removed. Native TTS code in LifeOS-Mobile 1.7.0/1.7.1 is unused. Cause never found.
- Radio-like voice while the recognizer holds the microphone: not explained.

## Look
- Light mode: the app's loading screen, menu and status bar stay dark. Needs a theme switch in the app.
- App menu leftovers (native menu, old Listening and Speak-with items) can be removed; the Settings sheet is in the page now.

## Done already (for reference)
- `<queries>` entries for GymMane (1.7.4) and Samsung Health (1.7.5); Gmail, Drive, Canvas Student.

## Other
- GymMane has no live link, only its Auto backup file (set it to "After every workout"). A real link would need GymMane or a share intent.
