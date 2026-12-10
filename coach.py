"""Local piano hand viewer with a phone camera and USB MIDI."""
import signal
import atexit
import base64
import io
import json
import secrets
import threading
import time
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import cv2
import mediapipe as mp
import numpy as np
from PIL import Image
from piano_midi import watch_piano
import practice_history as archive
from practice_camera import CameraArchive,recover_unfinished

archive.setup()
recover_unfinished()
camera_archive=CameraArchive()
atexit.register(camera_archive.close)

publisher_file = archive.ROOT / "phone.html"
if not publisher_file.is_file():
    publisher_file = Path(__file__).with_name("phone.html")
publisher = publisher_file.read_text()
keyfile = archive.ROOT / "camera.key"
if not keyfile.exists():
    keyfile.touch(mode=0o600)
    keyfile.write_text(secrets.token_hex(16))
key = keyfile.read_text().strip()
phone = "/phone/" + key
upload = "/live/" + key + "/frame"
hands = mp.solutions.hands.Hands(max_num_hands=2, min_detection_confidence=0.55)
guard = threading.Lock()
vision = threading.Lock()
frame = b""
last_frame = 0
hand_count = 0
fingertips = []
poses = []
last_note_at = None
note_age_at_frame = None
measurements = deque(maxlen=100)
fast_until = 0
last_note = ""
held = set()


def note_name(note):
    return ("C C# D D# E F F# G G# A A# B".split()[note % 12] + str(note // 12 - 1))


def on_midi(event, _):
    global last_note, last_note_at
    data, delta = event
    stamp=time.monotonic()
    if len(data) < 3 or data[0] >> 4 not in (8, 9):
        return
    with guard:
        if data[0] >> 4 == 9 and data[2]:
            held.add(data[1])
            last_note_at = stamp
            last_note = f"{note_name(data[1])} · velocity {data[2]}"
        else:
            held.discard(data[1])


connected = watch_piano(on_midi)


def joint_angle(a, b, c):
    ab, cb = a - b, c - b
    scale = np.linalg.norm(ab) * np.linalg.norm(cb)
    if scale < 1e-9:
        return None
    return round(float(np.degrees(np.arccos(np.clip(ab @ cb / scale, -1, 1)))), 1)


def hand_pose(hand, world, side, width, height):
    xy = np.array([(p.x, p.y) for p in hand.landmark])
    pixel = xy * [width, height]
    visible = bool(np.all((xy > .015) & (xy < .985)))
    palm_length = np.linalg.norm(pixel[0] - pixel[9])
    palm_width = np.linalg.norm(pixel[5] - pixel[17])
    large = max(palm_length, palm_width) >= .065 * min(width, height)
    bends = [None] * 5
    if visible and large and world:
        xyz = np.array([(p.x, p.y, p.z) for p in world.landmark])
        for finger, base in enumerate((5, 9, 13, 17), start=1):
            # A foreshortened or overlapping joint chain is ambiguous in one view.
            if np.min(np.linalg.norm(np.diff(pixel[base:base+4], axis=0), axis=1)) >= 2.5:
                bends[finger] = [joint_angle(*xyz[base:base+3]), joint_angle(*xyz[base+1:base+4])]
    return dict(center=xy[[0, 5, 9, 13, 17]].mean(axis=0).tolist(), visible=visible,
                large=bool(large), bends=bends,
                tag=side.label if side and side.score >= .75 else None)

viewer = """<!doctype html><meta charset=utf-8><title>Piano practice</title>
<style>body{background:#15181b;color:#f6f4ee;font:20px system-ui;max-width:960px;margin:5vh auto;padding:1em}img{max-width:100%;max-height:65vh}p{line-height:1.6}</style>
<h1>Piano practice</h1><img id="pic" hidden><p id="status"></p><p id="notes"></p>
<script>let previous=0;async function poll(){try{let s=await(await fetch('/status')).json();
statusEl.textContent=s.age===null?'Waiting for the phone camera':s.age>3?'Camera paused':s.hands+' hands visible';
notes.textContent=s.midi?'Held: '+(s.held.join(' ')||'—')+' · Last note: '+(s.last||'—'):'Alesis MIDI disconnected';
if(s.stamp!==previous){previous=s.stamp;pic.src='/frame?t='+previous;pic.hidden=false}}finally{setTimeout(poll,200)}}
let statusEl=document.querySelector('#status');poll()</script>"""


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def send(self, data, mime, *, capture_fps=None):
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        if capture_fps is not None:
            self.send_header("X-Capture-FPS", str(capture_fps))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        global fast_until
        request = urlsplit(self.path)
        path = request.path
        if path == phone:
            self.send(publisher.encode(), "text/html; charset=utf-8")
        elif self.headers.get("Host", "").split(":")[0] not in ("localhost", "127.0.0.1"):
            self.send_error(404)
        elif path == "/":
            self.send(viewer.encode(), "text/html; charset=utf-8")
        elif path == "/status":
            with guard:
                state = dict(stamp=last_frame, age=time.monotonic()-last_frame if last_frame else None,
                             hands=hand_count, midi=connected.is_set(), held=[note_name(n) for n in sorted(held)], last=last_note)
            self.send(json.dumps(state).encode(), "application/json")
        elif path == "/observation":
            with guard:
                data, tips, tracked, note_age, stamp = frame, fingertips, poses, note_age_at_frame, last_frame
            observation = {"image": base64.b64encode(data).decode("ascii"), "hands": tips,
                           "poses": tracked, "noteAge": note_age,
                           "stamp": stamp, "age": time.monotonic()-stamp if stamp else None}
            self.send(json.dumps(observation).encode(), "application/json")
        elif path == "/take-frames":
            try:
                after = float(parse_qs(request.query).get("after", ["0"])[0])
            except ValueError:
                return self.send_error(400)
            now = time.monotonic()
            with guard:
                fast_until = now + 2
                batch = [f for f in measurements if f["stamp"] > max(after, now - 3)]
            self.send(json.dumps({"now": now, "frames": batch}).encode(), "application/json")
        elif path == "/frame":
            with guard:
                data = frame
            self.send(data, "image/jpeg")
        elif path == "/record-frame":
            try:after=float(parse_qs(request.query).get("after",["0"])[0])
            except ValueError:return self.send_error(400)
            now=time.monotonic()
            with guard:
                fast_until=now+2
                data,stamp,tracked=frame,last_frame,poses
            fresh=stamp>after and now-stamp<1
            self.send_response(200 if fresh else 204)
            self.send_header("Content-Type","image/jpeg")
            self.send_header("Cache-Control","no-store")
            self.send_header("Content-Length",str(len(data) if fresh else 0))
            self.send_header("X-Frame-Time",str(stamp))
            self.send_header("X-Frame-Age",str(now-stamp))
            # A whole-hand shape observation requires visible, resolved joints.
            clear=[p for p in tracked if p["visible"] and p["large"] and sum(bool(b) for b in p["bends"])>=3]
            straight=any(sum(bool(b and all(a is not None for a in b) and b[0]>=170 and b[1]>=164) for b in p["bends"])>=3 for p in clear)
            self.send_header("X-Clear-Hands",str(len(clear)))
            self.send_header("X-Straight",str(int(straight)))
            self.end_headers()
            if fresh:self.wfile.write(data)
        else:
            self.send_error(404)

    def do_POST(self):
        global frame, hand_count, last_frame, fingertips, poses, note_age_at_frame
        if urlsplit(self.path).path != upload:
            return self.send_error(404)
        size = int(self.headers.get("Content-Length", "0"))
        if not 0 < size <= 3000000:
            return self.send_error(413)
        try:
            img = Image.open(io.BytesIO(self.rfile.read(size)))
            if img.format != "JPEG" or max(img.size) > 4096:
                return self.send_error(400)
            rgb = np.array(img.convert("RGB"))
        except (ValueError, OSError):
            return self.send_error(400)
        with vision:
            arrived = time.monotonic()
            try:
                captured = float(self.headers.get("X-Frame-Monotonic", arrived))
            except ValueError:
                return self.send_error(400)
            observed_at = captured if arrived - 1 <= captured <= arrived else arrived
            with guard:
                note_age = None if last_note_at is None else observed_at - last_note_at
            result = hands.process(rgb)
            found = result.multi_hand_landmarks or []
            worlds = result.multi_hand_world_landmarks or []
            sides = result.multi_handedness or []
            tracked = [hand_pose(hand, worlds[i] if i < len(worlds) else None,
                                 sides[i].classification[0] if i < len(sides) else None,
                                 rgb.shape[1], rgb.shape[0]) for i, hand in enumerate(found)]
            display = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
            for hand in found:
                mp.solutions.drawing_utils.draw_landmarks(display, hand, mp.solutions.hands.HAND_CONNECTIONS)
            saved_poses=[]
            for i,hand in enumerate(found):
                side=sides[i].classification[0] if i<len(sides) else None
                def coordinates(points):
                    return [[round(v.x,6),round(v.y,6),round(v.z,6)] for v in points.landmark]
                saved_poses.append(dict(**tracked[i],landmarks=coordinates(hand),
                                        world=coordinates(worlds[i]) if i<len(worlds) else None,
                                        sideLabel=side.label if side else None,sideConfidence=side.score if side else None))
            try:
                recording=camera_archive.observe(observed_at,rgb,saved_poses,
                        note_age is not None and -.3<note_age<.6,time.monotonic()<fast_until)
            except Exception as e:
                recording=False
                print('Camera archive:',e,flush=True)
                try:archive.health('camera archive',str(e)[:200])
                except Exception:pass
            data = cv2.imencode(".jpg", display)[1].tobytes()
            tips = [[[hand.landmark[i].x, hand.landmark[i].y] for i in (4, 8, 12, 16, 20)]
                    for hand in found]
            with guard:
                fingertips, poses, note_age_at_frame = tips, tracked, note_age
                frame, hand_count, last_frame = data, len(found), observed_at
                measurements.append(dict(stamp=observed_at, hands=tips, poses=tracked, size=[rgb.shape[1], rgb.shape[0]]))
                rate = 30 if recording or time.monotonic() < fast_until else 4
        self.send(b"ok", "text/plain", capture_fps=rate)


camera_server=ThreadingHTTPServer(("127.0.0.1",8849),Handler)
def stop_server(*_):
    threading.Thread(target=camera_server.shutdown,daemon=True).start()
signal.signal(signal.SIGTERM,stop_server)
try:camera_server.serve_forever()
finally:
    camera_server.server_close()
    with vision:camera_archive.close()
