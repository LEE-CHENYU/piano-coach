"""Engrave each practice bar with Verovio; generate playback and cursor data from the same notes.

Usage: python build.py /path/to/14-1.notes.tsv
Needs verovio 6.4.1, cairosvg and Pillow only when rebuilding the editions.
"""
from collections import defaultdict
from fractions import Fraction as F
from io import BytesIO
import json
from pathlib import Path
import re
import sys
import xml.etree.ElementTree as ET

import cairosvg
from PIL import Image
import verovio
from chopin import prelude
from editions import CATALOG, sarabande, ave_maria, fur_elise, moonlight

ROOT = Path(__file__).resolve().parents[1] / 'assets/repertoire'
PPQ = 48
M = 'http://www.music-encoding.org/ns/mei'
SVG = '{http://www.w3.org/2000/svg}'
ID = '{http://www.w3.org/XML/1998/namespace}id'
ET.register_namespace('', M)
def add(parent, tag, **attrs):
    return ET.SubElement(parent,'{'+M+'}'+tag,{k:str(v) for k,v in attrs.items()})

DURS = {F(4,d)*(2-F(1,2**dots)):(d,dots) for d in (1,2,4,8,16,32,64) for dots in range(3)}
def duration(length):
    if length not in DURS:
        raise ValueError(f'Unexpected written duration {length}')
    denom,dots=DURS[length]
    return {'dur':denom,**({'dots':dots} if dots else {})}

def fill_gap(layer,gap,tag):
    # A rest on a triplet division must use the same scale as its neighboring notes.
    target=add(layer,'tuplet',num=3,numbase=2) if gap.denominator%3==0 else layer
    remaining=gap*F(3,2) if target is not layer else gap
    while remaining:
        written=max(v for v in DURS if v<=remaining)
        add(target,tag,**duration(written))
        remaining-=written

def ticks(value):
    value=value*PPQ
    assert int(value)==value
    return int(value)

def spell(pitch,signature):
    names=('C C# D Eb E F F# G G# A Bb B' if signature!='3f' else 'C Db D Eb E F Gb G Ab A Bb B').split()
    return names[pitch%12]+str(pitch//12-1)

def signature_accidentals(signature):
    if signature=='0': return {}
    sharp=signature.endswith('s')
    return {name:('s' if sharp else 'f') for name in ('FCGDAEB' if sharp else 'BEADGCF')[:int(signature[:-1])]}

def beam_neighbors(layers):
    # Reading four sixteenths or three triplet eighths is easier with their shared beam.
    for parent,entries in layers.items():
        run=[];last=None
        for node,beat_group in entries+[(None,None)]:
            if beat_group!=last or beat_group is None:
                if len(run)>1:
                    beam=ET.Element('{'+M+'}beam')
                    parent.insert(list(parent).index(run[0]),beam)
                    for child in run:
                        parent.remove(child);beam.append(child)
                run=[]
            if beat_group is not None:run.append(node)
            last=beat_group

def note_position(graphic,key):
    head=graphic.find(f".//*[@id='{key}']//*[@class='notehead']/{SVG}use")
    return tuple(map(float,re.search(r'translate\(([\d.-]+),\s*([\d.-]+)',head.attrib['transform']).groups()))

def write_bar(engraver,folder,number,b,signature,meter):
    doc=ET.Element('{'+M+'}mei',{'meiversion':'5.0'})
    add(doc,'meiHead')
    score=add(add(add(add(doc,'music'),'body'),'mdiv'),'score')
    count,unit=meter.split('/')
    defs=add(score,'scoreDef',**{'meter.count':count,'meter.unit':unit,'key.sig':signature})
    staves=add(defs,'staffGrp',symbol='brace',**{'bar.thru':'true'})
    measure=add(add(score,'section'),'measure',n=number,metcon='false')
    result=dict(length=ticks(b['length']),system=f'bar-{number}.webp',edges=[0,1])
    if b.get("fingers"):result["fingers"]=b["fingers"]
    result["names"]={}
    head_ids=defaultdict(list)
    ties=defaultdict(list)
    beams=defaultdict(list)
    for staffno,side in enumerate(('right','left'),1):
        add(staves,'staffDef',n=staffno,lines=5,**{'clef.shape':'G' if staffno==1 else 'F','clef.line':2 if staffno==1 else 4})
        staff=add(measure,'staff',n=staffno)
        voices=defaultdict(list)
        for at,length,notes,voice in b[side]:
            voices[voice].append((at,length,notes))
        events=[]
        if not voices:add(add(staff,'layer',n=1),'mRest')
        for voice,groups in sorted(voices.items()):
            layer=add(staff,'layer',n=voice)
            pos=F(0); seen={}; tuplet=None; tuplet_beat=None
            for i,(at,length,notes) in enumerate(sorted(groups)):
                if at>pos:
                    fill_gap(layer,at-pos,'rest' if len(voices)==1 else 'space')
                assert at>=pos,(number,side,voice,at,pos)
                trip=length.denominator%3==0
                if trip and (tuplet is None or tuplet_beat!=int(at)):
                    tuplet=add(layer,'tuplet',num=3,numbase=2)
                    tuplet_beat=int(at)
                elif not trip:
                    tuplet=None
                parent=tuplet if trip else layer
                attrs=duration(length*F(3,2) if trip else length)
                container=parent
                if len(notes)>1: parent=add(parent,'chord',**attrs);attrs={}
                for j,item in enumerate(notes):
                    p,name,tie=item if isinstance(item,tuple) else (item,spell(item,signature),'')
                    result['names'][p]=name.replace('#','♯').replace('b','♭')
                    letter,acc,octave=re.fullmatch(r'([A-G])([b#]*)(-?\d+)',name).groups()
                    code={'':'n','#':'s','b':'f','##':'ss','bb':'ff'}[acc]
                    inherited=seen.get((letter,octave),signature_accidentals(signature).get(letter,'n'))
                    cue={} if code==inherited else {'accid':code}
                    seen[letter,octave]=code
                    key=f'n{staffno}-{voice}-{i}-{j}'
                    node=add(parent,'note',**attrs,pname=letter.lower(),oct=octave,**cue,**{ID:key})
                    if tie:ties[side,p].append((at,key,tie))
                    events.append([ticks(at),ticks(length),p,tie])
                    if tie not in ('0','-1'):head_ids[ticks(at)].append(key)
                group=(0 if meter=='3/8' else int(at)) if length<=F(1,2) else None
                if at!=pos:beams[container].append((None,None))
                beams[container].append((parent if len(notes)>1 else node,group))
                pos=at+length
            if pos<b['length']:
                fill_gap(layer,b['length']-pos,'rest' if len(voices)==1 else 'space')
        result[side]=sorted(events)
    beam_neighbors(beams)
    cross_bar=[]
    for tied in ties.values():
        previous=None
        for _,key,tie in sorted(tied):
            if tie in ('0','-1'):
                if previous:add(measure,'tie',startid='#'+previous,endid='#'+key)
                else:cross_bar.append((key,False))
            previous=key if tie in ('1','0') else None
        if previous:cross_bar.append((previous,True))
    assert engraver.loadData(ET.tostring(doc,encoding='unicode'))
    svg=engraver.renderToSVG(1)
    graphic=ET.fromstring(svg)
    inner=graphic.find(SVG+'svg')
    width=float(inner.attrib['viewBox'].split()[2])
    margin=float(re.search(r'translate\(([\d.]+)',inner.find(".//*[@class='page-margin']").attrib['transform'])[1])
    positions=[]
    for at,ids in sorted(head_ids.items()):
        xs=[]
        for key in ids:
            xs.append(note_position(inner,key)[0])
        positions.append(round((margin+sum(xs)/len(xs)+95)/width,6))
    assert all(0<x<1 for x in positions) and positions==sorted(positions),(number,positions)
    result['noteX']=positions
    # Show an open tie on the incoming/outgoing side when engraving one isolated bar.
    if cross_bar:
        page=inner.find(".//*[@class='page-margin']")
        for key,outgoing in cross_bar:
            x,y=note_position(inner,key)
            x+=130 if outgoing else 70
            dx=250 if outgoing else -250
            ET.SubElement(page,SVG+'path',dict(d=f'M {x} {y+65} q {dx*.55} 110 {dx} 75 q {-dx*.55} 5 {-dx} -75',fill='black'))
        svg=ET.tostring(graphic,encoding='unicode')
    image=Image.open(BytesIO(cairosvg.svg2png(bytestring=svg.encode(),scale=2.7,background_color='white')))
    image.convert('RGB').save(folder/result['system'],quality=88,method=4)
    return result

def main():
    engraver=verovio.toolkit()
    engraver.setOptions(dict(pageHeight=1000,pageWidth=2400,adjustPageHeight=True,adjustPageWidth=True,
        scale=55,header='none',footer='none',breaks='none',pageMarginTop=12,pageMarginBottom=14,
        pageMarginLeft=45,pageMarginRight=18,spacingStaff=7))
    editions=[sarabande,ave_maria,fur_elise,lambda:moonlight(sys.argv[1]),prelude]
    catalog=[]
    for spec,edition in zip(CATALOG,editions):
        slug,title,composer,key,scope,meter,sig,bpm,sections,source=spec
        folder=ROOT/slug;folder.mkdir(parents=True,exist_ok=True)
        music=edition()
        bars=[write_bar(engraver,folder,i,b,sig,meter) for i,b in enumerate(music,1)]
        (folder/'score.json').write_text(json.dumps(dict(ppq=PPQ,bars=bars),separators=(',',':'))+'\n')
        catalog.append(dict(id=slug,title=title,composer=composer,key=key,scope=scope,meter=meter,bpm=bpm,sections=sections,
                            count=len(bars),source=source))
        print(title,len(bars),flush=True)
    (ROOT/'catalog.json').write_text(json.dumps(catalog,indent=2,ensure_ascii=False)+'\n')
if __name__=='__main__':main()
