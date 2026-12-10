# Piano Coach

<img src="macos/PianoCoach.png" width="96" height="96" alt="Piano Coach app icon">

A local-first macOS piano tutor. Study a written score with animated hands, practise one bar note by note, or play a short independent check. The app opens to your practice profile and keeps a local journal of MIDI notes, wrong attempts, hesitations and completed exercises.

![Sarabande with the animated hands and suggested finger positions](docs/repertoire.png)

## Install on macOS

Download the Apple Silicon ZIP from [Releases](https://github.com/LEE-CHENYU/piano-coach/releases), unzip it, and move **Piano Coach.app** into Applications. The app requires macOS 14 or later. The release is ad-hoc signed. It has no Apple Developer ID notarization.

The app includes its own Python and USB MIDI service. It starts that service on loopback port 8851 and closes it when you quit. If the coach is already running there, the app reuses it. The Practice menu switches among Profile, Learning Path, Repertoire and Practice History. **Open Current Page in Browser** opens the same lesson in your default browser. Existing recordings in Chrome remain available in their original Chrome profile. Native and browser windows share the local MIDI journal and have separate web storage for videos and preferences.

## First practice

1. Open **Practice → Repertoire** and choose **Sarabande**, **One bar**, **Bar 1**, **Right hand**. Look for A below middle C, D just above it and F above D. Place your thumb, middle finger and little finger there.
2. Play each indicated chord on a USB MIDI piano. You can also use **Hear this step** and **Next step** without a keyboard. **Auto-continue** advances after the last target in the current bar.
3. Open **Practice History** after the take. The profile shows the latest played attempts for Handel's Sarabande and Beethoven's Für Elise. A fresh installation opens with a starter plan. Its forecasts assume 25 minutes of Handel and 20 minutes of Beethoven, six days a week. The bundled library also includes Schubert's Ave Maria, the first movement of Beethoven's Moonlight Sonata and Chopin's Prelude in E minor, Op. 28 No. 4. In the Chopin prelude, unit 1 is the right-hand pickup (B3 to B4), followed by the 25 numbered measures. The practice edition writes out the grace notes and turn.

The default MIDI input is an Alesis Recital Pro. To select another device when starting from Terminal, set PIANO_MIDI_DEVICE to part of its CoreMIDI port name. The variable applies to the process running the local service. Quit an existing coach service before changing its input.

## Play it two ways

Open **Practice → Play It Two Ways** (⌘6), or follow the link from Sarabande. Play the first two chords twice at the same slow tempo. Bring out the top F on one take and the bass D on the other. Listen to the shuffled takes before revealing the per-note MIDI velocities. Save your preferred take on this Mac and recreate it from memory a week later. The reference and MIDI journal are shared by the app and its local browser page.

## Next practice

Open **Practice → Next Practice** (⌘5), or choose **Start next practice** on your profile. The page offers three unprompted MIDI checks. Read a single landmark and a fresh four-note phrase, play the right hand of Sarabande bars 1–2, or play the pickup and first three full bars of Für Elise with both hands at quarter note = 36. Select **Finish & review** even if you stop mid-passage. Camera moments are available when a clear archived frame is close to the relevant attack.

The local scorer aligns the keys you played with the attempted prefix of the score. For the repertoire checks, it groups distinct pitches within 120 ms as a chord. Its continuous opening count ends at the first pitch error, stop, or timing break. For the coordination check a timing break is an inter-onset deviation greater than the larger of 180 ms and 35% of the written interval. These are coaching tolerances for note attacks. The opening count does not assess pedal, note release or fingering. A signal or page interruption disqualifies the take. A next-day comparison requires a valid first played check of that type on each date, marked before drills, with no earlier recorded practice of that piece that day.

The plan suggests a passage to repair, one to extend and one to retest. It draws on complete, gap-free bar attempts and recent scored checks. The learning path and repertoire pages also show the plan after a take is saved. The tests cover octave slips, chord timing, stopping early, signal loss, first-take eligibility and cross-day comparisons.

## Camera and recordings

Optional Camo support supplies hand observations and camera recordings. Install Camo Studio, select the camera in Camo, and make ffmpeg available on PATH. In the source checkout, install the camera dependencies in Python 3.11, then run the two helpers in separate terminals. Start the camera service first. The desktop app can run alongside them.

```sh
uv venv --python 3.11 .venv
uv pip install --python .venv/bin/python -r requirements-camera.txt
.venv/bin/python coach.py
```

In the second terminal, run `.venv/bin/python camo_feed.py`. Use Camera setup to mark keyboard corners and check your framing. The optional flashlight control uses Camo Studio's Flash level slider and macOS Accessibility access. End-of-take review reports how often the hand was visible. Camera landmarks estimate movement and approximate finger shape. The MIDI journal records the keys played.

**Include AI review** sends the note comparison and up to four camera stills to OpenAI when selected. The optional integration reads PIANO_COACH_OPENAI_KEY from the service environment or the macOS login Keychain (service `local.passacaglia.analysis`, account `piano-coach`). The coach works locally without an API key.

## Local storage

The journal, camera clips, optional assessment and additional score editions live in `~/Library/Application Support/Piano Coach/`. Set PIANO_HISTORY_DIR to use an isolated data folder. A local assessment can supply `profile/baseline.json` and `profile/forecast.pdf`. Additional local editions use `editions/catalog.json` and `editions/<id>/score.json` plus the corresponding bar images. The public bundle contains the five study editions listed above. Practice History can export the recorded events for a session.

## Build or run from source

Install the Xcode Command Line Tools and uv, then run the following in the checkout.

```sh
./macos/build.sh
open 'dist/Piano Coach.app'
```

The script builds for the host Mac's architecture, creates a Dock icon from the supplied artwork, embeds a MIDI-capable service, checks the bundle signature and creates a distributable ZIP. To run just the browser version, install requirements.txt and start passacaglia.py with Python 3.11. Open http://127.0.0.1:8851/profile. Run the history tests with `python -m unittest test_practice_history`.

[Score and software credits](notices/Attribution.md) · [Generated icon prompt](macos/icon-prompt.txt)
