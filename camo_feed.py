"""Forward the freshest Camo frame at preview or practice cadence."""
import threading
import time
from practice_history import ROOT
from subprocess import Popen, PIPE
from urllib.error import URLError
from urllib.request import Request, urlopen

url = "http://127.0.0.1:8849/live/" + (ROOT / "camera.key").read_text().strip() + "/frame"
condition = threading.Condition()
latest = None
ended = False


def read_frames(pipe):
    global latest, ended
    buf = bytearray()
    previous = None
    try:
        while chunk := pipe.read1(65536):
            buf.extend(chunk)
            while (end := buf.find(b"\xff\xd9")) >= 0:
                jpeg = bytes(buf[:end+2])
                del buf[:end+2]
                if jpeg == previous:
                    continue
                previous = jpeg
                with condition:
                    latest = (time.monotonic(), jpeg)
                    condition.notify()
    finally:
        with condition:
            ended = True
            condition.notify()


with Popen(["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-f", "avfoundation",
            "-pixel_format", "nv12", "-framerate", "30", "-i", "Camo Camera:none",
            # JPEGs travel without timestamps. Some Camo inputs repeat a presentation
            # timestamp; give each encoder input its own tick without duplicating images.
            "-vf", "scale=720:-2,settb=1/30,setpts=N", "-enc_time_base", "1/30",
            "-fps_mode", "passthrough", "-c:v", "mjpeg",
            "-q:v", "4", "-f", "image2pipe", "-"], stdout=PIPE) as capture:
    threading.Thread(target=read_frames, args=(capture.stdout,), daemon=True).start()
    last_sent = 0
    rate = 4
    while True:
        with condition:
            condition.wait_for(lambda: ended or (latest and latest[0] > last_sent))
            if ended:
                break
            captured, jpeg = latest
        last_sent = captured
        sent = time.monotonic()
        headers = {"Content-Type": "image/jpeg", "X-Frame-Monotonic": str(captured)}
        try:
            with urlopen(Request(url, data=jpeg, headers=headers), timeout=3) as response:
                rate = int(response.headers.get("X-Capture-FPS", "4"))
        except (URLError, TimeoutError):
            rate = 4
        if rate == 4:
            time.sleep(max(0, sent + .25 - time.monotonic()))
