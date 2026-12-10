import {startScene,pianoX} from './scene.js';
import {makeScore,eventAt,timeMap,starts as legacyStarts,sections as legacySections,barAt,noteName,barExercise} from './performance-score.js';
import {startTake,makePiano,takeStore} from './take-recorder.js';
import {reviewTake} from './take-analysis.js';
import './camo-light.js';
import {PracticeLog,syncClock,noteTime,annotate} from './practice-log.js';

const el=id=>document.getElementById(id);
const clock=sec=>Math.floor(sec/60)+':'+String(Math.floor(sec%60)).padStart(2,'0');
const handName={both:'Both hands',left:'Left hand',right:'Right hand'};
async function init(){
    const catalog=await fetch('/assets/repertoire/catalog.json').then(r=>r.json());
    const pieceId=location.pathname.split('/')[2]||(catalog.some(p=>p.id==='passacaglia')?'passacaglia':catalog[0]?.id);
    const piece=catalog.find(p=>p.id===pieceId);
    if(!piece)throw Error('This piece could not be found.');
    el('voicingLink').hidden=piece.id!=='sarabande';
    const legacy=piece.id==='passacaglia';
    document.body.classList.toggle('written-score',!legacy);
    const base=legacy?'/assets/passacaglia/':'/assets/repertoire/'+piece.id+'/';
    const response=await fetch(base+'score.json');
    if(!response.ok)throw Error('The arrangement could not be loaded.');
    const score=makeScore(await response.json());
    const map=legacy?timeMap(score.beats):{at:b=>b,inverse:t=>Math.min(score.beats,t)};
    const starts=piece.sections?.map(([n])=>n)??legacyStarts;
    const sections=piece.sections?.map(([,name])=>name)??legacySections;
    document.title=piece.title+' · Piano coach';
    document.querySelector('h1').textContent=piece.title;
    document.querySelector('.composer').textContent=piece.composer;
    document.querySelector('.heading-end').textContent=[piece.scope,piece.key,piece.meter].filter(Boolean).join(' · ');
    if(piece.source){el('source').href=piece.source;el('source').textContent='Source score ↗';}
    for(const entry of catalog)el('piece').add(new Option(entry.title,entry.id));
    el('piece').value=pieceId;
    el('piece').onchange=()=>{
        const mode=el('mode').value==='bar'?'#one-bar/1/'+el('part').value:'';
        location.assign('/perform/'+el('piece').value+mode);
    };
    el('seek').max=score.bars.length;
    if(!legacy){
        const tempos=[...new Set([36,45,54,65,72,90,110,piece.bpm])].sort((a,b)=>a-b);
        el('tempo').replaceChildren(...tempos.map(b=>new Option(b+' ♩/min',b,false,b===piece.bpm)));
    }
    let beat=0,playing=false,overhead=false,ctx,piano,audioBase=0,quarter=60/Number(el('tempo').value),next=0,lastUI='',timer;
    let capture=null,transition=false,part='both',previewing=false,activeTake=null;
    let exercise=null,listener=0,playVersion=0,pianoOnline=null;
    const fingerNames=['thumb','index','middle','ring','little'];
    const barLog=new PracticeLog(),takeLog=new PracticeLog();
    const urls=[],memoryTakes=new Map(),pendingAI=new Set();
    const singleBar=()=>barAt(score,beat);
    const sideEvent=(side,position)=>part==='both'||part===side?eventAt(score.parts[side],position):null;
    const position=()=>playing?map.inverse(Math.max(0,(ctx.currentTime-audioBase)/quarter)):beat;
    const sides=['left','right'];
    function sceneState(){
        const b=Math.min(position(),score.beats-.0001);
        const parts={};
        for(const side of sides){
            const e=sideEvent(side,b);
            if(!e||capture){parts[side]=null;continue;}
            const untilNext=e.beat+e.length-b;
            const nextEvent=eventAt(score.parts[side],e.beat+e.length);
            const shifting=nextEvent && Math.abs(nextEvent.pose.center-e.pose.center)>.2;
            const releaseWindow=Math.min(e.length*(shifting?.33:.1),.15/quarter);
            const releasing=playing && untilNext<releaseWindow;
            const resting=exercise&&!exercise.current;
            const sustained=e.pose.pressed.filter(f=>nextEvent?.notes.includes(e.pose.slots[f])&&nextEvent.attacked&&!nextEvent.attacked.includes(e.pose.slots[f]));
            const pose={...e.pose,pressed:resting?[]:releasing?sustained:e.pose.pressed};
            if(releasing && shifting){
                const u=1-untilNext/releaseWindow,blend=u*u*(3-2*u);
                pose.center+=blend*(nextEvent.pose.center-pose.center);
                pose.lift=.75*Math.sin(Math.PI*u);
                pose.xs=pose.slots.map((pitch,i)=>pianoX(pitch)*(1-blend)+pianoX(nextEvent.pose.slots[i])*blend);
            }
            parts[side]=pose;
        }
        return {overhead,parts,playing};
    }
    startScene(sceneState,{concert:true});
    const notes=(score.sounds??Object.values(score.parts).flat()).sort((a,b)=>a.beat-b.beat);
    const attacksByBar=score.bars.map(()=>[]);
    score.onsets.forEach(s=>attacksByBar[s.bar-1].push(s));
    const attacksByBeat=new Map(score.onsets.map(s=>[s.beat,s]));
    function audible(e){
        if(e.side!=='left'||part!=='both')return e.notes;
        if(score.sounds){const onset=attacksByBeat.get(e.beat);return e.notes.filter(p=>!onset?.right.includes(p));}
        const right=eventAt(score.parts.right,e.beat);
        return right?.beat===e.beat?e.notes.filter(p=>!right.notes.includes(p)):e.notes;
    }
    function paint(force=false){
        beat=position();
        const bar=singleBar(),b=Math.min(beat,score.beats-.0001);
        const key=[bar,...sides.map(side=>sideEvent(side,b)?.beat),Math.floor(map.at(beat)*quarter),playing,part,overhead,quarter].join('/');
        if(lastUI===key&&!force)return;
        lastUI=key;
        const notation=score.bars[bar-1],section=starts.findLastIndex(start=>start<=bar);
        el('barNo').textContent='Bar '+bar+' of '+score.bars.length;
        el('time').textContent=clock(map.at(beat)*quarter)+' / '+clock(map.at(score.beats)*quarter);
        el('seek').value=bar;el('section').value=section;el('sectionName').textContent=sections[section];
        if(el('notation').dataset.system!==notation.system){
            el('notation').dataset.system=notation.system;el('notation').src=base+notation.system;
        }
        el('notation').alt='Grand staff, '+sections[section]+', current bar '+bar;
        if(legacy){
            el('highlight').style.left=notation.edges[0]*100+'%';
            el('highlight').style.width=(notation.edges[1]-notation.edges[0])*100+'%';
        }else{
            const at=attacksByBar[bar-1].findLastIndex(s=>s.beat<=b);
            el('highlight').hidden=at<0;
            if(at>=0)el('highlight').style.left=notation.noteX[at]*100+'%';
        }
        for(const side of sides){
            const e=sideEvent(side,b);
            
            const text=e?e.notes.map(p=>{
                const f=e.pose.slots.indexOf(p);
                const hold=exercise&&(e.beat<b||(e.attacked&&!e.attacked.includes(p)));
                return (hold?'Hold ':'')+(notation.names?.[p]??noteName(p))+' · '+(exercise?fingerNames[f]+' ('+(f+1)+')':'finger '+(f+1));
            }).join(' + '):'rest';
            el(side+'Notes').textContent=(!exercise||exercise.current)&&(part==='both'||part===side)?handName[side]+'   '+text:'';
        }
        if(exercise)drawStep();
        el('play').textContent=playing?'Pause':beat>=score.beats?'Replay piece':beat===0?'Play piece':'Play from here';
    }
    function pause(){
        playVersion++;
        if(playing)beat=position();
        playing=false;piano?.silence();clearInterval(timer);paint(true);
    }
    function schedule(){
        if(!playing)return;
        const horizon=ctx.currentTime+.18;
        while(next<notes.length){
            const e=notes[next],when=audioBase+map.at(e.beat)*quarter;
            if(when>horizon)break;
            next++;
            if((part!=='both'&&part!==e.side)||when<ctx.currentTime-.13)continue;
            const length=(map.at(e.beat+e.length)-map.at(e.beat))*quarter*.93;
            for(const pitch of audible(e))piano.press(pitch,e.side==='right'?84:67,Math.max(ctx.currentTime,when),length);
        }
        if(position()>=score.beats){beat=score.beats;pause();}
        else paint();
    }
    async function audioReady(){
        if(!ctx){ctx=new AudioContext();piano=makePiano(ctx,ctx.destination);}
        await ctx.resume();
    }
    async function play(){
        const version=++playVersion;
        await audioReady();
        if(version!==playVersion||exercise||capture||transition)return;
        if(beat>=score.beats)beat=0;
        const start=beat;
        next=notes.findIndex(e=>e.beat>=start-1e-6);if(next<0)next=notes.length;
        audioBase=ctx.currentTime+.045-map.at(start)*quarter;playing=true;
        if(score.sounds){
            for(const n of notes)if((part==='both'||part===n.side)&&n.beat<start-1e-6&&n.beat+n.length>start)
                for(const p of audible(n))piano.press(p,72,ctx.currentTime+.045,(map.at(n.beat+n.length)-map.at(start))*quarter);
        }else for(const side of sides){
            const e=sideEvent(side,start);
            if(e&&e.beat<start-1e-6)for(const p of e.notes)piano.press(p,72,ctx.currentTime+.045,(map.at(e.beat+e.length)-map.at(start))*quarter);
        }
        schedule();timer=setInterval(schedule,45);paint(true);
    }
    function change(fn){
        const resume=playing;pause();fn();paint(true);if(resume)play().catch(e=>el('recState').textContent=e.message);
    }
    starts.forEach((bar,i)=>el('section').add(new Option(sections[i]+' · bar '+bar,i)));
    el('section').onchange=e=>{const i=Number(e.target.value);change(()=>beat=score.barStarts[starts[i]-1]);};
    el('seek').oninput=e=>{const bar=Number(e.target.value);change(()=>beat=score.barStarts[bar-1]);};
    el('rewind').onclick=()=>change(()=>beat=0);
    el('tempo').onchange=e=>{const bpm=Number(e.target.value);change(()=>quarter=60/bpm);};
    el('part').onchange=e=>{const selected=e.target.value;if(exercise)beginBar(exercise.bar,selected);else change(()=>part=selected);};
    el('angle').onclick=()=>{overhead=!overhead;el('angle').textContent=overhead?'View from bench':'View from above';};
    el('play').onclick=()=>playing?pause():play().catch(e=>el('recState').textContent=e.message);
    function lockControls(locked){
        for(const id of ['piece','mode','section','seek','rewind','tempo','part','play','ai'])el(id).disabled=locked;
        document.body.classList.toggle('taking',locked);
    }
    function showAdvice(take){
        el('advice').textContent=take.advice?'AI coach · '+take.advice:take.aiError||'';
        if(pendingAI.has(take.id))el('advice').textContent='The AI coach is reviewing this take…';
        el('retry').hidden=!take.useAI||Boolean(take.advice)||pendingAI.has(take.id);
    }
    async function save(take){
        try{await takeStore('put',take);memoryTakes.delete(take.id);}
        catch{memoryTakes.set(take.id,take);el('recState').textContent='Browser storage is unavailable. Download this take before leaving.';}
    }
    async function requestAI(take){
        if(pendingAI.has(take.id))return;
        pendingAI.add(take.id);if(activeTake===take)showAdvice(take);
        try{
            const r=await fetch('/analyze-take',{method:'POST',headers:{'Content-Type':'application/json'},
                body:JSON.stringify({comparison:take.comments,piece:take.piece??'passacaglia',stills:take.stills,hand:take.hand,startBar:take.startBar}),signal:AbortSignal.timeout(85000)});
            const result=await r.json();if(!r.ok)throw Error(result.error);
            take.advice=result.advice;take.model=result.model;delete take.aiError;annotate(take.historyId,'AI',{model:take.model,advice:take.advice});
        }catch(e){take.aiError=e.message||'The AI coach could not finish this review.';}
        finally{pendingAI.delete(take.id);await save(take);if(activeTake?.id===take.id){activeTake=take;showAdvice(take);exportData(take);}}
    }
    function showTake(take){
        if(!take)return;
        activeTake=take;
        const video=el('replay');video.pause();urls.splice(0).forEach(x=>URL.revokeObjectURL(x));
        const url=URL.createObjectURL(take.media);
        const {media}=take;
        urls.push(url);video.src=url;
        const name=(take.title??'Passacaglia')+'-'+new Date(take.id).toISOString().replace(/[:.]/g,'-');
        el('clip').href=url;el('clip').download=name+(media.type.includes('mp4')?'.mp4':'.webm');
        video.hidden=el('clip').hidden=!media.size;
        el('data').download=name+'.json';
        el('review').hidden=false;el('library').value=take.id;
        el('takeInfo').textContent=(take.title??'Passacaglia')+' · '+handName[take.hand]+' · from bar '+take.startBar+' · '+clock(take.seconds)+' · '+take.frames.length+' camera frames'+(take.mediaError?' · '+take.mediaError:'');
        el('comments').replaceChildren(...take.comments.map(text=>{const li=document.createElement('li');li.textContent=text;return li;}));
        showAdvice(take);exportData(take);
    }
    function exportData(take){
        if(urls.length===2)URL.revokeObjectURL(urls.pop());
        const {media,stills,...detail}=take;
        const link=URL.createObjectURL(new Blob([JSON.stringify(detail,null,2)],{type:'application/json'}));
        urls.push(link);el('data').href=link;
    }
    function addTakeOption(id){
        if(![...el('library').options].some(o=>Number(o.value)===id))
            el('library').add(new Option(new Date(id).toLocaleString(),id),0);
    }
    async function loadTake(id){return memoryTakes.get(id)||await takeStore('get',id);}
    el('library').onchange=async e=>{const id=Number(e.target.value),take=await loadTake(id);if(Number(el('library').value)===id)showTake(take);};
    el('retry').onclick=()=>requestAI(activeTake);
    el('record').onclick=async()=>{
        if(transition)return;
        transition=true;el('record').disabled=true;
        try{
            if(!capture){
                pause();el('replay').pause();lockControls(true);
                el('recState').textContent='Starting Camo and MIDI…';
                takeLog.start({mode:'recorded take',label:piece.title,piece:pieceId,barCount:score.bars.length,bar:singleBar(),hand:part,tempo:Math.round(60/quarter)});
                capture=await startTake({onMidi:(pitch,velocity,at)=>{if(velocity)takeLog.event('attack',{pitch,velocity},at);},startBar:singleBar(),hand:part,useAI:el('ai').checked,onStatus:s=>{
                    el('recState').textContent='Recording '+clock(s.seconds)+' · '+s.attacks+' note attacks · '+s.frames+' frames';
                }});
                el('record').textContent='Finish & review';el('record').classList.add('recording');
            }else{
                el('recState').textContent='Finishing the recording…';
                const ended=capture;capture=null;
                const take=await ended.stop();take.comments=reviewTake(score,take);
                take.historyId=takeLog.id;take.piece=pieceId;take.title=piece.title;
                if(take.interrupted)takeLog.event('gap',{reason:'MIDI interruption'});
                takeLog.event('result',{comments:take.comments,next:take.comments.find(x=>x.startsWith('Replay bar'))||take.comments[0],browserTake:take.id});takeLog.end('complete');
                el('recState').textContent='Take complete. Your review is below.';
                await save(take);addTakeOption(take.id);showTake(take);
                el('review').scrollIntoView({behavior:'smooth',block:'start'});if(take.useAI)void requestAI(take);
            }
        }catch(e){takeLog.end('interrupted');el('recState').textContent=e.message;}
        finally{
            if(!capture){lockControls(false);el('record').textContent='Record take';el('record').classList.remove('recording');}
            transition=false;el('record').disabled=false;
        }
    };
    function setPianoStatus(connected){
        const changed=connected!==pianoOnline;pianoOnline=connected;
        el('midi').textContent=connected===null?'Piano service unavailable':connected?'Piano connected':'Piano disconnected';
        el('midi').classList.toggle('online',connected===true);
        if(changed&&exercise)drawStep();
    }
    async function midiState(){
        if(exercise?.current)return;
        try{const r=await fetch('/performance-events');if(!r.ok)throw Error();const m=await r.json();
            if(!exercise?.current)setPianoStatus(m.connected);
        }catch{if(!exercise?.current)setPianoStatus(null);}
    }
    function drawStep(){
        const {bar,steps,index,current,played,matched}=exercise;
        const barNotes=score.bars[bar-1],ink=el('notation');
        el('barInk').setAttribute('href',base+barNotes.system);
        if(ink.complete&&ink.naturalWidth){
            const w=ink.naturalWidth,h=ink.naturalHeight;
            const [lo,hi]=barNotes.edges.map(x=>x*w);
            el('barInk').setAttribute('width',w);el('barInk').setAttribute('height',h);
            el('barStaff').setAttribute('viewBox',[lo,0,hi-lo,h].join(' '));
            const bounds=el('barBounds');bounds.setAttribute('x',lo);bounds.setAttribute('width',hi-lo);bounds.setAttribute('height',h);
            const marker=el('noteCursor');
            marker.style.display=current&&Number.isFinite(current.x)?'':'none';
            if(current){marker.setAttribute('x',current.x*w-8);marker.setAttribute('width',16);marker.setAttribute('height',h);}
        }
        el('barStaff').setAttribute('aria-label','Bar '+bar+(current?', step '+(index+1):''));
        el('hearStep').disabled=el('advanceStep').disabled=!current;
        el('stepCount').textContent=!steps.length?'Bar '+bar+' · rest':current?'Bar '+bar+' · Step '+(index+1)+' of '+steps.length:'Bar '+bar+' complete';
        let cue;
        if(!steps.length)cue=handName[part]+' rests for this bar. Choose another bar or hand.';
        else if(!current)cue=played===steps.length?'You played every step. Repeat this bar whenever you’re ready.':
            played+' of '+steps.length+' steps played on the piano. Choose Repeat bar to try again.';
        else if(pianoOnline===null)cue='Waiting for the local piano service. This step will resume when it responds.';
        else if(!pianoOnline)cue='Connect your piano to advance by playing, or choose Next step to move by hand.';
        else{
            const remaining=current.pitches.filter(p=>!matched.has(p));
            cue='Play '+remaining.map(p=>barNotes.names?.[p]??noteName(p)).join(' and ')+'.';
            if(remaining.length>1)cue+=' You can play these together or one key at a time.';
        }
        if(el('stepCue').textContent!==cue)el('stepCue').textContent=cue;
    }
    el('notation').addEventListener('load',()=>{if(exercise)drawStep();});
    const autoContinue=el('autoContinue');
    const continueSetting='passacaglia.autoContinue';
    try{autoContinue.checked=localStorage.getItem(continueSetting)==='on';}catch{}

    function selectPracticeBar(bar,lastAttack){
        // A resting hand has no new attacks to wait for in this measure.
        while(autoContinue.checked&&bar<score.bars.length&&part!=='both'&&!score.onsets.some(s=>s.bar===bar&&s[part].length))bar++;
        exercise=barExercise(score,bar,part,lastAttack);
        barLog.start({mode:'one bar',label:piece.title,piece:pieceId,barCount:score.bars.length,bar,hand:part,total:exercise.steps.length,
            targets:exercise.steps.map(s=>({beat:s.beat,pitches:s.pitches,hands:sides.flatMap(side=>{
                const e=sideEvent(side,s.beat);
                return e?[{side,notes:e.notes,fingers:e.notes.map(p=>e.pose.slots.indexOf(p)+1),hold:e.beat<s.beat,held:e.notes.filter(p=>e.beat<s.beat||(e.attacked&&!e.attacked.includes(p)))}]:[];
            })}))});
        el('barPick').value=bar;
        history.replaceState(null,'','#one-bar/'+bar+'/'+part);
    }
    function moveToStep(lastAttack){
        if(!exercise.current)barLog.end('complete',noteTime(lastAttack));
        if(autoContinue.checked&&!exercise.current&&exercise.bar<score.bars.length)
            selectPracticeBar(exercise.bar+1,lastAttack);
        beat=exercise.current?.beat??exercise.steps.at(-1)?.beat??score.barStarts[exercise.bar-1];
        paint(true);
    }
    async function listenForStep(){
        const token=++listener;
        let cursor=null,online=false;
        const active=()=>token===listener&&exercise?.current&&!document.hidden;
        while(active()){
            let m;
            try{
                const endpoint=cursor===null?'/performance-events':'/performance-events?after='+cursor;
                const r=await fetch(endpoint,{cache:'no-store',signal:AbortSignal.timeout(2200)});
                if(!r.ok)throw Error();
                m=await r.json();
            }catch{
                if(!active())return;
                // Retry from the last acknowledged event, including any unfinished chord.
                setPianoStatus(null);
                await new Promise(resolve=>setTimeout(resolve,350));
                continue;
            }
            if(!active())return;
            syncClock(m);setPianoStatus(m.connected);
            const continuous=online&&m.connected&&cursor!==null&&m.seq>=cursor&&
                (!m.events.length||m.events[0][0]===cursor+1);
            if(continuous){
                for(const [,pitch,velocity,time] of m.events){
                    const step=exercise.current;
                    if(!velocity||!step)continue;
                    const index=exercise.index;
                    const accepted=exercise.press(pitch,time);
                    const kind=accepted?(exercise.index!==index?'hit':'partial'):(step.pitches.includes(pitch)?'ignored':'wrong');
                    barLog.event(kind,{step:index,beat:step.beat,target:step.pitches,pitch,velocity},noteTime(time));
                    if(accepted)moveToStep(time);
                }
            }else{if(cursor!==null&&online)barLog.event('gap',{reason:'MIDI disconnected or restarted'});exercise.matched.clear();drawStep();}
            cursor=m.seq;online=m.connected;
            if(active())await new Promise(resolve=>setTimeout(resolve,online?65:650));
        }
    }
    function beginBar(bar,hand){
        pause();el('replay').pause();part=hand;
        selectPracticeBar(bar);
        el('mode').value='bar';el('part').value=part;
        el('lessonTitle').textContent='One-bar practice';document.body.classList.add('one-bar');
        moveToStep();listenForStep();
    }
    function fullPiece(){
        barLog.end('left exercise');
        const bar=exercise?.bar??singleBar();listener++;exercise=null;piano?.silence();
        el('mode').value='piece';el('lessonTitle').textContent='Performance';document.body.classList.remove('one-bar');
        beat=score.barStarts[bar-1];history.replaceState(null,'',location.pathname);paint(true);midiState();
    }
    function readMode(){
        const m=location.hash.match(/^#one-bar(?:\/(\d+)(?:\/(left|right|both))?)?$/);
        if(m&&!capture&&!transition)beginBar(Math.min(score.bars.length,Math.max(1,Number(m[1])||1)),m[2]||part);
        else if(exercise)fullPiece();
    }
    for(let bar=1;bar<=score.bars.length;bar++)el('barPick').add(new Option('Bar '+bar,bar));
    el('mode').onchange=()=>el('mode').value==='bar'?beginBar(singleBar(),part):fullPiece();
    el('barPick').onchange=()=>beginBar(Number(el('barPick').value),part);
    el('repeatBar').onclick=()=>beginBar(exercise.bar,part);
    autoContinue.onchange=()=>{
        try{localStorage.setItem(continueSetting,autoContinue.checked?'on':'off');}catch{}
        if(autoContinue.checked&&exercise&&!exercise.current&&exercise.bar<score.bars.length){
            moveToStep();listenForStep();
        }
    };
    el('advanceStep').onclick=()=>{barLog.event('skip',{step:exercise.index,target:exercise.current.pitches});exercise.skip();moveToStep();listenForStep();};
    el('hearStep').onclick=async()=>{
        const step=exercise?.current;if(!step)return;
        barLog.event('hear',{step:exercise.index,target:step.pitches});
        try{
            await audioReady();if(step!==exercise?.current)return;
            piano.silence();for(const p of step.pitches)piano.press(p,80,ctx.currentTime+.02,.65);
        }catch{el('stepCue').textContent='The browser could not play the sound. The highlighted keys show what to play.';}
    };
    window.addEventListener('hashchange',readMode);
    async function updateAdvice(){
        try{const r=await fetch('/history-data');if(!r.ok)return;
            const d=await r.json(),a=d.advice;
            if(a&&a.label===piece.title){const target=a.label+(a.bar?' · bar '+a.bar:'');el('practiceAdvice').textContent=target+' · '+a.level+'. '+a.note;}
        }catch{}
    }
    let adviceTimer;
    window.addEventListener('practice-saved',()=>{clearTimeout(adviceTimer);adviceTimer=setTimeout(updateAdvice,500);});
    updateAdvice();
    document.addEventListener('visibilitychange',()=>{if(exercise){if(document.hidden&&barLog.n)barLog.event('gap',{reason:'tab hidden'});exercise.matched.clear();drawStep();listenForStep();}});
    async function preview(){
        if(previewing||!el('setup').open||document.hidden)return;
        previewing=true;
        try{
            const r=await fetch('/observation');if(!r.ok)throw Error();
            const obs=await r.json(),ok=obs.age!==null&&obs.age<1.5&&obs.image;
            el('preview').hidden=!ok;if(ok)el('preview').src='data:image/jpeg;base64,'+obs.image;
            el('cameraState').textContent=ok?'Live Camo framing':'Waiting for fresh Camo video.';
        }catch{el('preview').hidden=true;el('cameraState').textContent='Camo preview unavailable.';}
        finally{previewing=false;}
    }
    el('setup').ontoggle=preview;setInterval(preview,450);
    window.addEventListener('beforeunload',e=>{if(capture||transition){e.preventDefault();e.returnValue='';}});
    el('play').disabled=el('record').disabled=false;paint(true);readMode();
    midiState();setInterval(midiState,4000);
    try{const ids=await takeStore('getAllKeys');let latest;
        for(const id of ids){const take=await loadTake(id);if((take?.piece??'passacaglia')===pieceId){addTakeOption(id);latest=take;}}
        if(latest&&!activeTake)showTake(latest);}catch{/* Downloads remain available without a database. */}
}
init().catch(e=>{el('modelState').textContent=e.message;el('recState').textContent='Reload the page to try again.';});
