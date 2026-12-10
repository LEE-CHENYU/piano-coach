const el=id=>document.getElementById(id);
const when=t=>new Date(t*1000).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const name=x=>[x.label,x.bar?'bar '+x.bar:'',x.hand?x.hand+' hand'+(x.hand==='both'?'s':''):'',x.mode].filter(Boolean).join(' · ');
const pitch=p=>['C','C♯','D','E♭','E','F','F♯','G','G♯','A','B♭','B'][p%12]+(Math.floor(p/12)-1);
const make=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n;};
function listed(id,items,render,empty){
    el(id).replaceChildren(...(items.length?items.map(render):[make('p',empty)]));
}
function row(left,right){const a=make('div','');a.className='history-row';a.append(left,make('span',right));return a;}
function link(text,href){const a=make('a',text);a.href=href;return a;}
let selected=null,loading=false,lastView='';
async function detail(id){
    selected=id;
    const r=await fetch('/history-run?id='+encodeURIComponent(id));
    if(!r.ok||selected!==id)return;
    const s=await r.json();if(selected!==id)return;
    el('detail').hidden=false;el('detailTitle').textContent=name(s);
    el('detailMetrics').textContent=when(s.start)+' · '+s.attacks+' note attacks · '+s.counts.wrong+' wrong pitches · '+s.counts.skip+' manual steps · '+s.camera.frames+' camera frames.'+
        (Number.isFinite(s.firstResponseSeconds)?' First key '+s.firstResponseSeconds.toFixed(2)+'s after the exercise opened.':'');
    el('detailGap').textContent=s.intervals.length?'Step intervals in seconds: '+s.intervals.map(i=>'step '+i.step+' ('+i.seconds.toFixed(2)+'s)').join(', '):'More consecutive matches are needed to estimate step timing.';
    el('download').href='/history-export?id='+id;
    setClips(s.clips);
    listed('sequence',s.actions,r=>make('li',(r.at-s.start).toFixed(2)+'s · '+r.kind+
        (Number.isInteger(r.data.step)?' · step '+(r.data.step+1):'')+
        (Number.isInteger(r.data.pitch)?' · '+pitch(r.data.pitch)+' · velocity '+r.data.velocity:'')),'No events yet.');
}
function setClips(clips){
    el('clips').replaceChildren(...clips.map((c,i)=>new Option((i+1)+' · '+when(c.start)+' · '+c.frames+' frames','/history-media/'+c.id+'.mp4')));
    el('video').pause();el('video').hidden=el('clipLabel').hidden=!clips.length;
    el('video').removeAttribute('src');if(clips.length)el('video').src=el('clips').value;else el('video').load();
    el('clips').onchange=()=>el('video').src=el('clips').value;
}
async function session(s){
    const query='from='+s.start+'&to='+s.stop;selected=null;
    const r=await fetch('/history-window?'+query);if(!r.ok)return;const v=await r.json();
    el('detail').hidden=false;el('detailTitle').textContent='Piano session · '+when(v.start);
    el('detailMetrics').textContent=v.notes+' key presses · '+v.frames+' camera frames · '+v.visible+' frames with clear hand evidence.';
    el('detailGap').textContent='Longest observed gaps: '+v.gaps.map(([sec,a,b])=>pitch(a)+' to '+pitch(b)+' ('+sec+'s)').join(', ')+'.';
    el('download').href='/history-export?'+query;setClips(v.clips);
    el('sequence').replaceChildren(make('li','Download the timestamped sequence for full MIDI and hand data.'));
    el('detail').scrollIntoView({behavior:'smooth'});
}
async function refresh(){
    if(loading||document.hidden)return;loading=true;
    try{
        const r=await fetch('/history-data');if(!r.ok)throw Error();
        const d=await r.json(),a=d.advice;
        el('saveCamera').checked=d.cameraEnabled;el('saveCamera').disabled=false;
        el('totals').textContent=d.presses.toLocaleString()+' key presses · '+d.attempts+' attempts · '+d.frames.toLocaleString()+' archived frames · '+d.clips+' finished video segments · '+d.skills.filter(v=>v.stable&&v.mode==='one bar').length+' bar/hand combinations with two clean, even passes';
        el('health').hidden=!d.health.length;el('health').textContent=d.health.map(h=>h.message).join(' ');
        el('level').textContent=a?[a.label,a.bar?'bar '+a.bar:'',a.hand,a.level].filter(Boolean).join(' · '):'Building your baseline';
        el('next').textContent=a?a.note:d.baseline?
            'Your latest piano session had '+d.baseline.count+' key presses. Its longest gap was '+d.baseline.gap+'s between '+d.baseline.between+'. Play a labeled bar in the coach to compare that timing with the score.':
            'Play a bar in the coach to get a recommendation based on your notes and timing.';
        el('trend').textContent=a?.previous?'Last two attempts here: '+a.previous.counts.wrong+' → '+a.counts.wrong+' wrong pitches'+
          (a.pulse&&a.previous.pulse?', '+a.previous.pulse.toFixed(2)+' → '+a.pulse.toFixed(2)+' seconds per beat.':'.'):'';
        el('coverage').textContent=a?'Camera evidence at '+a.camera.covered+' of '+a.camera.attacks+' attack groups. '+a.gesture:'';
        const f=d.fragment;
        const locations=f&&Object.entries(f.locations??{Passacaglia:f.bars}).map(([title,bars])=>
            title+' '+(bars.length===1?'bar ':'bars ')+bars.join(', ')).join(' or ');
        el('fragment').textContent=f?'Latest unscored pitch pattern: '+f.steps+' steps matching '+locations+
          ' ('+f.parts.join(' / ')+'); '+f.occurrences+' matching passes in the latest session.'+
          (f.slowStep?' Work slowly into step '+f.slowStep+', where the latest gap was '+f.gap+'s.':' Try connecting this pattern to the following bar.'):'';
        const piece=a?.piece||(a?.label==='Passacaglia'?'passacaglia':null);
        el('resume').hidden=!(a?.bar&&piece);
        if(!el('resume').hidden)el('resume').href='/perform/'+encodeURIComponent(piece)+'#one-bar/'+a.bar+'/'+a.hand;
        listed('days',d.days.slice(0,7),v=>make('li',v.day+' · '+v.presses+' key presses'),'No playing days yet.');
        listed('attempts',d.latest,s=>{const b=make('button',name(s));b.onclick=async()=>{await detail(s.id);el('detail').scrollIntoView({behavior:'smooth'});};
            return row(b,when(s.last)+' · '+s.attacks+' attacks'+(s.ended?'':' · unfinished'));},'No scored attempts yet.');
        listed('skills',d.skills,s=>row(make('span',name(s)),s.attempts+' attempts · '+(s.stable?'two clean passes':s.clean?'last pass clean':'practicing')+(s.previousErrors!==null?' · wrong pitches '+s.previousErrors+' → '+s.errors:'')),'Complete an attempt to build an exercise history.');
        listed('sessions',d.sessions,s=>{const b=make('button',when(s.start));b.onclick=()=>session(s);return row(b,s.presses+' key presses');},'No MIDI sessions yet.');
        const key=selected+':'+d.clips;
        if(selected&&lastView!==key&&el('video').paused){lastView=key;await detail(selected);}
    }catch{el('totals').textContent='Could not read the local practice history. Retrying…';}finally{loading=false;}
}
el('saveCamera').onchange=async e=>{
    const input=e.target;input.disabled=true;
    try{const r=await fetch('/history-camera',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({enabled:input.checked})});
        if(!r.ok)throw Error();
    }catch{input.checked=!input.checked;}finally{input.disabled=false;await refresh();}
};
refresh();setInterval(refresh,12000);document.addEventListener('visibilitychange',refresh);
