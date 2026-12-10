import {makePiano} from './take-recorder.js';
import {PracticeLog, syncClock, noteTime} from './practice-log.js';
import {readChords, balances, chordSpacing} from './voicing-score.js';

const $ = id=>document.getElementById(id);
const log = new PracticeLog();
const week = 7*24*60*60*1000;
const labels = {melody:'melody-led',bass:'bass-led'};
const status = message=>{ $('status').textContent=message; };
const show = (id,visible)=>{ $(id).hidden=!visible; };
const wait = ms=>new Promise(resolve=>setTimeout(resolve,ms));
let phase='melody', connected=false, busy=false, capture=null, reference=null, recreation=null;
let pair=[], order=[], heard=false, audio=null, generation=0;
let activeSound=null;

function controls() {
    const recording=['melody','bass','recall'].includes(phase);
    show('record',recording&&!capture);
    $('record').disabled=busy||!connected;
    show('cancel',!!capture);
    show('leave-recall',phase==='recall'&&!capture&&!busy);
    show('placement',recording);
    show('count-help',recording);
    show('listen',phase==='blind'||phase==='review');
    show('reveal',phase==='review');
    show('comparison',phase==='compared');
    for (const id of ['pick-a','pick-b']) {
        show(id,phase==='blind');
        $(id).disabled=busy||!heard;
    }
    for (const id of ['recall','hear-ref']) {
        show(id,!!reference);
        $(id).disabled=busy||!!capture||(!['melody','review','compared'].includes(phase))||(id==='recall'&&!connected);
    }
    for (const id of ['save-a','save-b','again','back','compare','replay']) $(id).disabled=busy;
    const titles={melody:'Bring out the melody',bass:'Let the bass lead',blind:'Listen to your pair',
        review:'Review your pair',recall:'Recreate your saved version',compared:'Compare your balance'};
    const prompts={melody:'Let the high F sing above both chords. Play the other notes gently.',
        bass:'Give the low D in your left hand more weight. Keep the same right-hand shape and tempo.',
        recall:'Play the balance you remember, using the same two chords and tempo.'};
    $('task').textContent=titles[phase];
    $('instruction').textContent=prompts[phase]||'';
    $('record').textContent=phase==='recall'?'Record recreation':'Record '+labels[phase]+' take';
}

async function json(url, options={}) {
    const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(2400),...options});
    if (!response.ok) throw Error('Piano Coach could not reach its local service.');
    return response.json();
}
async function unlock() {
    audio ??= new AudioContext();
    await audio.resume();
    return audio;
}
function sound() {
    const output=audio.createGain();
    output.connect(audio.destination);
    activeSound=output;
    return output;
}
function stopSound() {
    if (activeSound) activeSound.disconnect();
    activeSound=null;
}
function click(output,t,accent) {
    const osc=audio.createOscillator(),gain=audio.createGain();
    osc.frequency.value=accent?1000:650;
    gain.gain.setValueAtTime(.08,t);
    gain.gain.exponentialRampToValueAtTime(.0001,t+.065);
    osc.connect(gain).connect(output);
    osc.onended=()=>{osc.disconnect();gain.disconnect();};
    osc.start(t);osc.stop(t+.07);
}
async function listen(clips,names) {
    if (busy) return;
    const token=++generation;
    busy=true;controls();
    try {
        await unlock();
        if (token!==generation) return;
        const synth=makePiano(audio,sound());
        for (let i=0;i<clips.length;i++) {
            status('Playing '+names[i]+'…');
            const at=audio.currentTime+.06;
            for (const [pitch,velocity,t,held] of clips[i]) synth.press(pitch,velocity,at+t,held);
            const length=Math.max(...clips[i].map(n=>n[2]+n[3]));
            await wait((length+.32)*1000);
            if (token!==generation) return;
        }
        return true;
    } catch {
        status('Playback was interrupted. Try listening again.');
        return false;
    } finally {
        if (token===generation) {stopSound();busy=false;controls();}
    }
}
async function listenPair() {
    const done=await listen(order.map(i=>pair[i].notes),['A','B']);
    if (done) {
        heard=true;status(phase==='blind'?'Choose the take where you hear the melody lead.':'Choose the version you want to keep.');
        controls();
    }
}
function showReference() {
    if (!reference) return;
    const due=new Date(reference.savedAt+week);
    const when=Date.now()>=due.getTime()?'Your one-week recreation is due.':'Revisit on '+due.toLocaleDateString(undefined,{month:'long',day:'numeric'})+'.';
    $('reference').textContent='Saved '+labels[reference.intent]+' take. '+when;
    controls();
}
function endAttempt(reason) {
    if (capture && reason==='interrupted') log.event('gap',{reason:'signal interrupted'});
    log.end(reason);capture=null;stopSound();controls();
}
function cancel(message='Take cancelled. Start again when ready.') {
    ++generation;busy=false;endAttempt('interrupted');status(message);
}

async function record() {
    if (busy||capture) return;
    const token=++generation;
    busy=true;controls();
    try {
        await unlock();
        const state=await json('/performance-events');
        if (token!==generation) return;
        if (!state.connected) throw Error('Connect the USB MIDI piano, then start again.');
        syncClock(state);
        const cue=state.now+2.16;
        capture={after:state.seq,cue,end:cue+4.0,events:[]};
        log.start({piece:'sarabande',label:'Sarabande · Play it two ways',mode:'voicing',bar:1,hand:'both',tempo:60,intent:phase});
        const output=sound(),at=audio.currentTime+.16;
        for (const seconds of [0,1,2,2+chordSpacing]) click(output,at+seconds,seconds>=2);
        busy=false;controls();status('Count in…');
        while (token===generation) {
            await wait(70);
            if (token!==generation) return;
            const block=await json('/performance-events?after='+capture.after);
            if (token!==generation) return;
            if (!block.connected || block.seq<capture.after || block.seq-capture.after!==block.events.length)
                throw Error('The MIDI connection was interrupted. Reconnect and repeat this take.');
            capture.after=block.seq;
            for (const event of block.events) {
                const [,pitch,velocity,t]=event;
                if (t<cue-.4 || t>capture.end) continue;
                capture.events.push(event);
                if (velocity) log.event('attack',{pitch,velocity},noteTime(t));
            }
            if (block.now>=capture.end) break;
            status(block.now<cue-.12?'Count in…':block.now<cue+chordSpacing-.12?'Play the first chord.':'Play the second chord, then release.');
        }
        if (token!==generation) return;
        let notes;
        try {notes=readChords(capture.events,capture.end);}
        catch (err) {endAttempt('retry');status(err.message);return;}
        const take={id:log.id,intent:phase,notes};
        const result={intent:phase,balances:balances(notes)};
        if (phase==='recall') Object.assign(result,{referenceId:reference.id,daysSince:(Date.now()-reference.savedAt)/86400000});
        log.event('result',result);
        endAttempt('complete');
        if (phase==='recall') {
            recreation=take;phase='compared';
            const saved=balances(reference.notes);
            const parts=balances(notes).map((b,i)=>'Chord '+(i+1)+': '+contrast(saved[i].lead)+' in the reference, '+contrast(b.lead)+' today.');
            $('difference').textContent=(result.daysSince>=7?'One-week recreation. ':'Early practice recreation. ')+parts.join(' ');
            status('Listen to both and decide how close the balance feels.');
        } else if (phase==='melody') {
            pair=[take];phase='bass';status('First take captured. Now record the bass-led version.');
        } else {
            pair.push(take);
            order=crypto.getRandomValues(new Uint8Array(1))[0]%2?[0,1]:[1,0];
            heard=false;phase='blind';controls();await listenPair();
        }
    } catch (err) {
        if (token===generation) {busy=false;endAttempt('interrupted');status(err.message);}
    } finally {
        if (token===generation) busy=false;
        controls();
    }
}
function contrast(lead) {
    if (lead===0) return 'F and bass D equal';
    return (lead>0?'F':'bass D')+' stronger by '+Math.abs(lead);
}
function choose(index) {
    if (phase!=='blind'||busy||!heard) return;
    phase='review';
    const intended=order.indexOf(0);
    $('answer').textContent='You heard '+('AB'[index])+' as melody-led. '+('AB'[intended])+' was the take where you aimed to bring out the high F.';
    const box=$('balances');box.replaceChildren();
    order.forEach((takeIndex,slot)=>{
        const take=pair[takeIndex],line=document.createElement('p'),heading=document.createElement('strong');
        heading.textContent='Take '+('AB'[slot])+' · '+labels[take.intent];
        line.append(heading);
        for (const [i,b] of balances(take.notes).entries()) {
            const row=document.createElement('span');
            row.textContent='Chord '+(i+1)+' · F4 '+b.top+' · bass D '+b.bass+' · inner A and D '+b.inner.join(', ');
            line.append(row,document.createElement('br'));
        }
        box.append(line);
    });
    log.start({piece:'sarabande',label:'Sarabande · Listening choice',mode:'voicing listening',hand:'both',bar:1});
    log.event('result',{order:order.map(i=>pair[i].id),melodyChoice:index,melodyIntent:intended});log.end('complete');
    status('Choose the version you want to play again next week.');controls();
}
async function save(slot) {
    if (busy||phase!=='review') return;
    busy=true;controls();
    try {
        reference=await json('/voicing-reference',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(pair[order[slot]])});
        showReference();status('Reference saved on this Mac.');
    } catch {status('Your reference could not be saved. Try again.');}
    finally {busy=false;controls();}
}
function reset() {
    phase='melody';pair=[];order=[];heard=false;recreation=null;
    status(connected?'Ready for your first take.':'Connect your USB MIDI piano to record.');controls();
}
$('record').onclick=record;
$('cancel').onclick=()=>cancel();
$('pick-a').onclick=()=>choose(0);$('pick-b').onclick=()=>choose(1);
$('save-a').onclick=()=>save(0);$('save-b').onclick=()=>save(1);
$('leave-recall').onclick=reset;
$('replay').onclick=listenPair;$('back').onclick=$('again').onclick=reset;
$('recall').onclick=()=>{phase='recall';status('Play from memory before listening to the reference.');controls();};
$('hear-ref').onclick=async()=>{if (await listen([reference.notes],['your saved reference'])) status('Reference playback finished.');};
$('compare').onclick=async()=>{if (await listen([reference.notes,recreation.notes],['your reference','your recreation'])) status('Comparison finished.');};
async function device() {
    if (capture||busy) return;
    let online=false;
    try {online=(await json('/performance-events')).connected;} catch {}
    if (capture||busy) return;
    if (online!==connected||$('status').textContent==='Checking the piano…') {
        connected=online;
        status(online?'Piano connected.':'Connect your USB MIDI piano to record.');
        controls();
    }
}
document.addEventListener('visibilitychange',()=>{
    if (document.hidden&&(capture||busy)) cancel('Session interrupted. Resume when ready.');
});
window.addEventListener('pagehide',()=>{if (capture) cancel();});
controls();device();setInterval(device,1800);
json('/voicing-reference').then(value=>{reference=value;showReference();}).catch(()=>{ $('reference').textContent='Could not load your saved reference. Reload to try again.';});
