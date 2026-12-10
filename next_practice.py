"""Score unprompted MIDI takes and select practice passages from the local journal."""
from collections import Counter, defaultdict
from datetime import datetime
from functools import lru_cache
from itertools import permutations
import json
import random

import practice_history as h
from coach_library import BUNDLED
from passage_match import hand_attacks

CHECKS = {
    "reading": ("Staff reading", "reading", "right", 0, 0),
    "retention": ("Sarabande", "sarabande", "right", 2, 54),
    "coordination": ("Für Elise", "fur-elise", "both", 4, 36),
}
NAMES = {"sarabande": "Sarabande", "fur-elise": "Für Elise"}
LENGTHS = {"sarabande": 16, "fur-elise": 9}
READING_KEYS = (64, 65, 67, 69, 71, 72)
CHORD_WINDOW = .12


@lru_cache(maxsize=2)
def score_targets(check):
    _, slug, hand, bars, _ = CHECKS[check]
    score = json.loads((BUNDLED / slug / "score.json").read_text())
    targets, start = [], 0
    for bar, measure in enumerate(score["bars"][:bars], 1):
        onsets = defaultdict(set)
        for side in (("right", "left") if hand == "both" else (hand,)):
            for beat, notes in hand_attacks(measure, side, score["ppq"]).items():
                onsets[beat].update(notes)
        for beat, pitches in sorted(onsets.items()):
            targets.append({"bar": bar, "beat": start + beat, "pitches": sorted(pitches)})
        start += measure["length"] / score["ppq"]
    return targets


def groups(rows, allow_chords=True):
    result = []
    for r in rows:
        if r["kind"] != "attack":
            continue
        pitch = r["data"].get("pitch")
        if type(pitch) is not int or not 0<=pitch<=127:
            continue
        if not allow_chords or not result or r["at"] - result[-1]["at"] > CHORD_WINDOW or pitch in result[-1]["notes"]:
            result.append({"at": r["at"], "last": r["at"], "notes": set()})
        result[-1]["notes"].add(pitch)
        result[-1]["last"] = r["at"]
    return result


def alignment(targets, played):
    """Edit-align a played prefix. Unattempted trailing score notes stay ungraded."""
    n, m = len(targets), len(played)
    # Each cell minimizes pitch edits, then rewards exact onsets, then shared notes.
    costs = [[(0, 0, 0)] * (m + 1) for _ in range(n + 1)]
    path = {}
    for i in range(n + 1):
        want = set(targets[i-1]["pitches"]) if i else set()
        for j in range(m + 1):
            if not (i or j):
                continue
            got = played[j-1]["notes"] if j else set()
            options = []
            if i and j:
                e, x, shared = costs[i-1][j-1]
                options.append(((e + max(len(want-got), len(got-want)), x-(want == got), shared-len(want & got)), (i-1,j-1)))
            if i:
                e, x, shared = costs[i-1][j]
                options.append(((e + len(want), x, shared), (i-1,j)))
            if j:
                e, x, shared = costs[i][j-1]
                options.append(((e + len(got), x, shared), (i,j-1)))
            costs[i][j], path[i,j] = min(options, key=lambda opt: opt[0])
    i = min(range(n+1), key=lambda k: (costs[k][m], abs(k-m), k))
    j, steps = m, []
    while i or j:
        a, b = path[i,j]
        steps.append((i-1 if a<i else None, j-1 if b<j else None))
        i, j = a, b
    return steps[::-1]


def replay(at):
    if at is None:
        return None
    row = h.db().execute("""
        SELECT f.clip,f.pts FROM frames f JOIN clips c ON c.id=f.clip
        WHERE f.at BETWEEN ? AND ? AND f.clear>0 AND c.closed=1
        ORDER BY abs(f.at-?) LIMIT 1
    """, (at-.20, at+.20, at)).fetchone()
    if not row or not (h.CLIPS / (row["clip"]+".mp4")).is_file():
        return None
    return f"/history-media/{row['clip']}.mp4#t={max(0,row['pts']/90000-1.8):.2f}"


def check_result(run):
    events = [e for e in run["rows"] if e["kind"]!="annotation"]
    if not all(e["n"]==i for i,e in enumerate(events)):
        return None
    meta = events[0]["data"]
    check = meta.get("check")
    if check not in CHECKS:
        return None
    reading = meta.get("phrase", [])
    if check == "reading":
        if len(reading)!=5 or any(p not in READING_KEYS for p in reading):
            return None
        targets = [dict(bar=1, beat=i, pitches=[p]) for i,p in enumerate(reading)]
    else:
        targets = score_targets(check)
    played = groups(run["rows"], allow_chords=check!="reading")
    if not played:
        return None
    # A check is a short excerpt. Endless playing is retained in the raw journal.
    overflow = len(played)>160
    played = played[:160]
    steps = alignment(targets, played)
    exact = extra = missed = 0
    first_break = first_pulse = previous = change = None
    prefix = 0
    per_bar = Counter()
    expected_index = 0
    landed_at = {}
    attempted_bars = set()
    for i,j in steps:
        target = targets[i] if i is not None else targets[min(expected_index, len(targets)-1)]
        actual = played[j] if j is not None else None
        want = set(target["pitches"]) if i is not None else set()
        got = actual["notes"] if actual else set()
        added = len(got-want)
        extra += added
        missed += len(want-got)
        per_bar[target["bar"]] += added
        same = i is not None and j is not None and want==got
        exact += same
        if i is not None:
            expected_index = i+1
            if actual and (i+1==len(targets) or targets[i+1]["bar"]!=target["bar"]):
                attempted_bars.add(target["bar"])
        if same:
            landed_at[i]=actual["last"]
        reason = None if same else "pitch"
        if same and previous and previous[0] == i-1:
            seconds = actual["at"]-previous[1]["at"]
            if check == "coordination":
                expected = (target["beat"]-targets[i-1]["beat"])*60/36
                if abs(seconds-expected) > max(.18, .35*expected):
                    first_pulse = first_pulse or {"bar":target["bar"], "step":i+1, "seconds":round(seconds,2), "expected":round(expected,2)}
                    reason = "pulse"

        if not first_break and reason:
            first_break = dict(bar=target["bar"], step=(i+1 if i is not None else prefix+1), reason=reason,
                               at=actual["at"] if actual else None)
        if not first_break and same:
            prefix += 1
        previous = (i,actual) if same else None
    if first_break is None and prefix<len(targets):
        first_break = dict(bar=targets[prefix]["bar"],step=prefix+1,reason="stopped",at=played[-1]["at"])
    if check=="retention" and 1 in landed_at and 2 in landed_at:
        change = round(landed_at[2]-landed_at[1],2)
    landed = sum(1 for bar in sorted({t["bar"] for t in targets}) if all(i<prefix for i,t in enumerate(targets) if t["bar"]==bar))
    return dict(id=run["id"],check=check,at=run["start"],day=day(run["start"]),before=bool(meta.get("before")),
                valid=run["complete"] and not run["counts"]["gap"] and not overflow,
                exact=exact,total=len(targets),extra=extra,missed=missed,span=landed,firstBreak=first_break,
                firstPulse=first_pulse,firstCorrect=played[0]["notes"]==set(targets[0]["pitches"]),
                firstWait=round(max(0,played[0]["at"]-meta.get("shownAt",run["start"])),2),
                change=change,wrongByBar={b:per_bar[b] for b in attempted_bars},phrase=reading if check=="reading" else None,
                replayAt=first_break["at"] if first_break else played[-1]["at"])


def day(stamp):
    return datetime.fromtimestamp(stamp).date().isoformat()


def passage(key):
    piece, bar, hand = key
    unit = "bar" if piece=="sarabande" else "unit"
    return f"{NAMES[piece]} · {unit} {bar} · {hand} hand" if hand!="both" else f"{NAMES[piece]} · {unit} {bar} · both hands"


def card(title, detail, key=None, href="/next#reading"):
    if key:
        piece, bar, hand = key
        href = f"/perform/{piece}#one-bar/{bar}/{hand}"
    return dict(title=title, detail=detail, href=href)


def bar_cards(by_bar):
    latest = {k:r[-1] for k,r in by_bar.items()}
    weak = [k for k,r in latest.items() if r["counts"]["wrong"]]
    repair = card("Start the reading check", "Play a short phrase to establish your first practice target.")
    fixed = None
    if weak:
        fixed = max(weak,key=lambda k:(latest[k]["counts"]["wrong"],latest[k]["last"]))
        run = latest[fixed]
        octave = sum(any(abs(e["pitch"]-p)==12 for p in e["target"]) for e in run["wrong"])
        detail = f'{run["counts"]["wrong"]} off-target presses on the latest qualifying take.'
        opening=sum(e.get("step")==0 for e in run["wrong"])
        if opening:
            detail+=f" {opening} occurred while finding the opening position."
        if octave:
            detail += f" {octave} were an octave from a target note."
        repair = card(passage(fixed),detail,fixed)
    stable = [k for k,r in by_bar.items() if len(r)>=2 and all(x["clean"] and not x["slow"] for x in r[-2:]) and k[1]<LENGTHS[k[0]]]
    extend = card("Collect two clean takes", "Repeat a bar on the same hand twice to find a passage ready to connect.",
                  ("sarabande",1,"right"))
    if stable:
        key=max(stable,key=lambda k:latest[k]["last"])
        piece,bar,hand=key
        measures=json.loads((BUNDLED/piece/"score.json").read_text())["bars"]
        next_bar=next((i for i in range(bar+1,len(measures)+1)
                       if hand=="both" or any(n[3] not in ("0","-1") for n in measures[i-1][hand])),None)
        if next_bar:
            unit="bar" if piece=="sarabande" else "unit"
            extend = card(passage(key), f"Two clean qualifying takes. Enable auto-continue and connect to {unit} {next_bar}.",key)
    improved = [k for k,r in by_bar.items() if k!=fixed and k[0]=="sarabande" and k[1]<=2 and k[2]=="right" and len(r)>=2 and r[-2]["counts"]["wrong"]>r[-1]["counts"]["wrong"]]
    retest = card("Sarabande · bars 1–2", "Try the opening before tomorrow’s drills to measure overnight retention.",href="/next#retention")
    if improved:
        key=max(improved,key=lambda k:by_bar[k][-2]["counts"]["wrong"]-latest[k]["counts"]["wrong"])
        a,b=by_bar[key][-2:]
        retest = card(passage(key),f'Off-target presses fell from {a["counts"]["wrong"]} to {b["counts"]["wrong"]}. Retest this bar in tomorrow’s two-bar check.',href='/next#retention')
    return dict(repair=repair,extend=extend,retest=retest)


def plan(requested_id=None):
    db=h.db()
    # Limit bar history per skill so frequently drilled passages cannot bury other bars.
    rows=db.execute("""
        WITH starts AS (SELECT run,at,json_extract(data,'$.piece') AS piece,json_extract(data,'$.bar') AS bar,
          json_extract(data,'$.hand') AS hand,json_extract(data,'$.mode') AS mode,
          json_extract(data,'$.check') AS test FROM journal WHERE kind='start')
        SELECT run FROM (SELECT *,row_number() OVER(PARTITION BY mode,piece,bar,hand,test ORDER BY at DESC) AS n FROM starts
          WHERE (mode='one bar' AND piece IN ('sarabande','fur-elise')) OR mode='practice check')
        WHERE (mode='one bar' AND n<=80) OR mode='practice check' ORDER BY at,run
    """)
    prior_drills = {}
    for drill in db.execute("""
        SELECT date(s.at,'unixepoch','localtime') AS day,json_extract(s.data,'$.piece') AS piece,min(k.at) AS first
        FROM journal s JOIN journal k ON k.run=s.run
        WHERE s.kind='start' AND json_extract(s.data,'$.mode')!='practice check'
          AND k.kind IN ('hit','partial','wrong','attack') GROUP BY 1,2
    """):
        prior_drills[drill["day"],drill["piece"]]=drill["first"]
    by_bar=defaultdict(list)
    checks=defaultdict(list)
    touched=set()
    for row in rows:
        run=h.review(row["run"])
        if not run or not run["attacks"]:
            continue
        if run["mode"]=="practice check":
            meta=run["rows"][0]["data"]
            token=day(run["start"]),meta.get("check")
            first=token not in touched
            touched.add(token)
            if run["ended"] and (result:=check_result(run)):
                if result["check"]=="reading":
                    warm=any(d==token[0] and t<run["start"] for (d,_),t in prior_drills.items())
                else:
                    warm=prior_drills.get((token[0],run["piece"]),float("inf"))<run["start"]
                result["cold"]=first and result["before"] and result["valid"] and not warm
                checks[result["check"]].append(result)
        elif (run["complete"] and run["total"] and run["counts"]["hit"]==run["total"] and
              not run["counts"]["gap"] and not run["counts"]["skip"] and not run["counts"]["hear"]):
            by_bar[run["piece"],run["bar"],run["hand"]].append(run)
    cards=bar_cards(by_bar)
    recent={}
    for check, results in checks.items():
        last=results[-1]
        last["replay"]=replay(last["replayAt"])
        prior=next((r for r in reversed(results[:-1]) if r["day"]<last["day"] and r["cold"]),None)
        last["previous"]={k:prior[k] for k in ("day","exact","total","span","extra","change","firstCorrect","firstWait")} if prior and last["cold"] else None
        recent[check]=last
    latest_valid = sorted((next(r for r in reversed(history) if r["valid"])
                           for history in checks.values() if any(r["valid"] for r in history)),
                          key=lambda r:r["at"],reverse=True)
    for r in latest_valid:
        end=r["firstBreak"]
        if not end:
            continue
        check=r["check"]
        if check=="reading":
            cards["repair"]=card("Read a fresh phrase", f'{r["exact"]} of {r["total"]} written attacks matched. Locate the first note from the staff.',href="/next#reading")
            break
        _,slug,hand,length,_=CHECKS[check]
        key=(slug,min(end["bar"],length),hand)
        if by_bar.get(key) and by_bar[key][-1]["last"]>r["at"]:
            continue
        cards["repair"]=card(passage(key),f'Your unprompted check first broke at attack {end["step"]} ({end["reason"]}). Practise the approach into this passage.',key)
        break
    for r in latest_valid:
        if r["firstBreak"] or r["check"]=="reading":
            continue
        _,slug,hand,length,_=CHECKS[r["check"]]
        if any(key[0]==slug and key[2]==hand and key[1]<=length and runs[-1]["last"]>r["at"]
               and runs[-1]["counts"]["wrong"] for key,runs in by_bar.items()):
            continue
        key=(slug,length+1,hand)
        cards["extend"]=card(passage(key),"The checked opening was continuous. Try the next passage, then reconnect it to the opening.",key)
        break
    if latest_valid:
        r=latest_valid[0]
        cards["retest"]=card(CHECKS[r["check"]][0]+" · "+r["check"],"Repeat this check on your first attempt on a later day, before drills.",href="/next#"+r["check"])
    ref={}
    for b in (1,2):
        runs=by_bar.get(("sarabande",b,"right"),[])
        if runs:
            r=runs[-1]
            ref[str(b)]=dict(wrong=r["counts"]["wrong"],first=not any(e["step"]==0 for e in r["wrong"]),day=day(r["start"]))
            if b==1:
                change=next((i for i in r["intervals"] if i["step"]==3),None)
                if change:
                    hit=next(e for e in r["rows"] if e["kind"]=="hit" and e["data"]["step"]==2)
                    ref["1"].update(change=change["seconds"],replay=replay(hit["at"]))
    used={tuple(r["phrase"]) for r in checks.get("reading",[])}
    phrases=[(69,)+p for p in permutations(READING_KEYS,4) if p[0]!=69 and 69 in p]
    phrase=random.choice([p for p in phrases if p not in used] or phrases)
    saved=next((r for history in checks.values() for r in history if r["id"]==requested_id),None) if requested_id else None
    if saved and "replay" not in saved:
        saved["replay"]=replay(saved["replayAt"])
    return dict(cards=cards, checks=recent, reference=ref, phrase=phrase, saved=saved)
