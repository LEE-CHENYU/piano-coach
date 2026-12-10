"""Archive received Camo images at their actual timestamps and preserve pose estimates."""
from collections import deque
from fractions import Fraction
from pathlib import Path
import json
import shutil
import time
import uuid
import zlib

import av
from practice_history import CLIPS, ROOT, db, health, wall

def recover_unfinished():
    # Recover completed fragments after an abrupt power loss. Preserve every measurement.
    for row in db().execute("SELECT id,start FROM clips WHERE closed=0").fetchall():
        cid,start=row;pts=[]
        try:
            with av.open(str(CLIPS/(cid+'.mp4'))) as container:
                for frame in container.decode(video=0):
                    if frame.pts is not None:pts.append(round(float(frame.time_base)*frame.pts*90000))
        except (OSError,ValueError):pass
        with db() as c:
            available=set(pts)
            missing=[(r['at'],) for r in c.execute("SELECT at,pts FROM frames WHERE clip=?",(cid,)) if r['pts'] not in available]
            c.executemany("UPDATE frames SET clip=NULL,pts=NULL WHERE at=?",missing)
            c.execute("UPDATE clips SET stop=?,frames=?,closed=? WHERE id=?",(start+(max(pts)/90000 if pts else 0),len(pts),1 if pts else -1,cid))

class CameraArchive:
    def __init__(self):
        self.buffer=deque()
        self.container=None
        self.clip=None
        self.last=-1
        self.error_until=0
        self.check_space=0
        self.room=True
        self.active_until=0

    def close(self):
        if not self.container:return
        container=self.container
        self.container=None
        try:
            for packet in self.stream.encode():container.mux(packet)
            container.close()
            with db() as c:c.execute("UPDATE clips SET closed=1,stop=?,frames=? WHERE id=?",(self.end,self.count,self.clip))
        except Exception:
            try:container.close()
            except Exception:pass
            raise

    def encode(self,rgb,stamp,at):
        h,w=rgb.shape[:2]
        if self.container and (stamp-self.first>=5 or self.shape!=(w,h)):self.close()
        if not self.container:
            self.clip=uuid.uuid4().hex
            self.container=av.open(str(CLIPS/(self.clip+'.mp4')),'w',format='mp4',
                                   options={'movflags':'frag_keyframe+empty_moov+default_base_moof'})
            self.first=stamp;self.end=at;self.count=0;self.shape=(w,h)
            self.stream=self.container.add_stream('libx264',rate=30)
            self.stream.width=w;self.stream.height=h;self.stream.pix_fmt='yuv420p'
            self.stream.time_base=Fraction(1,90000);self.stream.codec_context.time_base=Fraction(1,90000)
            self.stream.options={'preset':'veryfast','crf':'25','tune':'zerolatency','g':'30','bf':'0'}
            with db() as c:c.execute("INSERT INTO clips(id,start) VALUES(?,?)",(self.clip,at))
        frame=av.VideoFrame.from_ndarray(rgb,format='rgb24')
        pts=round((stamp-self.first)*90000)
        frame.pts=pts;frame.time_base=Fraction(1,90000)
        for packet in self.stream.encode(frame):self.container.mux(packet)
        self.count+=1;self.end=at
        return self.clip,pts

    def write(self,stamp,rgb,poses):
        if stamp<=self.last:return
        at=wall(stamp);clip=pts=None
        if time.monotonic()>=self.check_space:
            self.room=shutil.disk_usage(CLIPS).free>2*1024**3
            self.check_space=time.monotonic()+5
            health('video storage','' if self.room else 'Video paused below 2 GiB free. MIDI and gesture measurements continue.')
        if self.room and time.monotonic()>=self.error_until:
            try:
                clip,pts=self.encode(rgb,stamp,at)
                if self.error_until:health('video encoder','');self.error_until=0
            except Exception as e:
                try:self.close()
                except Exception:pass
                self.error_until=time.monotonic()+5;health('video encoder',str(e)[:200])
        elif self.container:self.close()
        clear=[p for p in poses if p['visible'] and p['large'] and sum(bool(b) and None not in b for b in p['bends'])>=3]
        straight=any(sum(bool(b) and None not in b and b[0]>=170 and b[1]>=164 for b in p['bends'])>=3 for p in clear)
        packed=zlib.compress(json.dumps({'size':[rgb.shape[1],rgb.shape[0]],'hands':poses},separators=(',',':')).encode(),1)
        with db() as c:c.execute("INSERT OR IGNORE INTO frames VALUES(?,?,?,?,?,?,?,?)",(at,stamp,clip,pts,len(poses),len(clear),int(straight),packed))
        self.last=stamp

    def observe(self,stamp,rgb,poses,near_note,explicit_take):
        if (ROOT/'camera-paused').exists():
            self.close();self.buffer.clear();self.active_until=0
            return False
        try:guided=time.time()-(ROOT/'active-practice').stat().st_mtime<6
        except FileNotFoundError:guided=False
        if near_note or explicit_take or guided:self.active_until=stamp+12
        if stamp<=self.active_until:
            while self.buffer:self.write(*self.buffer.popleft())
            self.write(stamp,rgb,poses)
            return True
        self.close()
        self.buffer.append((stamp,rgb,poses))
        while self.buffer and self.buffer[0][0]<stamp-1:self.buffer.popleft()
        return False
