import {noteName} from './performance-score.js';

function attacks(events){
    const groups=[];
    for(const [,note,velocity,t] of events){
        if(!velocity)continue;
        let g=groups.at(-1);
        if(!g || t-g.t>.055 || g.notes.includes(note)){g={t,notes:[]};groups.push(g);}
        g.notes.push(note);
    }
    return groups;
}
function median(values){
    const sorted=values.slice().sort((a,b)=>a-b),i=Math.floor(sorted.length/2);
    return sorted.length%2?sorted[i]:(sorted[i-1]+sorted[i])/2;
}
export function reviewTake(score,{events,frames,startBar,hand,interrupted}){
    const played=attacks(events);
    const expected=score.onsets.filter(e=>e.bar>=startBar).map(e=>({...e,notes:hand==='both'?[...new Set([...e.left,...e.right])]:e[hand]})).filter(e=>e.notes.length);
    const total=played.reduce((n,g)=>n+g.notes.length,0);
    const comments=[];
    if(!total)comments.push('No MIDI notes were captured. Check the Alesis connection and play a note before finishing.');
    if(interrupted)comments.push('The MIDI stream had a gap. Pitch and timing totals are incomplete.');
    if(total && !interrupted){
        // Align the take to the prefix actually attempted. An unfinished piece has no penalty for its untouched tail.
        const w=expected.length+1;
        let old=new Float64Array(w);
        for(let j=1;j<w;j++)old[j]=old[j-1]+expected[j-1].notes.length;
        const trace=new Uint8Array((played.length+1)*w);
        for(let i=1;i<=played.length;i++){
            const row=new Float64Array(w),g=played[i-1];row[0]=old[0]+g.notes.length;
            for(let j=1;j<w;j++){
                const want=expected[j-1].notes,common=want.filter(p=>g.notes.includes(p)).length;
                const pair=old[j-1]+Math.max(want.length,g.notes.length)-common;
                const extra=old[j]+g.notes.length,skip=row[j-1]+want.length;
                const best=Math.min(pair,extra,skip);row[j]=best;
                trace[i*w+j]=best===pair?0:best===extra?1:2;
            }
            old=row;
        }
        let end=0;for(let j=1;j<w;j++)if(old[j]<old[end] || (old[j]===old[end] && Math.abs(j-played.length)<Math.abs(end-played.length)))end=j;
        let i=played.length,j=end,match=0,extra=0,miss=0;const repairs=new Map(),timing=[];
        while(i||j){
            const op=!j?1:!i?2:trace[i*w+j];
            const want=j?expected[j-1]:expected[0],g=played[i-1];
            let missing=[],added=[];
            if(op===0){
                missing=want.notes.filter(p=>!g.notes.includes(p));added=g.notes.filter(p=>!want.notes.includes(p));
                match+=want.notes.length-missing.length;
                if(!missing.length&&!added.length)timing.push([want.beat,g.t]);
                i--;j--;
            }else if(op===1){added=g.notes;i--;}else{missing=want.notes;j--;}
            extra+=added.length;miss+=missing.length;
            if(missing.length||added.length){
                const entry=repairs.get(want.bar)||{count:0};entry.count+=missing.length+added.length;
                entry.notes=missing.length?missing:added;entry.missed=Boolean(missing.length);repairs.set(want.bar,entry);
            }
        }
        comments.push(match+' matching pitches, '+miss+' missed, '+extra+' extra. Compared from bar '+startBar+' through bar '+(expected[end-1]?.bar??startBar)+'.');
        const repair=[...repairs].sort((a,b)=>b[1].count-a[1].count||a[0]-b[0])[0];
        if(repair)comments.push('Replay bar '+repair[0]+' slowly. '+(repair[1].missed?'Listen for ':'Check the extra ')+repair[1].notes.map(noteName).join(' and ')+'.');
        timing.reverse();
        const spacings=timing.slice(1).map(([beat,t],k)=>(t-timing[k][1])/(beat-timing[k][0])).filter(x=>x>0);
        if(spacings.length>=3){
            const pulse=median(spacings),variation=median(spacings.map(x=>Math.abs(x/pulse-1)));
            comments.push('Your median pulse was '+Math.round(60/pulse)+' BPM across the matched notes. '+(variation>.22?'Try counting the eighth notes evenly through the next hand shift.':'The spacing between matched notes was generally even.'));
        }
    }
    if(!frames.length)comments.push('No fresh Camo frames reached this take. Reconnect the camera for a hand review.');
    else if(total){
        let k=0,readable=0,flat=0,previous=-Infinity;
        for(const g of played){
            while(k<frames.length && frames[k].t<=g.t)k++;
            const win=frames.slice(Math.max(0,k-3),k);
            if(win.length===3 && win[0].t>previous && g.t-win[0].t<=.25 && win.every(f=>f.clear)){
                readable++;if(win.every(f=>f.straight))flat++;
            }
            previous=g.t;
        }
        comments.push('The camera showed a clear hand at '+readable+' of '+played.length+' note attacks. '+(readable===0?'Frame the keys and fingertips together for the next take.':flat>=2&&flat>=readable*.3?'Several fingers often looked straight. Try a gentle curve on the next slow pass.':''));
    }else comments.push('Video captured. Connect MIDI to compare the notes with the score.');
    return comments;
}
