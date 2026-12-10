"""Recognize exact score fragments in free playing, retaining every ambiguous bar label."""
from collections import defaultdict
from functools import lru_cache
import json
from statistics import median

def hand_attacks(bar,hand,ppq):
    if ppq:
        attacks=defaultdict(list)
        for offset,_,pitch,tie in bar[hand]:
            if tie not in ('0','-1'):
                attacks[offset/ppq].append(pitch)
        return attacks
    chords=bar[hand]
    beats=[i/2 for i in range(8)] if len(chords)==8 else [0,1,1.5,2,3.5] if len(chords)==5 else [0]
    return dict(zip(beats,chords))

@lru_cache(maxsize=1)
def patterns():
    from coach_library import load_editions
    pieces,directories=load_editions()
    catalog=defaultdict(list)
    for piece in pieces.values():
        directory=directories[piece['id']]
        score=json.loads((directory/'score.json').read_text())
        bars,ppq=(score,None) if isinstance(score,list) else (score['bars'],score['ppq'])
        for number,bar in enumerate(bars,1):
            parts={h:hand_attacks(bar,h,ppq) for h in ('left','right')}
            for hand in ('left','right','both'):
                sides=(hand,) if hand!='both' else ('left','right')
                attacks=sorted(set().union(*(parts[h] for h in sides)))
                pitches=tuple(tuple(sorted({p for h in sides for p in parts[h].get(b,())})) for b in attacks)
                if len(pitches)>=5 and len({p for group in pitches for p in group})>=3:
                    catalog[pitches].append((piece['title'],number,hand,attacks))
    return catalog

def recognize(presses):
    groups=[]
    for t,p in presses:
        if not groups or t-groups[-1][0]>.055 or p in groups[-1][1]:groups.append((t,[p]))
        else:groups[-1][1].append(p)
    chords=[tuple(sorted(g)) for _,g in groups]
    catalog=patterns();sizes=sorted({len(k) for k in catalog},reverse=True)
    found=defaultdict(list);i=0
    while i<len(groups):
        for length in sizes:
            key=tuple(chords[i:i+length])
            if len(key)!=length or key not in catalog:continue
            times=[t for t,_ in groups[i:i+length]]
            gaps=[b-a for a,b in zip(times,times[1:])]
            if max(gaps)>12:continue
            marks=catalog[key][0][3]
            pulse=median(dt/(b-a) for dt,a,b in zip(gaps,marks,marks[1:]))
            excess=[dt-(b-a)*pulse for dt,a,b in zip(gaps,marks,marks[1:])]
            slow=max(range(len(excess)),key=excess.__getitem__)
            found[key].append(dict(last=times[-1],step=slow+2,gap=gaps[slow],extra=excess[slow],pulse=pulse))
            i+=length
            break
        else:i+=1
    if not found:return None
    key=max(found,key=lambda k:found[k][-1]['last'])
    examples=found[key];last=examples[-1]
    matches=catalog[key]
    locations=defaultdict(set)
    for title,number,_,_ in matches:locations[title].add(number)
    consistent=all(m[3]==matches[0][3] for m in matches)
    return dict(locations={title:sorted(bars) for title,bars in locations.items()},
                bars=sorted({m[1] for m in matches}),parts=sorted({m[2] for m in matches}),
                occurrences=len(examples),steps=len(key),slowStep=last['step'] if consistent and last['extra']>max(.45,.65*last['pulse']) else None,
                gap=round(last['gap'],2),pulse=round(last['pulse'],2))
