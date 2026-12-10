"""Serve the 3D lesson on loopback and expose ordered Alesis note events."""
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.request import urlopen
from urllib.error import URLError
from urllib.parse import urlsplit
import json
import os
import threading
import time
import subprocess

import practice_history as archive
import history_web
import voicing_reference
archive.setup()
from performance_ai import analyze, REPERTOIRE, SCORE_DIRS
from coach_library import LOCAL, PROFILE, read_profile
from piano_midi import watch_piano

root = Path(__file__).parent
assets = {"/": ("passacaglia.html", "text/html"), "/lesson.js": ("lesson.js", "text/javascript"),
          "/three.module.js": ("three.module.js", "text/javascript")}
for filename, mime in (
    ("scene.js", "text/javascript"), ("lesson.css", "text/css"),
    ("assets/right-hand.glb", "model/gltf-binary"),
    *((f"assets/three/{name}.js", "text/javascript") for name in
      ("GLTFLoader", "BufferGeometryUtils", "RoundedBoxGeometry", "RoomEnvironment")),
):
    assets["/" + filename] = (filename, mime)
assets.update({
    "/alignment.js": ("alignment.js", "text/javascript"),
    "/fingering.js": ("fingering.js", "text/javascript"),
    "/learn": ("learn.html", "text/html"),
    "/learn.js": ("learn.js", "text/javascript"),
    "/curriculum.js": ("curriculum.js", "text/javascript"),
    "/learn.css": ("learn.css", "text/css"),
    "/assets/vexflow.js": ("assets/vexflow.js", "text/javascript"),
})
profile_assets = {
    "/voicing": ("voicing.html", "text/html; charset=utf-8"),
    "/voicing.js": ("voicing.js", "text/javascript"),
    "/voicing-score.js": ("voicing-score.js", "text/javascript"),
    "/voicing.css": ("voicing.css", "text/css"),
    "/plan-summary.js": ("plan-summary.js","text/javascript"),
    "/next": ("next.html","text/html; charset=utf-8"),
    "/next.js": ("next.js","text/javascript"),
    "/next.css": ("next.css","text/css"),
    "/profile": ("profile.html", "text/html; charset=utf-8"),
    "/profile.js": ("profile.js", "text/javascript"),
    "/profile.css": ("profile.css", "text/css"),
    "/profile/forecast.pdf": (PROFILE / "forecast.pdf", "application/pdf"),
}
assets["/progress"]=("history.html","text/html")
assets["/practice-log.js"]=("practice-log.js","text/javascript")
assets["/history.js"]=("history.js","text/javascript")
assets["/perform"] = ("performance.html", "text/html")
for name in ("performance.js", "performance-score.js", "take-recorder.js", "take-analysis.js", "camo-light.js"):
    assets["/"+name] = (name, "text/javascript")
assets["/performance.css"] = ("performance.css", "text/css")
for piece_id in REPERTOIRE:
    assets["/perform/"+piece_id] = ("performance.html","text/html")
for piece_id, directory in SCORE_DIRS.items():
    prefix = "/assets/passacaglia/" if piece_id == "passacaglia" else "/assets/repertoire/" + piece_id + "/"
    for file in directory.iterdir():
        if file.suffix in {".json", ".webp"}:
            assets[prefix + file.name] = (file, "application/json" if file.suffix == ".json" else "image/webp")
events = deque(maxlen=4096)
messages = deque(maxlen=8192)
lock = threading.Lock()
seq = 0
serial = 0


def receive(event, _):
    global seq, serial
    message, delta = event
    t = time.monotonic()
    try:archive.record_midi(message, delta, t)
    except Exception as e:print("MIDI archive:",e,flush=True)
    if len(message) != 3 or message[0] >> 4 not in (8,9):
        return
    velocity = message[2] if message[0] >> 4 == 9 else 0
    with lock:
        serial += 1
        messages.append((serial, message[1], velocity, t))
        if velocity:
            seq += 1
            events.append((seq, message[1], velocity, t))


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def local(self):
        return self.headers.get("Host","").split(":")[0] in ("127.0.0.1","localhost")

    def light(self, percent=None):
        try:
            args = ["osascript", str(root/"camo_light.applescript")]
            if percent is not None:
                args.append(str(percent))
            result = subprocess.run(args, capture_output=True, text=True, timeout=4)
            if result.returncode:
                msg = result.stderr.partition("execution error: ")[2].split(" (-")[0].strip()
                return {"available":False,"message":msg[:220] or "Open Camo Studio and check access to its Video adjustments."}
            return {"available":True,"level":int(result.stdout.strip())}
        except (OSError, ValueError, subprocess.TimeoutExpired):
            return {"available":False,"message":"Camo Studio did not confirm its flash level."}

    def respond(self,body,mime,status=200,headers=()):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k,v in headers:self.send_header(k,v)
        self.end_headers()
        try:self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):pass

    def do_POST(self):
        if not self.local() or self.path not in ("/voicing-reference","/camo-light","/analyze-take","/history-events","/history-camera","/history-pulse"):return self.send_error(404)
        if self.headers.get("Origin")!="http://"+self.headers["Host"] or self.headers.get_content_type()!="application/json":
            return self.send_error(403)
        if self.path=="/voicing-reference":
            try:
                size=int(self.headers.get("Content-Length",0))
                if not 0<size<=4096:raise ValueError()
                result=voicing_reference.save(json.loads(self.rfile.read(size)))
            except (ValueError,TypeError,KeyError,AttributeError):return self.send_error(400)
            return self.respond(json.dumps(result).encode(),"application/json")
        if self.path=="/history-pulse":
            if self.headers.get("Content-Length","0") not in ("0","2"):return self.send_error(400)
            (archive.ROOT/"active-practice").touch(mode=0o600)
            return self.respond(b'{}',"application/json")
        if self.path=="/history-camera":
            try:
                size=int(self.headers.get("Content-Length",0))
                if not 0<size<=80:raise ValueError()
                value=json.loads(self.rfile.read(size))["enabled"]
                if type(value) is not bool:raise ValueError()
            except (ValueError,KeyError,TypeError):return self.send_error(400)
            flag=archive.ROOT/'camera-paused'
            if value:flag.unlink(missing_ok=True)
            else:flag.touch(mode=0o600)
            return self.respond(b'{}',"application/json")
        if self.path=="/history-events":
            try:
                size=int(self.headers.get("Content-Length",0))
                if not 0<size<=160000:raise ValueError()
                archive.ingest(json.loads(self.rfile.read(size)))
            except (ValueError,TypeError,KeyError,IndexError):return self.send_error(400)
            return self.respond(b'{}',"application/json")
        if self.path=="/analyze-take":
            try:
                size=int(self.headers.get("Content-Length",0))
                if not 0<size<=960000:raise ValueError()
                status,result=analyze(json.loads(self.rfile.read(size)))
            except (ValueError,TypeError):return self.send_error(400)
            except subprocess.TimeoutExpired:status,result=503,{"error":"The login Keychain could not be read."}
            return self.respond(json.dumps(result).encode(),"application/json",status)
        try:
            size=int(self.headers.get("Content-Length",0))
            if not 0<size<=128:raise ValueError()
            level=json.loads(self.rfile.read(size))["level"]
            if type(level) is not int or not 0<=level<=100:raise ValueError()
        except (KeyError,ValueError,TypeError):return self.send_error(400)
        self.respond(json.dumps(self.light(level)).encode(),"application/json")

    def do_GET(self):
        path=urlsplit(self.path).path
        if path in ("/voicing-reference", "/coach-health", "/profile/baseline.json", "/assets/repertoire/catalog.json"):
            if not self.local():return self.send_error(404)
            if path == "/coach-health":data = {"app": "piano-coach", "protocol": 1, "features": ["next-practice", "voicing"]}
            elif path == "/voicing-reference":data = voicing_reference.latest()
            elif path == "/profile/baseline.json":data = read_profile()
            else:data = list(REPERTOIRE.values())
            return self.respond(json.dumps(data).encode(), "application/json")
        if path in profile_assets:
            if not self.local():return self.send_error(404)
            filename,mime=profile_assets[path]
            file = root / filename
            if not file.is_file():return self.send_error(404)
            return self.respond(file.read_bytes(),mime)
        if path.startswith("/history-") and path!="/history.js":
            if not self.local():return self.send_error(404)
            return history_web.get(self)
        if path in ("/camo-light","/record-frame","/performance-events") and not self.local():return self.send_error(404)
        if path=="/camo-light":
            return self.respond(json.dumps(self.light()).encode(),"application/json")
        if path=="/performance-events":
            from urllib.parse import parse_qs
            try:after=int(parse_qs(urlsplit(self.path).query).get("after",[serial])[0])
            except ValueError:return self.send_error(400)
            with lock:
                data={"seq":serial,"events":[e for e in messages if e[0]>after],"now":time.monotonic(),"wall":time.time(),"connected":connected.is_set()}
            return self.respond(json.dumps(data).encode(),"application/json")
        if path=="/record-frame":
            try:
                with urlopen("http://127.0.0.1:8849"+self.path,timeout=2) as up:
                    return self.respond(up.read(),"image/jpeg",up.status,[(k,v) for k,v in up.headers.items() if k.startswith("X-")])
            except (URLError,TimeoutError):return self.send_error(503)
        if self.path == "/events":
            with lock:
                body = json.dumps({"seq": seq, "events": list(events)[-128:], "now":time.monotonic(), "wall":time.time(), "connected": connected.is_set()}).encode()
            mime = "application/json"
        elif urlsplit(self.path).path in ("/observation", "/take-frames"):
            if self.headers.get("Host", "").split(":")[0] not in ("127.0.0.1", "localhost"):
                return self.send_error(404)
            try:
                with urlopen("http://127.0.0.1:8849" + self.path, timeout=2) as upstream:
                    body = upstream.read()
            except (URLError, TimeoutError):
                return self.send_error(503)
            mime = "application/json"
        elif self.path in assets:
            filename, mime = assets[self.path]
            file = root / filename
            if file.is_relative_to(LOCAL) and not self.local():return self.send_error(404)
            body = file.read_bytes()
        else:
            return self.send_error(404)
        self.respond(body,mime)


connected = watch_piano(receive)
class CoachServer(ThreadingHTTPServer):
    request_queue_size=64

CoachServer(("127.0.0.1",int(os.environ.get("PIANO_COACH_PORT","8851"))), Handler).serve_forever()
