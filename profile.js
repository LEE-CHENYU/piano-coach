const pieces = {
    sarabande: {
        title: 'Sarabande in D minor', edition: 'Handel · HWV 437 · Complete 16-bar theme', unit: 'bar',
        centralWeek: 4, range: '3–6', hours: '7–15', tempo: 54, focusBar: 1,
        targets: [3,7,12,16,16,16], low: [1,3,6,10,13,16], high: [6,12,16,16,16,16],
        focusTitle: 'Find the upper two notes before the rest ends.',
        focus: 'Play A3–D4–F4 twice with fingers 1–3–5. Look ahead to E4 and G4 while holding the chord, then play them with fingers 3 and 5 after the rest.',
        nextTargets: [
            [2,'right','Keep your thumb on A3 and change to A3–C♯4–E4.'],
            [13,'left','Find G2 and G3 on the printed staff before revealing the model. Then play G2–G3–E3–G3–C3–E3.'],
            [16,'right','Find D5 first, then play F4–A4–D5 with fingers 1–2–5.']
        ],
        scenarios: 'The central budget is 10 focused hours. At 25 minutes per session, six days a week, that is four weeks. Keeping the same split, 30 minutes total on five days gives about seven weeks, and 15 minutes on five days gives about fourteen and a half.',
        schedule: '25 minutes each practice day',
        blocks: [['Cold start','3 min'],['Repair one chord change','7 min'],['Connect short passages','11 min'],['Record and listen','4 min']],
        sessions: [
            'Try bars 1–2 with both hands before looking at hints. Find E4–G4 and the move into bar 2.',
            'Start bar 1 from the printed page. Add its two bass notes to the right-hand chords.',
            'Connect bars 1–2. Find the bass octave in bar 3 on its own.',
            'Compare bars 1–4 with bars 9–12. Begin one take at bar 9.',
            'Play the longest opening stretch you can at the test tempo. Practise the first join where you stop.',
            'Before drilling, repeat yesterday’s take. Log the longest stretch confirmed on both days.'
        ],
        milestones: [['First continuous run','4–8','2–4'],['Repeatable slow take','7–15','3–6'],['Polished at 72 BPM','14–26','6–11']]
    },
    'fur-elise': {
        title: 'Für Elise in A minor', edition: 'Beethoven · WoO 59 · Opening through the first ending', unit: 'unit',
        centralWeek: 3, range: '2–5', hours: '4–10', tempo: 36, focusBar: 4,
        targets: [4,7,9,9,9,9], low: [2,4,6,8,9,9], high: [6,9,9,9,9,9],
        focusTitle: 'Let the bass lead you into the right-hand answer.',
        focus: 'Start left E2 and right B4 together. The left hand fills in E3 and G♯3, then the right plays E4, G♯4 and B4. Keep all six subdivisions even.',
        nextTargets: [
            [1,'right','Find C5 on the staff, locate E5 two white keys above it, then play E5–D♯5 before turning on hints.'],
            [4,'left','Find low E2 and silently point to E3 before playing.'],
            [8,'right','The ending changes here. Compare E4–G♯4–B4 in unit 4 with E4–C5–B4 in unit 8, then start each from the preceding unit.']
        ],
        scenarios: 'The central budget is six focused hours. At 20 minutes per session, six days a week, that is three weeks. Keeping the same split, 30 minutes total on five days gives about five and a half weeks, and 15 minutes on five days gives about eleven.',
        schedule: '20 minutes each practice day',
        blocks: [['Cold start','2 min'],['Repair one jump or hand-off','6 min'],['Connect short passages','8 min'],['Record and listen','4 min']],
        sessions: [
            'Try units 1–4 with both hands before looking at hints. Locate the pickup E5 and low E2.',
            'Play unit 3 on six equal subdivisions. Say which hand starts each attack.',
            'Practise the shared first attack of unit 4, then the left-to-right hand-off.',
            'Compare the ends of units 4 and 8. Start one unit earlier each time.',
            'Try the full opening at the test tempo. Practise the join immediately before the first break.',
            'Repeat the cold test. Log the span and whether your left hand found E2 in the correct octave.'
        ],
        milestones: [['First continuous run','2–5','1–3'],['Repeatable slow take','4–10','2–5'],['Polished at 54 BPM','8–16','4–8']]
    }
};

const el = id => document.getElementById(id);
const hands = {right:'Right hand',left:'Left hand',both:'Both hands'};
let baseline, selected='sarabande', recentData=null, liveError=false, fetching=false;
const piece = () => ({...pieces[selected], ...measured().assessment});
const measured = () => baseline.pieces[selected];
const observed = () => el('chart-type').value==='observed';
const row = cells => {
    const tr=document.createElement('tr');
    for(const cell of cells){
        const td=tr.children.length ? document.createElement('td') : document.createElement('th');
        if(!tr.children.length)td.scope='row';
        td.append(cell);tr.append(td);
    }
    return tr;
};
const barLink = (n,hand,label) => {
    const a=document.createElement('a');a.href='/perform/'+selected+'#one-bar/'+n+'/'+hand;a.textContent=label;return a;
};
function updatePoint(){
    const p=piece(),i=Number(el('point').value)-1,v=observed()?measured().rounds:p.targets;
    const low=p.low[i],high=p.high[i],unit=p.unit+(v[i]===1?'':'s');
    const value=observed()?'Round '+(i+1)+' · '+v[i]+' off-target presses':
        'Week '+(i+1)+' · '+v[i]+' '+unit+' · range '+(low===high?low:low+'–'+high);
    el('point').setAttribute('aria-valuetext',value);
    el('chart-readout').textContent=value;
    drawChart();
}
function drawChart(){
    const chart=el('chart'),box=chart.getBoundingClientRect();
    if(!box.width||!box.height)return;
    const ratio=window.devicePixelRatio||1,w=box.width,h=box.height;
    chart.width=Math.round(w*ratio);chart.height=Math.round(h*ratio);
    const ctx=chart.getContext('2d');if(!ctx)return;
    ctx.setTransform(ratio,0,0,ratio,0,0);
    const p=piece(),isObserved=observed(),vals=isObserved?measured().rounds:p.targets;
    const max=isObserved?Math.ceil(Math.max(...vals)/10)*10:measured().bars.length;
    const ticks=isObserved?[0,max/2,max]:selected==='sarabande'?[0,4,8,12,16]:[0,3,6,9];
    const accent=getComputedStyle(document.body).getPropertyValue('--piece').trim();
    const left=31,right=w-17,top=15,bottom=h-27;
    const x=i=>left+i*(right-left)/(vals.length-1),y=v=>bottom-v*(bottom-top)/max;
    ctx.font='12px "Helvetica Neue", Arial, sans-serif';ctx.lineWidth=1;
    for(const val of ticks){
        ctx.textAlign='right';ctx.fillStyle='#aeb7bb';ctx.fillText(val,left-8,y(val)+4);
        ctx.strokeStyle='#41494d';ctx.beginPath();ctx.moveTo(left,y(val));ctx.lineTo(right,y(val));ctx.stroke();
    }
    if(!isObserved){
        ctx.fillStyle=accent;ctx.globalAlpha=.16;ctx.beginPath();
        p.high.forEach((v,i)=>i?ctx.lineTo(x(i),y(v)):ctx.moveTo(x(i),y(v)));
        for(let i=vals.length-1;i>=0;i--)ctx.lineTo(x(i),y(p.low[i]));
        ctx.closePath();ctx.fill();ctx.globalAlpha=1;
    }
    const chosen=Number(el('point').value)-1;
    ctx.strokeStyle='#879196';ctx.setLineDash([3,4]);ctx.beginPath();ctx.moveTo(x(chosen),top);ctx.lineTo(x(chosen),bottom);ctx.stroke();ctx.setLineDash([]);
    ctx.strokeStyle=accent;ctx.lineWidth=2.6;ctx.beginPath();
    vals.forEach((v,i)=>i?ctx.lineTo(x(i),y(v)):ctx.moveTo(x(i),y(v)));ctx.stroke();
    vals.forEach((v,i)=>{
        ctx.beginPath();ctx.fillStyle=accent;ctx.arc(x(i),y(v),i===chosen?5:3,0,Math.PI*2);ctx.fill();
        if(i===chosen){ctx.strokeStyle=accent;ctx.lineWidth=1;ctx.beginPath();ctx.arc(x(i),y(v),8,0,Math.PI*2);ctx.stroke();}
        ctx.textAlign='center';ctx.fillStyle='#bdc7c9';ctx.fillText((isObserved?'R':'W')+(i+1),x(i),h-6);
    });
}
function renderChart(){
    const p=piece(),data=measured(),obs=observed(),series=obs?data.rounds:p.targets;
    el('curve-title').textContent=obs?'Measured practice':'Improvement forecast';
    el('curve-sub').textContent=obs?'Off-target presses across matched right-hand repetitions.':'Continuous opening '+p.unit+'s with both hands at '+p.tempo+' BPM.';
    el('estimate').textContent=obs?series[0]+' → '+series.at(-1):p.centralWeek+' weeks';
    el('estimate-caption').textContent=obs?'off-target presses from the first to last comparable round':
        'Central estimate · '+p.range+' weeks · '+p.hours+' focused hours';
    el('chart-legend').textContent=obs?'Each dot is one matched round in your assessment.':'The line marks the central target. Shading shows the faster and slower scenarios.';
    el('chart').setAttribute('aria-label',(obs?'Measured practice for ':'Six-week forecast for ')+p.title);
    el('point-label').textContent=obs?'Round':'Week';
    el('point').max=series.length;
    el('point').value=obs?series.length:p.centralWeek;
    const tbl=el('chart-data');tbl.replaceChildren();const head=tbl.createTHead().insertRow();
    const labels=obs?['Matched round','Off-target presses']:['Week','Central target','Scenario range'];
    for(const label of labels){const th=document.createElement('th');th.scope='col';th.textContent=label;head.append(th);}
    const body=tbl.createTBody();
    series.forEach((v,i)=>body.append(row(obs?[String(i+1),String(v)]:[String(i+1),v+' '+p.unit+'s',p.low[i]===p.high[i]?String(v):p.low[i]+'–'+p.high[i]])));
    el('chart-method').textContent=obs?'Each round uses the same bars at the same repetition number. Only complete, gap-free bar attempts with every step played contribute.':
        'The first point is the end of week 1. These are provisional coaching targets for the displayed schedule. Your starting two-hand capacity and next-day retention still need a test. The shaded bounds have no assigned probability.';
    updatePoint();
}
function renderBars(){
    const p=piece(),data=measured();
    el('bar-unit').textContent=p.unit==='bar'?'Bar':'Unit (1 is pickup)';
    el('bar-results').replaceChildren(...data.bars.map((b,i)=>{
        return row([String(i+1),...['right','left'].map(h=>{
            const v=b[h];
            if(!v.length)return selected==='fur-elise'&&h==='left'&&[1,2,6].includes(i+1)?'Rest':'No qualifying take';
            const text=(v.length===1?String(v[0]):v[0]+' → '+v.at(-1))+' ('+v.length+' '+(v.length===1?'take':'takes')+')';
            return barLink(i+1,h,text);
        })]);
    }));
}
function renderRecent(){
    if(!baseline)return;
    const list=recentData?.[selected]??[],p=piece();
    el('recent-wrap').hidden=!list.length;
    el('recent-status').textContent=liveError?'Could not refresh local practice history.'+(recentData?' Showing the last loaded results.':' Try Refresh takes.'):
        !recentData?'Loading practice history…':!list.length?'No new played attempts for this piece yet.':'';
    el('recent').replaceChildren(...list.map(t=>{
        let result,comparison='—';
        if(t.mode==='one bar'){
            result=t.gaps?'Signal gap':!t.complete?'Unfinished':t.skips?'Manual skip':t.wrong+' off-target';
            const previous=measured().bars[t.bar-1]?.[t.hand]?.at(-1);
            if(t.complete&&t.allSteps&&!t.skips&&!t.gaps&&previous!==undefined){
                const diff=t.wrong-previous;
                comparison=diff===0?'Same as baseline ('+previous+')':Math.abs(diff)+(diff<0?' fewer':' more')+' than baseline ('+previous+')';
            }else if(t.hand==='both' && baseline.cutoff)comparison='First assessment was hands separately';
        }else result=t.gaps?'Recording with signal gap':t.complete?'Finished recording':'Unfinished recording';
        const date=new Date(t.at*1000).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
        const exercise=t.mode==='one bar'&&t.bar?barLink(t.bar,t.hand,hands[t.hand]+' · '+p.unit+' '+t.bar):
            'Recording · '+(hands[t.hand]??'Part unspecified');
        return row([date,exercise,result,comparison]);
    }));
}
async function refresh(){
    if(fetching)return;fetching=true;el('refresh').disabled=true;
    try{
        const response=await fetch('/history-profile',{cache:'no-store',signal:AbortSignal.timeout(8000)});
        if(!response.ok)throw Error();
        recentData=await response.json();liveError=false;
    }catch{liveError=true;}
    finally{fetching=false;el('refresh').disabled=false;renderRecent();}
}
function render(){
    const p=piece();
    const hasObservations=measured().rounds.length>0;
    el('chart-type').options[1].disabled=!hasObservations;
    if(!hasObservations)el('chart-type').value='forecast';
    document.querySelector('.evidence').hidden=!p.evidence;
    document.body.dataset.piece=selected;
    for(const b of document.querySelectorAll('[data-piece][type="button"]'))b.setAttribute('aria-pressed',String(b.dataset.piece===selected));
    el('piece-title').textContent=p.title;el('piece-edition').textContent=p.edition;
    el('score').src='/assets/repertoire/'+selected+'/bar-'+p.focusBar+'.webp';
    el('score').alt=p.title+', grand staff for '+p.unit+' '+p.focusBar;
    el('score-caption').textContent='Practice focus · '+p.unit+' '+p.focusBar;
    el('focus-title').textContent=p.focusTitle;el('focus').textContent=p.focus;
    el('practice').textContent='Practice '+p.unit+' '+p.focusBar;
    el('practice').href='/perform/'+selected+'#one-bar/'+p.focusBar+'/'+(selected==='sarabande'?'right':'both');
    el('record-link').href='/perform/'+selected;
    el('next-targets').replaceChildren(...p.nextTargets.map(([bar,hand,advice])=>{
        const line=document.createElement('p');
        line.append(barLink(bar,hand,(p.unit==='bar'?'Bar ':'Unit ')+bar+' · '+hands[hand]),' — '+advice);
        return line;
    }));
    el('schedule-scenarios').textContent=p.scenarios;
    el('evidence-rows').replaceChildren(...(p.evidence || []).map(r=>row(r.map(String))));
    el('evidence-note').textContent=p.evidenceNote || '';
    el('routine-allocation').textContent=p.schedule;
    el('routine-steps').replaceChildren(...p.blocks.flatMap(([name,time])=>{
        const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=name;dd.textContent=time;return [dt,dd];
    }));
    el('session-task').textContent=p.sessions[Number(el('session').value)-1];
    el('finish-criteria').textContent='Play the entire '+(selected==='sarabande'?'16-bar theme':'opening through the first ending')+' with both hands at quarter note = '+p.tempo+' BPM. Keep time through the rests, with no restart or note prompts and at most one isolated pitch slip. Repeat on a second practice day. You may read the score.';
    el('milestones').replaceChildren(...p.milestones.map(row));
    renderChart();renderBars();renderRecent();
}
function readPiece(){selected=Object.hasOwn(pieces,location.hash.slice(1))?location.hash.slice(1):'sarabande';render();}
async function init(){
    const response=await fetch('/profile/baseline.json');
    if(!response.ok)throw Error();
    baseline=await response.json();
    if(baseline.title){
        document.title=baseline.title+' · Piano coach';
        document.querySelector('h1').textContent=baseline.title;
        document.querySelector('.level strong').textContent=baseline.level;
        document.querySelector('.level span').textContent=baseline.basis;
        document.querySelector('.summary p').textContent=baseline.summary;
        document.querySelector('.evidence .section-head p').textContent=baseline.dateLabel+' · Hands-separate assessment';
        document.querySelector('footer span').textContent='Assessment of '+baseline.dateLabel+' · Saved on this Mac';
        document.querySelector('.new-takes h2').textContent='Since the assessment';
    }
    document.querySelector('.report-link').hidden=!baseline.hasReport;
    el('loading').hidden=true;el('content').hidden=false;readPiece();
    for(const b of document.querySelectorAll('button[data-piece]'))b.onclick=()=>{location.hash=b.dataset.piece;};
    window.addEventListener('hashchange',readPiece);
    el('chart-type').addEventListener('change',renderChart);
    el('point').addEventListener('input',updatePoint);
    el('session').addEventListener('change',()=>{el('session-task').textContent=piece().sessions[Number(el('session').value)-1];});
    el('refresh').addEventListener('click',refresh);
    new ResizeObserver(drawChart).observe(el('chart'));
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
    await refresh();
}
init().catch(()=>{el('loading').hidden=false;el('content').hidden=true;el('loading').textContent='Could not load the assessment. Reload the page or open the full PDF.';});
