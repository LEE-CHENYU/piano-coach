import {PracticeLog,syncClock,noteTime} from './practice-log.js';

const tasks={
    reading:['Staff reading','Play the single note first, then the four-note phrase. Use the printed staff and finish when you reach the end.'],
    retention:['Sarabande · bars 1–2','Play the upper staff with your right hand from the beginning of bar 1 through bar 2. Keep the written rest.'],
    coordination:['Für Elise · units 1–4','Play both staves, starting with the two-note pickup. Use a quarter-note pulse of 36 BPM. Finish at the end of unit 4, or where you stop.']
};
const $=id=>document.getElementById(id);
const log=new PracticeLog();
let plan=null, selected='reading', phrase=null, take=null, connected=false, saving=null, starting=false, timer=null, audio=null;
let generation=0, pollTimer=null;
const plural=(v,s)=>v+' '+s+(v===1?'':'s');

function staff(notes){
    const box=document.createElement('div'),v=window.Vex.Flow;
    const width=notes.length===1?130:310, render=new v.Renderer(box,v.Renderer.Backends.SVG);
    render.resize(width,100);
    const ctx=render.getContext(), stave=new v.Stave(3,4,width-8);
    stave.addClef('treble').setContext(ctx).draw();
    const names={64:'e/4',65:'f/4',67:'g/4',69:'a/4',71:'b/4',72:'c/5'};
    const glyphs=notes.map(p=>new v.StaveNote({keys:[names[p]],duration:'q',auto_stem:true}));
    v.Formatter.FormatAndDraw(ctx,stave,glyphs);
    const svg=box.querySelector('svg');
    svg.setAttribute('viewBox','0 0 '+width+' 100');svg.setAttribute('role','img');
    svg.setAttribute('aria-label','Treble staff with '+plural(notes.length,'note'));
    return box;
}
function figure(caption,node){
    const f=document.createElement('figure'),c=document.createElement('figcaption');
    c.textContent=caption;f.append(c,node);return f;
}
function drawScore(){
    const box=$('score-sheet');
    if(selected==='reading'){
        if(!phrase)return;
        box.replaceChildren(figure('Landmark',staff(phrase.slice(0,1))),figure('New phrase',staff(phrase.slice(1))));
    }else{
        const handel=selected==='retention',slug=handel?'sarabande':'fur-elise',figures=[];
        for(let bar=1;bar<=(handel?2:4);bar++){
            const img=new Image();img.src='/assets/repertoire/'+slug+'/bar-'+bar+'.webp';
            img.alt=(handel?'Sarabande bar ':'Für Elise unit ')+bar+' score';
            figures.push(figure((handel?'Bar ':'Unit ')+bar+(bar===1&&!handel?' · pickup':''),img));
        }
        box.replaceChildren(...figures);
    }
}
function controls(){
    const locked=!!take||starting;
    $('start').hidden=!!take;$('finish').hidden=!take||starting;
    $('start').disabled=locked||!connected||!plan||!!saving;
    $('cold').disabled=locked;$('click').disabled=locked;
    for(const b of document.querySelectorAll('[data-test]')){
        b.disabled=locked||!!saving;b.setAttribute('aria-pressed',String(b.dataset.test===selected));
    }
    $('device').textContent=connected?'Piano connected':'Connect your USB MIDI piano to start.';
}
function linkedMoment(id,url){
    const node=$(id);node.hidden=!url;
    if(url)node.href=url;else node.removeAttribute('href');
}
function review(){
    const r=plan?.checks[selected];
    $('review').hidden=!r||!!take;
    if(!r||take)return;
    const lines=[];
    if(!r.valid)lines.push('Incomplete or interrupted capture. Repeat the check for a scored result.');
    else{
        lines.push(r.exact+' of '+r.total+' written attacks matched exactly. '+plural(r.extra,'extra keypress')+'.');
        if(selected==='reading')lines.push(r.firstCorrect?'You found A4 on the first attack.':'The opening note was A4. Find it again from the staff.');
        if(selected==='retention'){
            lines.push('First landing '+(r.firstCorrect?'matched':'differed from')+' the opening chord. First attack '+r.firstWait.toFixed(1)+' s after starting.');
            if(r.change!==null)lines.push('Time across the rest into E4–G4: '+r.change.toFixed(1)+' s.');
            const ref=plan.reference['1'];
            for(const [bar,wrong] of Object.entries(r.wrongByBar)){
                const previous=plan.reference[bar];
                if(previous)lines.push('Bar '+bar+' off-target presses: '+wrong+' in this check, '+previous.wrong+' on the latest guided take.');
            }
            if(r.change!==null&&ref?.change!==undefined)lines.push('Latest qualifying guided change: '+Number(ref.change).toFixed(1)+' s.');
        }
        if(selected==='coordination'){
            lines.push(plural(r.span,'complete opening unit')+' in sequence at the test pulse.');
            if(r.firstPulse)lines.push('First timing break in unit '+r.firstPulse.bar+': '+r.firstPulse.seconds+' s between attacks, with '+r.firstPulse.expected+' s written.');
        }
        if(r.firstBreak)lines.push('First break at '+(selected==='reading'?'note '+r.firstBreak.step:(selected==='retention'?'bar ':'unit ')+r.firstBreak.bar+', attack '+r.firstBreak.step)+' ('+r.firstBreak.reason+').');
    }
    $('review-text').textContent=lines.join(' ');
    let prior=r.day+' · '+(r.cold?'First take before drills.':'Practice take.');
    if(r.previous)prior+=' Previous cold check on '+r.previous.day+': '+r.previous.exact+'/'+r.previous.total+' attacks matched, '+plural(r.previous.extra,'extra keypress')+'.';
    else if(r.cold)prior+=' First comparable day recorded.';
    if(r.previous && selected==='retention' && r.change!==null && r.previous.change!==null)
        prior+=' Across the rest: '+r.previous.change.toFixed(1)+' s previously, '+r.change.toFixed(1)+' s today.';
    if(r.previous && selected==='coordination')prior+=' Continuous opening: '+r.previous.span+' units previously, '+r.span+' today.';
    $('prior').textContent=prior;
    linkedMoment('take-replay',r.replay);
}
function renderPlan(){
    const cards=Object.entries(plan.cards).map(([key,card])=>{
        const section=document.createElement('div');section.className='plan-item';
        const label=document.createElement('small'),heading=document.createElement('h3'),link=document.createElement('a'),detail=document.createElement('p');
        label.textContent={repair:'Repair',extend:'Extend',retest:'Retest tomorrow'}[key];
        link.href=card.href;link.textContent=card.title;detail.textContent=card.detail;
        heading.append(link);section.append(label,heading,detail);return section;
    });
    $('cards').replaceChildren(...cards);
    const ref=plan.reference,items=[];
    for(const [bar,r] of Object.entries(ref)){
        items.push('Bar '+bar+' · '+r.day+' · '+(r.wrong+' off-target '+(r.wrong===1?'press':'presses'))+
            (r.change!==undefined?' · '+Number(r.change).toFixed(1)+' s into the final chord':'')+'.');
    }
    $('reference').hidden=selected!=='retention'||!items.length||!!take;
    $('reference-text').textContent=items.join(' ');
    linkedMoment('reference-replay',ref['1']?.replay);
    review();
}
function showTask(){
    if(take||starting)return;
    const hash=location.hash.slice(1);
    selected=Object.hasOwn(tasks,hash)?hash:'reading';
    $('task').textContent=tasks[selected][0];$('instructions').textContent=tasks[selected][1];
    $('click-setting').hidden=selected!=='coordination';
    if(plan){phrase=plan.phrase;drawScore();renderPlan();}
    controls();
}
async function refresh(){
    const ticket=++generation;
    try{
        const response=await fetch('/history-next'+(saving?'?run='+encodeURIComponent(saving.id):''),{cache:'no-store',signal:AbortSignal.timeout(10000)});
        if(!response.ok)throw Error();
        const data=await response.json();if(ticket!==generation)return;
        const first=!plan;
        plan=data;
        if(saving && data.saved?.id===saving.id){
            plan.checks[saving.test]=data.saved;
            saving=null;$('run-status').textContent='Check saved. Your review and practice plan are ready.';
        }
        if(first)showTask();
        else if(!take){renderPlan();controls();}
    }catch{if(ticket===generation)$('run-status').textContent='Practice history is unavailable. Use Refresh plan to try again.';}
}
async function readMidi(after){
    const response=await fetch('/performance-events'+(after==null?'':'?after='+after),{cache:'no-store',signal:AbortSignal.timeout(2400)});
    if(!response.ok)throw Error('Piano service unavailable');
    const d=await response.json();syncClock(d);return d;
}
function capture(t,d){
    let gap=!d.connected||d.seq<t.cursor;
    for(const [n,p,v,at] of d.events){
        if(n<=t.cursor)continue;
        if(n!==t.cursor+1)gap=true;
        t.cursor=n;
        if(v){log.event('attack',{pitch:p,velocity:v},noteTime(at));t.count++;}
    }
    if(d.seq!==t.cursor)gap=true;
    t.cursor=d.seq;
    if(gap)interrupt(t);
}
function interrupt(t){
    if(t.gap)return;t.gap=true;
    log.event('gap',{reason:'MIDI or page interruption'});
    $('run-status').textContent='Capture interrupted. Finish this take and repeat the check with a continuous signal.';
}
async function poll(){
    const active=take;
    try{
        const d=await readMidi(active?.cursor);
        if(active!==take||starting)return;
        connected=d.connected;
        if(active)capture(active,d);
    }catch{if(active===take){connected=false;if(active&&!starting)interrupt(active);}}
    finally{controls();pollTimer=setTimeout(poll,take?85:900);}
}
function stopClick(){
    clearInterval(timer);timer=null;
    if(audio){audio.close().catch(()=>{});audio=null;}
}
function tick(){
    const osc=audio.createOscillator(),gain=audio.createGain(),when=audio.currentTime;
    osc.frequency.value=780;gain.gain.setValueAtTime(.09,when);gain.gain.exponentialRampToValueAtTime(.001,when+.045);
    osc.connect(gain);gain.connect(audio.destination);osc.start(when);osc.stop(when+.05);
}
async function start(){
    if(take||starting||saving)return;
    starting=true;controls();
    try{
        if(selected==='coordination'&&$('click').checked){audio=new AudioContext();await audio.resume();}
        const d=await readMidi();connected=d.connected;if(!connected)throw Error('Connect your MIDI piano, then try again.');
        const task=selected,piece={reading:'reading',retention:'sarabande',coordination:'fur-elise'}[task];
        log.start({mode:'practice check',check:task,label:tasks[task][0],piece,hand:task==='coordination'?'both':'right',
            before:$('cold').checked,phrase:task==='reading'?phrase:[],tempo:task==='coordination'?36:null});
        take={cursor:d.seq,count:0,gap:false,id:log.id,test:task};$('review').hidden=true;$('reference').hidden=true;
        $('run-status').textContent='Recording MIDI. Play from the score, then choose Finish & review.';
        if(audio){tick();timer=setInterval(tick,60000/36);}
    }catch(e){stopClick();$('run-status').textContent=e.message;}
    finally{starting=false;controls();}
}
async function finish(){
    if(!take||starting)return;
    starting=true;controls();stopClick();
    const t=take;
    try{capture(t,await readMidi(t.cursor));}catch{interrupt(t);}
    log.end(t.gap?'interrupted':'complete');take=null;starting=false;
    if(t.count){saving={test:t.test,id:t.id};$('run-status').textContent='Saving your check…';}
    else $('run-status').textContent='No notes captured. Start again when you are ready.';
    if(plan){renderPlan();controls();}
    if(saving)await refresh();
}
for(const b of document.querySelectorAll('[data-test]'))b.onclick=()=>{
    if(!take&&!saving){if(selected==='reading'&&b.dataset.test==='reading'&&plan){phrase=plan.phrase;drawScore();}location.hash=b.dataset.test;}
};
$('start').onclick=start;$('finish').onclick=finish;$('refresh').onclick=refresh;
window.addEventListener('practice-saved',async()=>{await refresh();if(!take&&selected==='reading'&&plan){phrase=plan.phrase;drawScore();}});
window.addEventListener('hashchange',showTask);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&take)interrupt(take);else if(!document.hidden&&!take)refresh();});
window.addEventListener('pagehide',()=>{clearTimeout(pollTimer);stopClick();});
showTask();refresh();poll();
