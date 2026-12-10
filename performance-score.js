import {pianoX} from './scene.js';
export const noteName=p=>['C','C♯','D','E♭','E','F','F♯','G','G♯','A','B♭','B'][p%12]+(Math.floor(p/12)-1);
export const sections=['Introduction','Theme','Answer','Theme · octave up','Answer · octave up','Variation I','Variation II','Theme returns','Answer returns','Coda'];
export const starts=[1,3,11,19,27,35,43,51,59,67];

function placeGroup(events,left,suggested){
    const pitches=[...new Set(events.flatMap(e=>e.notes))].sort((a,b)=>a-b);
    const low=pitches[0],high=pitches.at(-1);
    if(events.length>1 && (pitches.length>5 || pianoX(high)-pianoX(low)>8)){
        const split=Math.max(1,Math.floor(events.length/2));
        placeGroup(events.slice(0,split),left);placeGroup(events.slice(split),left);return;
    }
    const span=pianoX(high)-pianoX(low);
    const fingers=pitches.map((p,i)=>{
        if(suggested)return left?5-suggested[i]:suggested[i]-1;
        if(pitches.length===1)return left?0:4;
        const available=Math.max(pitches.length-1,Math.min(4,Math.round(span)));
        return Math.round(i*available/(pitches.length-1));
    });
    const slots=Array(5);
    pitches.forEach((p,i)=>slots[fingers[i]]=p);
    for(let f=0;f<5;f++){
        if(slots[f]!==undefined)continue;
        const next=fingers.findIndex(n=>n>f),prev=next===-1?fingers.length-1:next-1;
        const x=prev<0?pianoX(low)+f-fingers[0]:next<0?pianoX(high)+f-fingers.at(-1):
            pianoX(pitches[prev])+(f-fingers[prev])*(pianoX(pitches[next])-pianoX(pitches[prev]))/(fingers[next]-fingers[prev]);
        let near=low-9;
        for(let p=low-8;p<=high+9;p++)if(Math.abs(pianoX(p)-x)<Math.abs(pianoX(near)-x))near=p;
        slots[f]=near;
    }
    if(left)slots.reverse();
    const center=(pianoX(slots[0])+pianoX(slots[4]))/2;
    for(const e of events)e.pose={slots,center,pressed:e.notes.map(p=>slots.indexOf(p))};
}
export function makeScore(bars){
    if(!Array.isArray(bars))return writtenScore(bars);
    const parts={left:[],right:[]},onsets=new Map();
    bars.forEach((bar,b)=>{
        for(const side of ['left','right']){
            const notes=bar[side];
            const durations=notes.length===8?Array(8).fill(.5):notes.length===5?[1,.5,.5,1.5,.5]:[4];
            let beat=b*4;
            const group=notes.map((chord,i)=>{
                const e={beat,length:durations[i],notes:chord,bar:b+1,side};
                if(!onsets.has(beat))onsets.set(beat,{beat,bar:b+1,left:[],right:[]});
                onsets.get(beat)[side]=chord;beat+=e.length;return e;
            });
            if(!group.length)continue;
            if(side==='left'&&group.length===8){placeGroup(group.slice(0,1),true);placeGroup(group.slice(1),true);}
            else placeGroup(group,side==='left');
            parts[side].push(...group);
        }
    });
    return {bars,parts,barStarts:bars.map((_,i)=>i*4),onsets:[...onsets.values()].sort((a,b)=>a.beat-b.beat),beats:bars.length*4};
}
// Decode independent voices in integer ticks so coincident triplets and tied notes stay aligned.
function writtenScore({ppq,bars}){
    const barStarts=[],parts={left:[],right:[]},sounds=[],onsets=new Map();
    let total=0;
    for(const bar of bars){barStarts.push(total/ppq);total+=bar.length;}
    for(const side of ['left','right']){
        const intervals=[],ties=new Map();
        for(const [i,bar] of bars.entries()){
            const start=Math.round(barStarts[i]*ppq);
            for(const [offset,length,pitch,tie] of bar[side]){
                const at=start+offset,previous=ties.get(pitch);
                if((tie==='0'||tie==='-1')&&previous?.end===at){
                    previous.end+=length;
                    if(tie==='-1')ties.delete(pitch);
                    continue;
                }
                const n={at,end:at+length,pitch,bar:i+1};
                intervals.push(n);
                if(tie==='1'||tie==='0')ties.set(pitch,n);
                const attack=onsets.get(at)??{beat:at/ppq,bar:i+1,left:[],right:[]};
                if(!attack[side].includes(pitch))attack[side].push(pitch);
                onsets.set(at,attack);
            }
        }
        const changes=new Map();
        for(const n of intervals){
            sounds.push({beat:n.at/ppq,length:(n.end-n.at)/ppq,side,notes:[n.pitch]});
            for(const tick of [n.at,n.end])if(!changes.has(tick))changes.set(tick,{on:[],off:[]});
            changes.get(n.at).on.push(n);changes.get(n.end).off.push(n);
        }
        const ticks=[...changes.keys()].sort((a,b)=>a-b),held=new Set();
        for(let i=0;i<ticks.length-1;i++){
            const t=ticks[i],{on,off}=changes.get(t);
            off.forEach(n=>held.delete(n));on.forEach(n=>held.add(n));
            if(!held.size)continue;
            const notes=[...new Set([...held].map(n=>n.pitch))].sort((a,b)=>a-b);
            const e={beat:t/ppq,length:(ticks[i+1]-t)/ppq,side,notes,attacked:on.map(n=>n.pitch)};
            parts[side].push(e);
        }
        // Phrase-sized groups keep the same keys under the same fingers where reach allows.
        let index=0;
        for(let i=0;i<bars.length;i++){
            const begin=index,end=barStarts[i+1]??total/ppq;
            while(index<parts[side].length&&parts[side][index].beat<end)index++;
            if(index>begin){
                const phrase=parts[side].slice(begin,index);
                placeGroup(phrase,side==='left');
                for(const e of phrase){
                    const hint=bars[i].fingers?.[side]?.[e.notes.join(',')];
                    if(hint)placeGroup([e],side==='left',hint);
                }
            }
        }
    }
    return {bars,barStarts,parts,sounds,onsets:[...onsets.values()].sort((a,b)=>a.beat-b.beat),beats:total/ppq};
}

export function barAt(score,beat){
    let lo=0,hi=score.barStarts.length;
    while(lo+1<hi){const mid=(lo+hi)>>1;if(score.barStarts[mid]<=beat)lo=mid;else hi=mid;}
    return lo+1;
}

export function eventAt(list,beat){
    let lo=0,hi=list.length;
    while(lo<hi){const mid=(lo+hi)>>1;if(list[mid].beat<=beat)lo=mid+1;else hi=mid;}
    const e=list[lo-1];return e && beat<e.beat+e.length?e:null;
}
// Quarter-note units of elapsed score time, including the written final ritardando.
export function timeMap(beats){
    const marks=[0];
    for(let b=0;b<beats;b+=.5)marks.push(marks.at(-1)+.5/(1-.25*Math.max(0,(b-(beats-12))/12)));
    const at=beat=>{const n=Math.min(marks.length-2,Math.max(0,Math.floor(2*beat)));return marks[n]+(marks[n+1]-marks[n])*(2*beat-n);};
    const inverse=t=>{let lo=0,hi=marks.length-1;while(lo+1<hi){const m=(lo+hi)>>1;if(marks[m]<=t)lo=m;else hi=m;}return Math.min(beats,(lo+(t-marks[lo])/(marks[lo+1]-marks[lo]))/2);};
    return {at,inverse};
}

// A held note remains visible in the hand model. Only new attacks belong to the exercise target.
export function barExercise(score,bar,part,lastAdvance=-Infinity){
    const steps=score.onsets.filter(s=>s.bar===bar).map((s,i)=>({
        beat:s.beat,x:score.bars[bar-1].noteX?.[i],
        pitches:[...new Set(part==='both'?[...s.left,...s.right]:s[part])]
    })).filter(s=>s.pitches.length);
    let index=0,played=0;
    const matched=new Set();
    function advance(){index++;matched.clear();}
    return {bar,steps,matched,get index(){return index;},get played(){return played;},
        get current(){return steps[index];},
        skip(){if(steps[index])advance();},
        press(pitch,time){
            const target=steps[index];
            if(!target || time-lastAdvance<.045 || !target.pitches.includes(pitch) || matched.has(pitch))return false;
            matched.add(pitch);
            if(matched.size===target.pitches.length){played++;lastAdvance=time;advance();}
            return true;
        }
    };
}
