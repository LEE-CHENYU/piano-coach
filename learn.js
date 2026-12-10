import {enableAlignment,TakeCameraReview} from './alignment.js';
import {placement,renderPlacement} from './fingering.js';
import {startScene} from './scene.js';
import {stages,notes,pitches,makePhrase,evaluate} from './curriculum.js';

import {PracticeLog,syncClock,noteTime,annotate} from './practice-log.js';
const journal=new PracticeLog();
let refreshCamera=()=>{};
let cameraReview=null,checkInOrder=true;
const $=id=>document.getElementById(id);
const storeKey='piano-foundations-v1';
let saved={passed:stages.map(()=>[]),level:1};
try {
    const data=JSON.parse(localStorage.getItem(storeKey));
    if(data && Array.isArray(data.passed) && data.passed.length===stages.length &&
       data.passed.every(list=>Array.isArray(list)&&list.every(x=>typeof x==='string'))){
        saved=data; if(!stages[data.level])saved.level=0;
    }
} catch {}
let level=saved.level, mode='ready', phrase, position=0, cursor=null, take=[], audio, timer, busy=false, lastTime=0;
let heardCheck='', recentCheck='', continuing=false;
function persist(){
    saved.level=level;
    try{localStorage.setItem(storeKey,JSON.stringify(saved))}
    catch{$('overall').textContent='Progress available for this visit only.'}
}
const passes=()=>saved.passed[level].length;
const total=()=>saved.passed.filter(x=>x.length>=2).length;
const hints=()=>!['check','checked'].includes(mode);
const running=()=>['practice','listen','check'].includes(mode);
const stage=()=>stages[level];
const target=()=>phrase.keys[Math.min(position,phrase.keys.length-1)];
function home(){
    return placement(phrase.keys,position).start;
}
function initialize(l){
    journal.end('changed');
    cameraReview=null;clearReview();
    level=l;mode='ready';position=0;continuing=false;take=[];recentCheck='';
    phrase=makePhrase(level,false,passes());$('feedback').textContent='';
    persist();render();
}

function drawScore(){
    const box=$('notation');box.replaceChildren();
    if(stage().form!=='staff')return;
    const {Renderer,Stave,StaveNote,Voice,Formatter,Annotation}=window.Vex.Flow;
    const bars=[];let bar=[],sum=0;
    phrase.keys.forEach((k,i)=>{
        bar.push({k,i,beats:phrase.beats[i]});sum+=phrase.beats[i];
        if(sum===4){bars.push(bar);bar=[];sum=0}
    });
    if(bar.length)bars.push(bar);
    const width=bars.length===1?440:630,height=138;
    const renderer=new Renderer(box,Renderer.Backends.SVG);renderer.resize(width,height);
    const ctx=renderer.getContext();
    bars.forEach((events,b)=>{
        const extra=48,part=(width-16-extra)/bars.length;
        const x=b===0?8:8+extra+b*part;
        const stave=new Stave(x,13,part+(b===0?extra:0));
        if(!b)stave.addClef('treble').addTimeSignature('4/4');
        stave.setContext(ctx).draw();
        const glyphs=events.map(({k,i,beats})=>{
            const name=notes[k-1];
            const n=new StaveNote({keys:[name[0].toLowerCase()+'/'+name[1]],duration:beats===2?'h':'q',auto_stem:true});
            // Anchor each training label to its printed note; fade labels as reading develops.
            if(hints() && (level===2 || (level===3 && i===0) || i===position)){
                const label=new Annotation(notes[k-1]+' · '+k).setFont('Arial',10);
                label.setVerticalJustification(Annotation.VerticalJustify.BOTTOM);
                n.addModifier(label,0);
            }
            if(hints()&&i===position)n.setStyle({fillStyle:'#295c86',strokeStyle:'#295c86'});
            return n;
        });
        const voice=new Voice({num_beats:4,beat_value:4}).addTickables(glyphs);
        new Formatter().joinVoices([voice]).formatToStave([voice],stave);
        voice.draw(ctx,stave);
    });
    box.querySelector('svg').setAttribute('viewBox','0 0 '+width+' '+height);
}
function render(){
    $('camera').hidden=running();
    refreshCamera();
    $('eyebrow').textContent='Right-hand foundations · Stage '+(level+1)+' of '+stages.length;
    $('title').textContent=stage().title;
    $('path').replaceChildren(...stages.map((s,i)=>new Option((i+1)+'. '+s.short+(saved.passed[i].length>=2?' ✓':''),i)));
    $('path').value=level;$('path').disabled=running()||busy;
    $('phase').textContent=({ready:'Preview',practice:'Guided',listen:'Listening',check:'Independent take',checked:'Check result',practiced:'Practice result'})[mode];
    $('displayTitle').textContent=stage().form==='staff'?'Read the staff':stage().form==='letters'?'Read the letters':'Play the keys';
    $('instruction').textContent=hints()?stage().prompt:stage().task;
    $('progress').textContent=total()===stages.length?'Right-hand foundations complete':passes()+'/2 independent checks';
    $('goal').textContent=total()===stages.length?'You have read unfamiliar treble phrases from middle C to C5 and kept a one- and two-beat pulse. Take those skills back to the Passacaglia study.':stage().task;
    $('criterion').textContent=stage().timed?'Pass with all pitches in order and each gap between notes within 30% of your own pulse. Final-note hold is unscored.':'Pass two different readings with every pitch in order. Speed is up to you.';
    $('overall').textContent=total()+' of 6 stages completed';
    const seq=$('sequence');seq.replaceChildren();
    if(stage().form!=='staff'){
        phrase.keys.forEach((k,i)=>{
            const cell=document.createElement('span');
            cell.textContent=stage().form==='numbers'?k:notes[k-1];
            if(hints()){
                if(i===position)cell.className='current';
                const annotation=document.createElement('small');
                annotation.textContent=stage().form==='numbers'?notes[k-1]:'key '+k;cell.append(annotation);
            }
            seq.append(cell);
        });
    }
    drawScore();
    const k=target(), finger=['thumb','index','middle','ring','little'][k-home()];
    $('nextnote').textContent=hints()&&position<phrase.keys.length?'Key '+k+' · '+notes[k-1]+' · right '+finger:
        mode==='check'?'Play the whole phrase, then choose Finish take.':'';
    $('visual').hidden=!hints();
    renderPlacement($('placement'),phrase.keys,position,hints()&&position<phrase.keys.length);
    $('practice').hidden=running()||continuing;$('check').hidden=running()||continuing;
    $('listen').hidden=running()||continuing;
    $('finish').hidden=!['check','practice'].includes(mode);$('cancel').hidden=mode!=='listen';$('advance').hidden=!continuing;
    $('advance').textContent=passes()<2?'Try the next check':total()===6?'Open Passacaglia':'Continue learning';
    for(const id of ['practice','check','finish','listen','advance'])$(id).disabled=busy;
}
function clearReview(){
    $('reviewTitle').hidden=true;
    for(const id of ['handReview','nextTry']){$(id).hidden=true;$(id).textContent='';}
}
function showReview(music,next){
    journal.event('result',{comments:[music],next});
    journal.end(mode==='checked' || position===phrase.keys.length?'complete':'finished early');
    const finished=cameraReview,historyId=journal.id;
    $('feedback').textContent=music;
    $('handReview').textContent='Checking the last camera frames…';
    $('nextTry').textContent=next;
    $('reviewTitle').hidden=false;$('handReview').hidden=false;$('nextTry').hidden=!next;
    finished.finish().then(summary=>{
        annotate(historyId,'camera',{summary,readable:finished.readable,aligned:finished.aligned,notes:finished.notes});
        if(cameraReview!==finished)return;
        $('handReview').textContent=summary;
        cameraReview=null;
    });
}
function finishPractice(){
    mode='practiced';
    const complete=position===phrase.keys.length;
    const retries=take.filter(e=>e.note!==pitches[phrase.keys[e.index]-1]);
    let music=(complete?'Phrase complete. ':'')+position+' of '+phrase.keys.length+' target notes reached.';
    let next;
    if(retries.length){
        music+=' '+retries.length+(retries.length===1?' extra keypress':' extra keypresses')+' while finding the targets.';
        const counts=Array(phrase.keys.length).fill(0);
        for(const e of retries)counts[e.index]++;
        const i=counts.indexOf(Math.max(...counts));
        next=i?'Practice '+notes[phrase.keys[i-1]-1]+' to '+notes[phrase.keys[i]-1]+' slowly, then play the whole phrase again.':
            'Find '+notes[phrase.keys[0]-1]+' before starting the phrase again.';
    }else if(complete){
        const result=evaluate(phrase,take,stage().timed);
        music+=' '+result.text;
        next=result.pass?'Try an independent check with the finger hints hidden.':'Repeat the phrase and count each beat aloud.';
    }else{
        next=take.length?'Pick up at '+notes[phrase.keys[position]-1]+', then try the whole phrase.':
            'Play the first highlighted note, '+notes[phrase.keys[0]-1]+', to begin your next take.';
    }
    showReview(music,next);render();
}
function handleEvent(e){
    const [id,note,,t]=e;
    if(id<=cursor)return;
    if(mode!=='check' && mode!=='practice')return;
    const index=mode==='practice'?position:take.length;
    const goal=index<phrase.keys.length && (mode==='practice'||checkInOrder)?placement(phrase.keys,index):null;
    const expected=pitches[phrase.keys[index]-1];
    journal.event(note===expected?'hit':'wrong',{step:index,target:expected===undefined?[]:[expected],pitch:note,velocity:e[2],
        beat:phrase.beats.slice(0,index).reduce((sum,b)=>sum+b,0)},noteTime(t));
    cameraReview.note(t,goal);
    take.push({note,t,index});
    if(mode==='check'){
        if(note!==pitches[phrase.keys[index]-1])checkInOrder=false;
        return;
    }
    if(note!==pitches[target()-1])return;
    position++;
    if(position===phrase.keys.length)finishPractice();else render();
}
async function fetchEvents(){
    const response=await fetch('/events',{cache:'no-store'});
    if(!response.ok)throw Error('MIDI connection lost');
    const data=await response.json();syncClock(data);return data;
}
function ingest(s){
    if(cursor!==null && running() && mode!=='listen' && (s.seq<cursor || (s.events.length&&s.events[0][0]>cursor+1))){
        journal.event('gap',{reason:'MIDI stream restarted'});journal.end('interrupted');
        cameraReview=null;clearReview();mode='ready';position=0;take=[];render();$('feedback').textContent='MIDI stream restarted. Begin a fresh take.';
    }
    for(const e of s.events)if(cursor!==null)handleEvent(e);
    cursor=s.seq;
}
async function begin(next){
    if(busy||running())return;
    busy=true;render();
    try{
        const snapshot=await fetchEvents();lastTime=performance.now();cursor=snapshot.seq;take=[];position=0;continuing=false;
        const training=makePhrase(level,false,passes());
        phrase=next==='check'?makePhrase(level,true,passes(),[training.id,...saved.passed[level],recentCheck]):training;
        if(next==='check'){recentCheck=phrase.id;heardCheck=phrase.id}
        journal.start({mode:'foundations '+next,label:stage().short,stage:level+1,hand:'right',total:phrase.keys.length,
            targets:phrase.keys.map((k,i)=>({pitches:[pitches[k-1]],duration:phrase.beats[i]}))});
        clearReview();cameraReview=new TakeCameraReview();checkInOrder=true;
        $('camera').open=false;mode=next;$('feedback').textContent='';
    }catch{$('feedback').textContent='Could not reach the MIDI service. Please try again.'}
    finally{busy=false;render()}
}
async function finish(){
    if(busy||!['check','practice'].includes(mode))return;
    busy=true;render();
    try{
        ingest(await fetchEvents());
        if(mode==='practice'){finishPractice();return;}
        if(mode!=='check')return;
        const result=evaluate(phrase,take,stage().timed);mode='checked';
        if(result.pass && passes()<2 && !saved.passed[level].includes(heardCheck)){
            saved.passed[level].push(heardCheck);persist();
        }
        continuing=result.pass;
        const extraOnly=take.length>phrase.keys.length && phrase.keys.every((k,i)=>take[i].note===pitches[k-1]);
        const next=result.pass?(passes()<2?'Try the next reading at the same comfortable pace.':
            total()===stages.length?'Bring this reading into the Passacaglia study.':'Continue to the next stage when you’re ready.'):
            extraOnly?'On the next take, finish on the last written note.':'';
        const score=take.length?(result.pass?'Check passed. ':'')+result.text:
            'The take ended before the first note. Play the phrase once, then choose Finish take.';
        showReview(score,next);
    }catch{$('feedback').textContent='MIDI unavailable. Reconnect and try Finish take again.'}
    finally{busy=false;render()}
}
function playTone(k,duration){
    const now=audio.currentTime;
    const osc=audio.createOscillator(),gain=audio.createGain();osc.type='triangle';
    osc.frequency.value=440*2**((pitches[k-1]-69)/12);
    gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(.13,now+.015);
    gain.gain.exponentialRampToValueAtTime(.0001,now+duration*.91);
    osc.connect(gain).connect(audio.destination);osc.start();osc.stop(now+duration*.94);
}
async function listen(){
    if(running())return;
    initialize(level);mode='listen';render();
    try{audio??=new AudioContext();await audio.resume()}catch{initialize(level);$('feedback').textContent='Audio could not start.';return}
    function tick(){
        if(mode!=='listen')return;
        if(position===phrase.keys.length){initialize(level);return}
        const duration=phrase.beats[position];render();playTone(target(),duration);
        timer=setTimeout(()=>{position++;tick()},duration*1000);
    }
    tick();
}
$('path').onchange=()=>initialize(Number($('path').value));
$('practice').onclick=()=>begin('practice');$('check').onclick=()=>begin('check');
$('finish').onclick=finish;$('listen').onclick=listen;
$('cancel').onclick=()=>{clearTimeout(timer);initialize(level)};
$('advance').onclick=()=>{
    if(passes()<2){begin('check');return}
    const next=saved.passed.findIndex(x=>x.length<2);
    if(next===-1){location.assign('/');return}
    initialize(next);
};
initialize(level);
startScene(()=>({overhead:true,guiding:hints()&&position<phrase.keys.length,start:home(),target:target()}));
async function poll(){
    try{
        const before=performance.now();const s=await fetchEvents();
        if(!busy && before>=lastTime){
            ingest(s);lastTime=before;
        }
        $('midi').textContent=s.connected===false?'Waiting for Alesis MIDI':'Alesis Recital Pro · MIDI connected';
        $('midi').className=s.connected===false?'':'online';
    }catch{$('midi').textContent='MIDI service unavailable';$('midi').className=''}
    setTimeout(poll,140);
}
poll();
refreshCamera=enableAlignment($('camera'),()=>running()?null:placement(phrase.keys,0),()=>cameraReview);
