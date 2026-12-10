import json
import math
import re
import time
from urllib.parse import parse_qs,urlsplit
import practice_history as h

from coach_library import read_profile
import next_practice

_baseline=read_profile()

def profile_attempts():
    """Latest played attempts for each profiled piece, including runs spanning the cutoff."""
    result={}
    query="""
        WITH changed AS (
            SELECT run,max(at) AS last FROM journal
            WHERE kind IN ('hit','partial','wrong','attack') AND at>?
            GROUP BY run
        )
        SELECT c.run FROM changed c JOIN journal s ON s.run=c.run AND s.n=0
        WHERE s.kind='start' AND json_extract(s.data,'$.piece')=?
          AND json_extract(s.data,'$.mode') IN ('one bar','recorded take')
        ORDER BY c.last DESC,c.run LIMIT 8
    """
    for piece in _baseline['pieces']:
        latest=[]
        for row in h.db().execute(query,(_baseline['cutoff'],piece)):
            take=h.review(row['run'])
            if take:
                counts=take['counts']
                latest.append(dict(at=take['last'],bar=take['bar'],hand=take['hand'],mode=take['mode'],
                                   complete=take['complete'],ended=take['ended'],wrong=counts['wrong'],
                                   gaps=counts['gap'],skips=counts['skip'],
                                   allSteps=bool(take['total'] and counts['hit']==take['total'])))
        result[piece]=latest
    return result

def get(handler):
    parsed=urlsplit(handler.path)
    path=parsed.path
    def send(data):
        handler.respond(json.dumps(data,separators=(',',':')).encode(),'application/json')
    if path=='/history-next':return send(next_practice.plan(parse_qs(parsed.query).get('run',[None])[0]))
    if path=='/history-profile':return send(profile_attempts())
    if path=='/history-data':return send(h.history())
    query=parse_qs(parsed.query)
    if path=='/history-run':
        d=h.details(query.get('id',[''])[0])
        return send(d) if d else handler.send_error(404)
    if path=='/history-window':
        try:
            a,b=float(query['from'][0]),float(query['to'][0])
            if not math.isfinite(a+b) or not 0<=b-a<=86400:raise ValueError()
        except (KeyError,ValueError,IndexError):return handler.send_error(400)
        midi=h.db().execute("SELECT at,bytes FROM midi WHERE at BETWEEN ? AND ? ORDER BY at",(a,b)).fetchall()
        notes=[(r[0],r[1][1]) for r in midi if len(r[1])>=3 and r[1][0]>>4==9 and r[1][2]]
        gaps=sorted(((round(t2-t,3),p,q) for (t,p),(t2,q) in zip(notes,notes[1:])),reverse=True)
        counts=h.db().execute("SELECT count(*),coalesce(sum(clear>0),0) FROM frames WHERE at BETWEEN ? AND ?",(a,b)).fetchone()
        return send(dict(start=a,stop=b,notes=len(notes),frames=counts[0],visible=counts[1],clips=h.clips_between(a,b),gaps=gaps[:3]))
    if path=='/history-export':
        try:
            if 'id' in query:a,b=h.span(query['id'][0])
            else:a,b=float(query['from'][0]),float(query['to'][0])
            if not all(isinstance(n,(float,int)) and math.isfinite(n) for n in (a,b)) or a>b:raise ValueError()
        except (ValueError,TypeError,KeyError):return handler.send_error(400)
        handler.send_response(200);handler.send_header('Content-Type','application/x-ndjson')
        handler.send_header('Content-Disposition','attachment; filename="piano-practice.ndjson"')
        handler.send_header('Cache-Control','no-store');handler.end_headers()
        try:
            for record in h.export_records(a-1,b+2,query.get('id',[None])[0]):handler.wfile.write((json.dumps(record,separators=(',',':'))+'\n').encode())
        except (BrokenPipeError,ConnectionResetError):pass
        return
    match=re.fullmatch(r'/history-media/([0-9a-f]{32})\.mp4',path)
    if not match:return handler.send_error(404)
    f=h.CLIPS/(match[1]+'.mp4')
    if not f.is_file():return handler.send_error(404)
    size=f.stat().st_size
    byte_range=handler.headers.get('Range')
    start,end=0,size-1
    if byte_range:
        m=re.fullmatch(r'bytes=(\d+)-(\d*)',byte_range)
        if not m:return handler.send_error(416)
        start=int(m[1]);end=min(end,int(m[2])) if m[2] else end
        if start>end:return handler.send_error(416)
    handler.send_response(206 if byte_range else 200)
    handler.send_header('Content-Type','video/mp4');handler.send_header('Accept-Ranges','bytes')
    if byte_range:handler.send_header('Content-Range',f'bytes {start}-{end}/{size}')
    handler.send_header('Content-Length',str(end-start+1));handler.send_header('Cache-Control','no-store');handler.end_headers()
    try:
        with f.open('rb') as media:
            media.seek(start);remaining=end-start+1
            while remaining:
                block=media.read(min(131072,remaining))
                if not block:break
                handler.wfile.write(block);remaining-=len(block)
    except (BrokenPipeError,ConnectionResetError):pass
