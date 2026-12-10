"""Local, timestamped evidence shared by the MIDI, camera and lesson processes."""
import json
import math
import os
from pathlib import Path
import sqlite3
import statistics
import threading
import time
import uuid
import zlib
from passage_match import recognize

ROOT = Path(os.environ.get("PIANO_HISTORY_DIR", Path.home() / "Library/Application Support/Piano Coach"))
CLIPS = ROOT / "clips"
LOCAL = threading.local()
DDL = """
CREATE TABLE IF NOT EXISTS midi(id INTEGER PRIMARY KEY, at REAL NOT NULL, mono REAL, bytes BLOB, driver_delta REAL, source TEXT, origin TEXT UNIQUE);
CREATE INDEX IF NOT EXISTS midi_time ON midi(at);
CREATE TABLE IF NOT EXISTS clips(id TEXT PRIMARY KEY, start REAL, stop REAL, frames INTEGER DEFAULT 0, closed INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS clip_time ON clips(start);
CREATE TABLE IF NOT EXISTS frames(at REAL PRIMARY KEY, mono REAL, clip TEXT, pts INTEGER, hands INTEGER, clear INTEGER, straight INTEGER, pose BLOB);
CREATE TABLE IF NOT EXISTS journal(run TEXT, n INTEGER, at REAL, kind TEXT, data TEXT, PRIMARY KEY(run,n));
CREATE INDEX IF NOT EXISTS journal_kind_time ON journal(kind,at);
CREATE TABLE IF NOT EXISTS outcomes(run TEXT PRIMARY KEY, skill TEXT, at REAL, metrics TEXT);
CREATE INDEX IF NOT EXISTS outcomes_skill ON outcomes(skill,at DESC);
CREATE TABLE IF NOT EXISTS voicing_reference(id TEXT PRIMARY KEY, saved INTEGER, intent TEXT, notes TEXT);
CREATE TABLE IF NOT EXISTS health(source TEXT PRIMARY KEY, at REAL, message TEXT);
"""

def db():
    if not hasattr(LOCAL,"db"):
        c=sqlite3.connect(ROOT/"practice.sqlite3",timeout=8)
        c.row_factory=sqlite3.Row
        c.execute("PRAGMA synchronous=NORMAL")
        LOCAL.db=c
    return LOCAL.db

def setup():
    ROOT.mkdir(mode=0o700,parents=True,exist_ok=True)
    CLIPS.mkdir(mode=0o700,exist_ok=True)
    c=db()
    c.execute("PRAGMA journal_mode=WAL")
    c.executescript(DDL)

def health(source,message):
    with db() as c:
        c.execute("INSERT OR REPLACE INTO health VALUES(?,?,?)",(source,time.time(),message))

def wall(mono):
    return time.time()+(mono-time.monotonic())

def record_midi(message,delta,mono):
    with db() as c:
        c.execute("INSERT INTO midi(at,mono,bytes,driver_delta,source) VALUES(?,?,?,?,?)",
                  (wall(mono),mono,bytes(message),delta,"alesis"))

def import_buffer(path,source):
    d=json.loads(path.read_text())
    offset=d['recoveredAt']-d['now']
    with db() as c:
        for seq,p,vel,t in d['events']:
            c.execute("INSERT OR IGNORE INTO midi(at,mono,bytes,source,origin) VALUES(?,?,?,?,?)",
                      (offset+t,t,bytes([144 if vel else 128,p,vel]),"recovered notes",f"{source}:{seq}"))

def ingest(rows):
    if not isinstance(rows,list) or len(rows)>100:raise ValueError()
    values=[]
    for row in rows:
        run=str(uuid.UUID(row['run']))
        n,t,kind,data=row['n'],row['at'],row['kind'],row['data']
        if type(n) is not int or n<0 or not isinstance(t,(float,int)) or not math.isfinite(t) or not 0<t<1e11:raise ValueError()
        if kind not in ('start','hit','wrong','partial','ignored','skip','hear','end','gap','result','attack','annotation'):raise ValueError()
        if not isinstance(data,dict) or len(json.dumps(data))>24000:raise ValueError()
        values.append((run,n,t,kind,json.dumps(data,separators=(',',':'),allow_nan=False)))
    with db() as c:
        c.executemany("INSERT OR IGNORE INTO journal VALUES(?,?,?,?,?)",values)
        for run in {v[0] for v in values}:
            if c.execute("SELECT 1 FROM journal WHERE run=? AND kind='end'",(run,)).fetchone():
                s=review(run)
                if s and s['ended'] and s['attacks']:
                    skill=json.dumps(related(s))
                    c.execute("INSERT OR REPLACE INTO outcomes VALUES(?,?,?,?)",(run,skill,s['last'],json.dumps(light(s))))

def recent_ids(limit=60):
    return [r[0] for r in db().execute("SELECT run FROM journal WHERE kind='start' ORDER BY at DESC LIMIT ?",(limit,))]

def pitch_name(p):
    return ('C','C♯','D','E♭','E','F','F♯','G','G♯','A','B♭','B')[p%12]+str(p//12-1)

def review(run):
    rows=[dict(n=r['n'],at=r['at'],kind=r['kind'],**{'data':json.loads(r['data'])})
          for r in db().execute("SELECT * FROM journal WHERE run=? ORDER BY n",(run,))]
    if not rows or rows[0]['kind']!='start':return None
    meta=rows[0]['data']
    last=next(r for r in reversed(rows) if r['kind']!='annotation')
    gaps=[r['at'] for r in rows if r['kind']=='gap']
    ended=last['kind']=='end'
    counts={k:sum(r['kind']==k for r in rows) for k in ('hit','wrong','partial','skip','hear','gap','attack')}
    hits=[r for r in rows if r['kind']=='hit']
    intervals=[]
    for a,b in zip(hits,hits[1:]):
        if b['data'].get('step')!=a['data'].get('step',-2)+1:continue
        beats=b['data'].get('beat',0)-a['data'].get('beat',0)
        sec=b['at']-a['at']
        if beats>0 and sec>0 and not any(a['at']<=g<=b['at'] for g in gaps):
            intervals.append(dict(step=b['data']['step']+1,seconds=round(sec,3),beats=beats,perBeat=sec/beats,
                                  pitches=b['data'].get('target',[])))
    # A long break is preserved as an observed interval, and excluded from the estimate of usual pace.
    normal=[i['perBeat'] for i in intervals if i['seconds']<=12]
    pulse=statistics.median(normal) if len(normal)>=3 else None
    for i in intervals:
        i['extraSeconds']=round(i['seconds']-i['beats']*pulse,3) if pulse else None
    slow=max(intervals,key=lambda i:i['extraSeconds']) if intervals and pulse else None
    first=next((r['at'] for r in rows if r['kind'] in ('attack','partial','hit','wrong')),None)
    first_wait=max(0,first-meta.get('shownAt',rows[0]['at'])) if first is not None else None
    real=counts['hit']+counts['partial']+counts['wrong']+counts['attack']
    complete=ended and last['data'].get('reason')=='complete'
    clean=bool(complete and hits and not any(counts[k] for k in ('wrong','skip','gap','hear')) and len(hits)==meta.get('total'))
    wrong=[r['data'] for r in rows if r['kind']=='wrong']
    slow=slow if slow and slow['extraSeconds']>max(.45,.65*pulse) else None
    return dict(id=run,**{k:meta.get(k) for k in ['mode','piece','label','hand','bar','barCount','total']},
                start=rows[0]['at'],last=last['at'],ended=ended,complete=complete,clean=clean,counts=counts,attacks=real,
                firstResponseSeconds=round(first_wait,3) if first_wait is not None else None,
                pulse=round(pulse,3) if pulse else None,slow=slow,intervals=intervals,wrong=wrong,rows=rows)

def related(s):
    return (s['mode'],s['label'],s['hand'],s['bar'])

def suggest(s,recent):
    comparable=[v for v in recent if related(v)==related(s) and v['id']!=s['id'] and v['start']<s['start'] and v['attacks']]
    result=next((r['data'] for r in reversed(s['rows']) if r['kind']=='result'),{})
    if s['counts']['gap']:return 'Incomplete signal','Repeat this passage with MIDI connected for the whole attempt.'
    if s['wrong']:
        from collections import Counter
        step=Counter(e.get('step',0) for e in s['wrong']).most_common(1)[0][0]
        target=next(e.get('target',[]) for e in s['wrong'] if e.get('step')==step)
        names=' and '.join(pitch_name(p) for p in target)
        spot='the opening' if step==0 else f'steps {step}–{step+1}'
        return 'Finding the keys',f"Repeat {spot} slowly. Land on {names or 'the highlighted keys'} twice before continuing." 
    if s['counts']['skip'] or s['counts']['hear']:return 'Guided practice','Repeat this passage once with the reference sound and manual advance left off.'
    if s['slow']:
        d=s['slow']
        return 'Smoothing the transition',f"Practice the move from step {d['step']-1} to {d['step']} three times. That gap was {d['seconds']:.1f}s, about {d['extraSeconds']:.1f}s longer than your usual pace for those beats."
    if result.get('next'):return 'Reviewed take',str(result['next'])[:450]
    if s['clean']:
        if comparable and comparable[0]['clean'] and not comparable[0]['slow']:
            return 'Ready to connect','Join this passage to the next one at the same comfortable pace.' if s['bar']!=(s.get('barCount') or 74) else 'Join the final two bars and let the last chord settle.'
        return 'Clean pass','Repeat at the same pace once more to check consistency.'
    if not s['attacks']:return 'Preview','Try the first target on the piano to start a playing baseline.'
    return 'In progress','Finish this passage at a comfortable pace to establish a complete baseline.'

def camera_stats(s):
    c=db()
    keyed=[]
    for r in s['rows']:
        if r['kind'] in ('hit','partial','wrong','attack') and (not keyed or r['at']-keyed[-1]>.055):keyed.append(r['at'])
    frames=c.execute("SELECT at,clear,straight FROM frames WHERE at BETWEEN ? AND ? ORDER BY at",(s['start']-.25,s['last'])).fetchall()
    from bisect import bisect_right
    stamps=[f[0] for f in frames]
    covered=0;straight=0;previous=-math.inf
    for t in keyed:
        j=bisect_right(stamps,t)
        if j>=3 and stamps[j-3]>previous and t-stamps[j-3]<=.25 and all(f[1] for f in frames[j-3:j]):
            covered+=1
            if all(f[2] for f in frames[j-3:j]):straight+=1
        previous=t
    return dict(frames=len(frames),visible=sum(bool(f[1]) for f in frames),attacks=len(keyed),covered=covered,straight=straight)

def light(s):
    return {k:v for k,v in s.items() if k not in ('rows','wrong','intervals')}

def history():
    c=db()
    summaries=[s for run in recent_ids() if (s:=review(run))]
    # Recommendations use finished or interrupted attempts with actual evidence.
    usable=[s for s in summaries if s['attacks'] or s['counts']['skip'] or any(r['kind']=='result' for r in s['rows'])]
    last=next((s for s in usable if s['ended']),None)
    advice=None
    if last:
        skill=json.dumps(related(last))
        priorrow=c.execute("SELECT metrics FROM outcomes WHERE skill=? AND at<? ORDER BY at DESC LIMIT 1",(skill,last['last'])).fetchone()
        prior=json.loads(priorrow[0]) if priorrow else None
        level,note=suggest(last,[prior] if prior else [])
        evidence=camera_stats(last)
        if evidence['straight']>=3 and evidence['straight']>=.5*evidence['covered']:
            gesture='Several clear camera samples showed extended fingers. Try a gentle curve on the next slow pass.'
        elif evidence['attacks']>=3 and evidence['covered']==0:
            gesture='For hand feedback, frame the fingertips and keys together before the next take.'
        else:gesture=''
        advice=dict(gesture=gesture,level=level,note=note,run=last['id'],piece=last.get('piece'),label=last['label'],hand=last['hand'],bar=last['bar'],counts=last['counts'],
                    camera=evidence,previous=light(prior) if prior else None,pulse=last['pulse'])
    skills=[]
    for row in c.execute("""WITH ranked AS (
        SELECT skill,metrics,at,count(*) OVER(PARTITION BY skill) AS attempts,
               row_number() OVER(PARTITION BY skill ORDER BY at DESC) AS seq FROM outcomes)
        SELECT skill,max(at) AS last,max(attempts) AS attempts,
               max(CASE WHEN seq=1 THEN metrics END) AS latest,max(CASE WHEN seq=2 THEN metrics END) AS previous
        FROM ranked WHERE seq<=2 GROUP BY skill ORDER BY last DESC"""):
        m=json.loads(row['latest']);p=json.loads(row['previous']) if row['previous'] else None
        stable=bool(p and m['clean'] and p['clean'] and not m['slow'] and not p['slow'])
        skills.append(dict(label=m['label'],mode=m['mode'],bar=m['bar'],hand=m['hand'],attempts=row['attempts'],clean=m['clean'],
                           stable=stable,id=m['id'],previousErrors=p['counts']['wrong'] if p else None,errors=m['counts']['wrong']))
    sessions,days=activity()
    baseline=None;fragment=None
    if sessions:
        session=sessions[0]
        presses=c.execute("SELECT at,bytes FROM midi WHERE at BETWEEN ? AND ? AND hex(substr(bytes,1,1)) GLOB '9?' AND hex(substr(bytes,3,1))>'00' ORDER BY at",(session['start'],session['stop'])).fetchall()
        fragment=recognize([(r['at'],r['bytes'][1]) for r in presses[-4000:]])
        lengths=[(b['at']-a['at'],a['bytes'][1],b['bytes'][1]) for a,b in zip(presses,presses[1:]) if b['at']-a['at']>.055]
        if lengths:
            sec,p,q=max(lengths)
            baseline=dict(count=len(presses),median=round(statistics.median(g[0] for g in lengths),2),
                          gap=round(sec,2),between=pitch_name(p)+' and '+pitch_name(q))
    totals=c.execute("""SELECT count(*),coalesce(sum((hex(substr(bytes,1,1)) GLOB '9?') AND length(bytes)>=3 AND hex(substr(bytes,3,1))!='00'),0) FROM midi""").fetchone()
    return dict(fragment=fragment,baseline=baseline,cameraEnabled=not (ROOT/'camera-paused').exists(),lastFrame=c.execute("SELECT max(at) FROM frames").fetchone()[0],
                skills=skills,sessions=sessions,days=days,midi=totals[0],presses=totals[1],attempts=c.execute("SELECT count(*) FROM journal WHERE kind='start'").fetchone()[0],
                frames=c.execute("SELECT count(*) FROM frames").fetchone()[0],clips=c.execute("SELECT count(*) FROM clips WHERE closed=1").fetchone()[0],
                latest=[light(v) for v in usable[:24]],advice=advice,health=[dict(r) for r in c.execute("SELECT * FROM health WHERE message!=''")])

def span(run):
    return db().execute("SELECT min(at),max(at) FROM journal WHERE run=? AND kind!='annotation'",(run,)).fetchone()

def clips_between(a,b):
    return [dict(r) for r in db().execute("SELECT id,start,stop,frames FROM clips WHERE closed=1 AND start<=? AND stop>=? ORDER BY start",(b,a))]

def details(run):
    s=review(run)
    if not s:return None
    a,b=span(run)
    return {
        **light(s),'actions':s['rows'],'intervals':s['intervals'],'camera':camera_stats(s),'clips':clips_between(a,b)}

def export_records(start,end,run=None):
    import collections
    beats=collections.defaultdict(collections.deque)
    yield {'type':'window','from':start,'to':end,'clock':'Unix seconds. Raw monotonic timestamps are local to one Mac boot.'}
    for r in db().execute("SELECT * FROM midi WHERE at BETWEEN ? AND ? ORDER BY at,id",(start,end)):
        msg=list(r['bytes']);kind=msg[0]>>4
        data=dict(type='midi',at=r['at'],mono=r['mono'],bytes=msg,source=r['source'],driverDelta=r['driver_delta'])
        if len(msg)>=3 and kind in (8,9):
            p=msg[1];key=(msg[0]&15,p)
            data.update(action='press' if kind==9 and msg[2] else 'release',pitch=p,name=pitch_name(p),velocity=msg[2])
            if data['action']=='press':beats[key].append(r['at'])
            elif beats[key]:data['heldSeconds']=r['at']-beats[key].popleft()
        if len(msg)>=3 and kind==11:data.update(action='control',controller=msg[1],value=msg[2])
        yield data
    for r in db().execute("SELECT * FROM frames WHERE at BETWEEN ? AND ? ORDER BY at",(start,end)):
        yield dict(type='frame',at=r['at'],mono=r['mono'],clip=r['clip'],pts90k=r['pts'],clear=r['clear'],straight=r['straight'],**json.loads(zlib.decompress(r['pose'])))
    log=db().execute("SELECT * FROM journal WHERE run=? ORDER BY n",(run,)) if run else db().execute(
        "SELECT * FROM journal WHERE at BETWEEN ? AND ? ORDER BY at,n",(start,end))
    for r in log:
        yield dict(type='lesson',run=r['run'],n=r['n'],at=r['at'],kind=r['kind'],data=json.loads(r['data']))
    for clip in clips_between(start,end):yield dict(type='clip',**clip,url='/history-media/'+clip['id']+'.mp4')

def activity():
    c=db()
    # Physical attacks only. Pauses of 90 seconds separate playing sessions.
    rows=c.execute("""WITH notes AS (
        SELECT at,lag(at) OVER(ORDER BY at) AS prev FROM midi WHERE at>? AND hex(substr(bytes,1,1)) GLOB '9?' AND hex(substr(bytes,3,1))>'00'
    ), groups AS (SELECT at,sum(CASE WHEN prev IS NULL OR at-prev>90 THEN 1 ELSE 0 END) OVER(ORDER BY at) AS g FROM notes)
    SELECT min(at) AS start,max(at) AS stop,count(*) AS presses FROM groups GROUP BY g ORDER BY start DESC LIMIT 20""",(time.time()-30*86400,)).fetchall()
    days=c.execute("""SELECT date(at,'unixepoch','localtime') AS day,count(*) AS presses FROM midi WHERE at>? AND hex(substr(bytes,1,1)) GLOB '9?' AND hex(substr(bytes,3,1))>'00'
                     GROUP BY day ORDER BY day DESC LIMIT 14""",(time.time()-30*86400,)).fetchall()
    return [dict(r) for r in rows],[dict(r) for r in days]
