# Piano Coach

Learn a piano piece one bar at a time on your Mac. Watch the animated hand, hear the target chord, then play it on a USB MIDI keyboard. The coach waits for the right notes. After a take, you can see which change took longest and try it again. You can explore the lessons with just your Mac speakers or headphones.

**[Download Piano Coach for Apple Silicon](https://github.com/LEE-CHENYU/piano-coach/releases/download/v1.1.0/Piano-Coach-macOS-arm64.zip)** · [Run from source](#run-from-source) · [Connect your keyboard](#connect-your-keyboard) · [Add a study edition](#add-a-study-edition)

![Handel’s Sarabande in one-bar practice, with an animated hand, highlighted keys and suggested fingering](docs/repertoire.png)

## Play your first bar

1. On an **Apple Silicon Mac with macOS 14 or later**, unzip the download, move **Piano Coach.app** to Applications and open it. The app includes Python and its MIDI service. The downloadable build is ad-hoc signed and has no Apple notarization. [Release notes](https://github.com/LEE-CHENYU/piano-coach/releases/tag/v1.1.0)
2. Choose **Practice → Repertoire**, select **Sarabande**, and set **Mode** to **One bar · note by note**, **Practice bar** to **Bar 1**, and **Part** to **Right hand**.
3. Click **Hear this step**. The opening chord is **A3–D4–F4**. Find middle C. Put your thumb on the A just below it, your middle finger on the D just above it, and your little finger on F. Press all three together.
4. With MIDI connected, the highlighted step advances when the chord matches. Without a keyboard, use **Next step** to move the hand model and **Hear this step** to play each chord. Select **Repeat bar** to start again.
5. After playing, open **Practice → Practice History** to review the notes and pauses. Next time, choose **Practice → Next Practice** and try the short Sarabande recall check before warming up.

The download includes Handel’s *Sarabande* theme, the opening of *Für Elise*, a four-bar *Ave Maria* study and the first movement of *Moonlight Sonata*. The source on `main` also includes Chopin’s *Prelude in E minor*, Op. 28 No. 4, and **Play It Two Ways**, a blind listening exercise using the first two Handel chords. [Browse the bundled editions](assets/repertoire/catalog.json)

## Connect your keyboard

Plug the keyboard into your Mac over USB MIDI and turn it on. The default input is **Alesis Recital Pro**. For another model, quit the app and stop any separately launched coach service. Start the app from Terminal with a distinctive part of your device’s MIDI port name. For example, if the port is called **Digital Piano**, run this with the app installed in Applications.

```sh
PIANO_MIDI_DEVICE="Digital Piano" "/Applications/Piano Coach.app/Contents/MacOS/PianoCoach"
```

The name match ignores capitalization. If the lesson waits after you play, check that macOS sees your keyboard in **Audio MIDI Setup → Window → Show MIDI Studio**. From a source checkout with the dependencies installed, this prints the exact port names the coach can see.

```sh
.venv/bin/python -c 'import rtmidi; print(rtmidi.MidiIn().get_ports())'
```

## Run from source

On macOS, install Git and [uv](https://docs.astral.sh/uv/getting-started/installation/), then run the following in Terminal. The source app works with Python 3.11. Basic lessons need neither a camera nor an API key.

```sh
git clone https://github.com/LEE-CHENYU/piano-coach.git
cd piano-coach
uv venv --python 3.11 .venv
uv pip install --python .venv/bin/python -r requirements.txt
.venv/bin/python passacaglia.py
```

Leave the terminal running and open the [local practice profile](http://127.0.0.1:8851/profile) or [Sarabande, bar 1](http://127.0.0.1:8851/perform/sarabande#one-bar/1/right). Stop the service with **Ctrl-C**. For a different piano, prefix the last command with `PIANO_MIDI_DEVICE="part of your port name"`.

If the desktop app already owns port 8851, you can try the source version on a different port with its own empty profile. From the checkout, run the command below and open [the separate profile](http://127.0.0.1:8852/profile). The example stores practice in a folder next to the repository.

```sh
PIANO_COACH_PORT=8852 PIANO_HISTORY_DIR="$PWD/../piano-coach-demo-data" .venv/bin/python passacaglia.py
```

Run the test suite with `.venv/bin/python -m unittest discover`. To build the desktop app, install the Xcode Command Line Tools, then run the following from the same checkout. The build produces an app and a ZIP for the Mac architecture you build on.

```sh
./macos/build.sh
open "dist/Piano Coach.app"
```

## What to practise next

| What you want to work on | Where to go |
|---|---|
| Find the notes and learn the fingering | **Repertoire → One bar · note by note**. Choose either hand, then both. Turn on **Auto-continue to next bar** when you’re ready. |
| Find out what stayed with you overnight | **Next Practice**. Play a recall or coordination check before drills. Click **Finish & review** even if you stopped partway through. |
| Hear which voice stands out | **Play It Two Ways** on `main`. Play the Handel opening once with the top F leading and once with the bass D leading. Listen to the shuffled takes, make your choice, then compare strike velocities. |
| Pick something to work on tomorrow | **Practice History** shows played attempts. **Next Practice** suggests a passage to repair, extend or retest from the recorded evidence. |

For a longer-term check you can reuse with any piece, choose a four-bar phrase and a comfortable tempo. Once a week, play it before warming up. Write down how many bars you play continuously, where the first hesitation occurs, and whether you can start again at bar 3. Keep the tempo and starting conditions the same. This gives you something comparable even when your practice time varies.

<details>
<summary>How the app scores a practice check</summary>

The repertoire checks group distinct pitches within 120 ms as a chord. The continuous opening ends at the first pitch error, stop or timing break. In the coordination check, a timing break means the gap between attacks differs from the score by more than the larger of 180 ms and 35% of the written interval. To compare days, mark the check as your first attempt and play it before other recorded practice on that piece. A signal interruption disqualifies the take. [Scoring code](next_practice.py) · [Worked test cases](test_next_practice.py)

</details>

## Add a study edition

Use the four-bar *Ave Maria* study as a worked example. Its catalog entry names the piece, meter, tempo and sections. Its score contains the note events for each hand and names the staff image for each bar. [Catalog](assets/repertoire/catalog.json) · [Example score and bar images](assets/repertoire/ave-maria)

1. In your practice data folder, create `editions/catalog.json` as a JSON array. Copy the example’s single catalog object into it. Give your copy a unique lowercase ID such as `my-study` and a title you’ll recognize.
2. Copy the example score and its bar images into `editions/my-study/`. Keep the image names aligned with the filenames in `score.json`. Restart the local service and select your title in **Repertoire**. Hearing and seeing the example under its new title confirms the folder layout.
3. Replace the example with your own notes and matching staff images. Keep the catalog’s bar count and sections in sync. The repository includes the score-building scripts and asset credits. [Edition builders](repertoire) · [Score and software credits](notices/Attribution.md)

## Camera and data

<p>
  <a href="docs/home-piano-setup.jpg"><img src="docs/home-piano-setup.jpg" width="237" alt="Alesis digital piano on an X-stand, with a phone mounted above the middle keys"></a>
  <a href="docs/phone-mount-on-piano.jpg"><img src="docs/phone-mount-on-piano.jpg" width="420" alt="Close-up of the phone held horizontally on a small tripod above the keyboard"></a>
</p>

The photos show one home setup. The phone sits in landscape orientation above the middle keys. In the camera preview, check that your fingertips and the keys you plan to play stay in the frame.

MIDI supplies the notes and their timing. For an optional overhead view and end-of-take hand observations, install Camo Studio, select the camera in Camo, and make `ffmpeg` available on your PATH. With the source environment above, run these in one terminal from the checkout.

```sh
uv pip install --python .venv/bin/python -r requirements-camera.txt
.venv/bin/python coach.py
```

In a second terminal in the same folder, run `.venv/bin/python camo_feed.py`. Open the **Learning Path** and expand its camera setup to mark the keyboard corners and check the framing. The optional flashlight control uses Camo Studio’s Flash level slider and macOS Accessibility access.

Practice history, MIDI events and archived camera clips live in `~/Library/Application Support/Piano Coach/` by default. **Practice History** can export session events. The desktop app and local browser share the MIDI journal. Each browser profile keeps its own video recordings and preferences. If you use a custom `PIANO_HISTORY_DIR`, set it for the main service and both camera helpers.

**Include AI review** is optional. When selected, it sends the note comparison and up to four camera stills to OpenAI. It reads `PIANO_COACH_OPENAI_KEY` from the service environment or the macOS login Keychain (service `local.passacaglia.analysis`, account `piano-coach`).
