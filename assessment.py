"""Local first-take assessment for the opening of Handel's See the Conquering Hero Comes."""
import json
import statistics
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import uuid
import practice_history as history
import rtmidi

history.setup()
run = None
def log(kind,data):
    if run:history.ingest([dict(run=run,n=0 if kind=='start' else len(events)+(kind=='end'),kind=kind,data=data,at=time.time())])

# Miller MS, JMP.058, bars 1–4; transposed G to C, grace note omitted.
phrase = [67, 64, 65, 67, 60, 62, 64, 65, 67, 65, 64, 62]
beats = [2, 1.5, .5, 2, 2, .5, .5, .5, .5, 1, 1, 4]
lock = threading.Lock()
events = []
active = False


def grade(take):
    played = [pitch for pitch, _ in take]
    row = list(range(len(played) + 1))
    for index, target in enumerate(phrase, 1):
        new = [index]
        for j, pitch in enumerate(played, 1):
            new.append(min(row[j] + 1, new[-1] + 1, row[j-1] + (target != pitch)))
        row = new
    edits = row[-1]
    result = {"played": played, "edits": edits}
    if played == phrase:
        intervals = [(b[1] - a[1]) / beat for a, b, beat in zip(take, take[1:], beats)]
        pulse = statistics.median(intervals)
        if pulse > 0:
            result["bpm"] = round(60 / pulse)
            result["within"] = sum(abs(interval / pulse - 1) <= .25 for interval in intervals)
    return result


def record(event, _):
    data, _ = event
    if len(data) == 3 and data[0] >> 4 == 9 and data[2]:
        with lock:
            if active:
                index=len(events)
                events.append((data[1], time.monotonic()))
                target=phrase[index:index+1]
                log('hit' if data[1] in target else 'wrong',dict(step=index,target=target,pitch=data[1],velocity=data[2],beat=sum(beats[:index])))


class Server(BaseHTTPRequestHandler):
    def reply(self, content, mime):
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):
        if self.path == "/":
            self.reply(Path(__file__).with_suffix(".html").read_bytes(), "text/html; charset=utf-8")
        elif self.path == "/state":
            with lock:
                data = dict(active=active, count=len(events), result=grade(events) if events and not active else None)
            self.reply(json.dumps(data).encode(), "application/json")
        else:
            self.send_error(404)

    def do_POST(self):
        global active,run
        if self.headers.get("Origin") != "http://127.0.0.1:8850":
            return self.send_error(403)
        with lock:
            if self.path == "/start" and not active:
                events.clear()
                run=str(uuid.uuid4())
                log('start',dict(mode='assessment',label='See the Conquering Hero Comes',hand='right',total=len(phrase),targets=phrase))
                active = True
            elif self.path == "/finish":
                if active:log('end',dict(reason='complete' if len(events)>=len(phrase) else 'finished early'))
                active = False
                run=None
            else:
                return self.send_error(409)
        self.reply(b"{}", "application/json")


if __name__ == "__main__":
    midi = rtmidi.MidiIn()
    port = next(i for i, name in enumerate(midi.get_ports()) if "Alesis Recital Pro" in name)
    midi.open_port(port)
    midi.set_callback(record)
    ThreadingHTTPServer(("127.0.0.1", 8850), Server).serve_forever()
