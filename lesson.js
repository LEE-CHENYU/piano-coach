import {enableAlignment} from "./alignment.js";
import {placement,renderPlacement,roots as score,fingers} from './fingering.js';
import {startScene} from './scene.js';
import {PracticeLog,syncClock,noteTime} from './practice-log.js';
const journal=new PracticeLog();
let refreshCamera=()=>{};
const $ = id => document.getElementById(id);
const pitches=[60,62,64,65,67,69,71,72], names=['C4','D4','E4','F4','G4','A4','B4','C5'];
let mode='idle', step=0, played=[], cursor=null, timer, audio, overhead=false;
const count=()=>Number($('length').value);
startScene(() => {
 const i=Math.min(step,count()-1);
 return {overhead, guiding:mode!=='assess' && mode!=='result',start:placement(score,i).start,target:score[i]};
});
function show(){
 refreshCamera();
 renderPlacement($('placement'), score, Math.min(step,count()-1),mode!=='assess'&&mode!=='result');
 $('strip').replaceChildren(...score.slice(0,count()).map((key,i)=>{const span=document.createElement('span');span.textContent=key;
 if(mode!=='assess'&&mode!=='result')span.className=i===step?'current':i<step?'past':'';return span}));
 const i=Math.min(step,count()-1),key=score[i];
 $('cue').textContent=mode==='assess'?'Play the sequence once, then finish.':mode==='result'?'Take complete':
 'Key '+key+' · '+names[key-1]+' · right '+fingers[placement(score,i).finger];
 for(const id of ['assess','learn','demo','length'])$(id).disabled=['assess','learn','demo'].includes(mode);
 $('stop').hidden=!['assess','learn','demo'].includes(mode);
}
function edits(a,b){
 let row=Array.from({length:b.length+1},(_,j)=>j);
 a.forEach((x,i)=>{let next=[i+1];b.forEach((y,j)=>next.push(Math.min(row[j+1]+1,next[j]+1,row[j]+(x!==y))));row=next});return row[b.length];
}
function finish(){
 clearTimeout(timer);
 if(mode==='assess'){
  const target=score.slice(0,count()).map(k=>pitches[k-1]),n=edits(target,played);
  $('feedback').textContent=played.length?(n===0?'All pitches in order.':n+' pitch edit(s) from the target.')+' Played keys: '+played.map(n=>pitches.includes(n)?pitches.indexOf(n)+1:'outside 1–8').join(' → '):'No notes received.';
 }else if(mode==='learn')$('feedback').textContent=step+' of '+count()+' targets played.';
 else $('feedback').textContent='Demo finished.';
 if(mode==='learn'||mode==='assess'){journal.event('result',{comments:[$('feedback').textContent]});journal.end(step===count()||mode==='assess'?'complete':'finished early');}
 mode='result';show();
}
function consume(note,vel,t){
 if(mode==='learn'||mode==='assess'){
  const i=mode==='learn'?step:played.length,target=i<count()?[pitches[score[i]-1]]:[];
  journal.event(target.includes(note)?'hit':'wrong',{step:i,target,pitch:note,velocity:vel,beat:i},noteTime(t));
 }
 if(mode==='assess'){played.push(note);$('feedback').textContent=played.length+' notes received.'}
 if(mode==='learn'){
  if(note===pitches[score[step]-1]){step++;if(step===count())return finish();
   $('feedback').textContent=placement(score,step).start!==placement(score,step-1).start?'Shift your thumb to key '+placement(score,step).start+'.':'Keep the same hand position.';show();}
  else $('feedback').textContent='Try key '+score[step]+' again.';
 }
}
function sound(note){
 const osc=audio.createOscillator(),gain=audio.createGain(),now=audio.currentTime;
 osc.type='triangle';osc.frequency.value=440*2**((note-69)/12);gain.gain.setValueAtTime(.001,now);
 gain.gain.exponentialRampToValueAtTime(.16,now+.015);gain.gain.exponentialRampToValueAtTime(.001,now+.55);
 osc.connect(gain).connect(audio.destination);osc.start();osc.stop(now+.57);
}
async function start(m){
 if(m==='assess'||m==='learn'){const s=await (await fetch('/events')).json();cursor=s.seq;syncClock(s);journal.start({mode:'root '+m,label:'Passacaglia chord roots',hand:'right',total:count(),targets:score.slice(0,count()).map(k=>[pitches[k-1]])});}
 mode=m;step=0;played=[];$('feedback').textContent=m==='learn'?'Play the blue key.':m==='assess'?'Listening.':'Listen and follow the blue key.';show();
 if(m==='demo'){
  audio??=new AudioContext();await audio.resume();
  function tick(){if(mode!=='demo')return;if(step===count())return finish();show();sound(pitches[score[step]-1]);
   timer=setTimeout(()=>{step++;tick()},60000/Number($('tempo').value))}tick();
 }
}
for(const id of ['assess','learn','demo'])$(id).onclick=()=>start(id).catch(()=>{$('feedback').textContent='Could not start. Check the connection and try again.'});
$('stop').onclick=finish;$('length').onchange=()=>{step=0;mode='idle';$('feedback').textContent='';show()};
$('angles').onclick=()=>{overhead=!overhead;$('angles').textContent=overhead?'View from player seat':'View from above'};
async function poll(){
 try{const s=await(await fetch('/events')).json();syncClock(s);if(cursor!==null&&s.seq>=cursor)for(const [id,note,vel,t] of s.events){if(id>cursor)consume(note,vel,t)}
 cursor=s.seq;$('midi').className=s.connected===false?'':'online';
 $('midi').textContent=s.connected===false?'Waiting for Alesis MIDI':'Alesis Recital Pro · MIDI connected';
 }catch{$('midi').className='';$('midi').textContent='MIDI service unavailable'}finally{setTimeout(poll,120)}
}
refreshCamera=enableAlignment(document.querySelector('details'),()=>mode==='assess'||mode==='result'?null:placement(score,step));
show();poll();
