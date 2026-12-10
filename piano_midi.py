"""Keep the lesson's MIDI input available across USB disconnects."""
import os
import threading
import time

import rtmidi


def watch_piano(callback):
    connected = threading.Event()
    preferred = os.environ.get("PIANO_MIDI_DEVICE","Alesis Recital Pro").casefold()

    def watch():
        midi = rtmidi.MidiIn()
        while True:
            try:
                index = next((i for i, name in enumerate(midi.get_ports())
                              if preferred in name.casefold()), None)
                if index is None and connected.is_set():
                    connected.clear()
                    midi.close_port()
                elif index is not None and not connected.is_set():
                    midi.open_port(index)
                    midi.set_callback(callback)
                    connected.set()
            except (rtmidi.RtMidiError, RuntimeError):
                connected.clear()
                midi.close_port()
            time.sleep(1)

    threading.Thread(target=watch, daemon=True).start()
    return connected
