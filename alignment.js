import {fingers} from './fingering.js';

// Fit a planar projective transform from four corresponding corners.
export function homography(from,to){
    const rows=[];
    for(let i=0;i<4;i++){
        const [x,y]=from[i],[u,v]=to[i];
        rows.push([x,y,1,0,0,0,-x*u,-y*u,u],[0,0,0,x,y,1,-x*v,-y*v,v]);
    }
    for(let i=0;i<8;i++){
        let pivot=i;
        for(let j=i+1;j<8;j++)if(Math.abs(rows[j][i])>Math.abs(rows[pivot][i]))pivot=j;
        if(Math.abs(rows[pivot][i])<1e-8)throw Error('Corners too close together.');
        [rows[i],rows[pivot]]=[rows[pivot],rows[i]];
        const d=rows[i][i];rows[i]=rows[i].map(x=>x/d);
        for(let j=0;j<8;j++)if(j!==i){
            const k=rows[j][i];rows[j]=rows[j].map((x,l)=>x-k*rows[i][l]);
        }
    }
    const p=rows.map(row=>row[8]);
    return ([x,y])=>[(p[0]*x+p[1]*y+p[2])/(p[6]*x+p[7]*y+1),(p[3]*x+p[4]*y+p[5])/(p[6]*x+p[7]*y+1)];
}
const plane=[[0,0],[8,0],[8,1],[0,1]];
const prompts=['Near edge of middle C (C4), on its low-note side.',
    'Near edge of the next C (C5), on its high-note side.',
    'Same C5 side, at the depth where the black keys end.',
    'Same C4 side, at the depth where the black keys end.'];
const keys=['C4','D4','E4','F4','G4','A4','B4','C5'];
const keyName=n=>keys[n-1]+' (key '+n+')';
const digit=i=>i===0?'thumb':fingers[i]+' finger';
function projectedKey(tip,mapping){
    if(!mapping)return null;
    const [u,v]=mapping.forward(tip),fraction=u-Math.floor(u);
    return u>=0&&u<8&&v>=0&&v<=1&&fraction>.15&&fraction<.85 ? 1+Math.floor(u) : null;
}
function stableKeys(history){
    return fingers.map((_,i)=>{
        const key=history[0]?.keys[i];
        return history.length===3&&key&&history.every(h=>h.keys[i]===key)?key:null;
    });
}
function looksStraight(history,i){
    return history.length===3 && history.every(h=>{
        const angles=h.bends?.[i];
        return h.playing && angles && angles[0]>=170 && angles[1]>=164;
    });
}
function guidance(goal,history,calibrated){
    const actual=stableKeys(history), wanted=goal.finger;
    if(calibrated){
        const offsets=actual.map((key,i)=>key===null?null:goal.start+i-key);
        const shift=offsets.find(d=>d && (offsets[0]===null||offsets[0]===d) &&
            (offsets[wanted]===null||offsets[wanted]===d) && offsets.filter(other=>d===other).length>=3);
        if(shift){
            const distance=Math.abs(shift)===1?'one white key':Math.abs(shift)+' white keys';
            return {text:'Slide your hand '+distance+
                ' toward the '+(shift>0?'higher':'lower')+' notes. Bring your thumb over '+keyName(goal.start)+'.',
                kind:'shift',finger:0,key:goal.start,shift};
        }
        for(const i of new Set([wanted,0,1,2,3,4])){
            if(offsets[i]){
                return {text:'Your '+digit(i)+' appears over '+keys[actual[i]-1]+'. Move it toward the '+
                    (offsets[i]>0?'higher':'lower')+' notes until it is over '+keyName(goal.start+i)+'.',
                    kind:'placement',finger:i,key:goal.start+i,observed:actual[i]};
            }
        }
    }
    // The thumb moves in a different plane. The bend rule only covers fingers 2–5.
    // When preparing a thumb note, cue the resting hand only if several fingers agree.
    if(wanted && looksStraight(history,wanted)){
        return {kind:'shape',text:'Your '+digit(wanted)+' looks nearly straight. Try a gentle curve as you prepare the next note.',finger:wanted};
    }
    if(!wanted && [1,2,3,4].filter(i=>looksStraight(history,i)).length>=3){
        return {kind:'shape',text:'Several fingers look nearly straight. Let them curve gently over the white keys while your thumb rests on its side.'};
    }
    if(calibrated){
        if(actual[wanted]===goal.target){
            return {text:'Your '+digit(wanted)+' is lined up over '+keyName(goal.target)+'. Play it slowly.',finger:wanted};
        }
        return {text:'Pause with your '+digit(wanted)+' near the middle of the white key so the camera can read its position.'};
    }
    if(!history.some(h=>h.playing))return {text:'Keep your fingertips in view and play one slow note to check your finger shape.'};
    return {text:'Keep playing slowly. For feedback on which key each finger is over, open the camera and mark the keyboard.'};
}
function changeText(el,value){if(el.textContent!==value)el.textContent=value;}

// Camera frames and MIDI events use the same host's monotonic clock. Keep only
// a short window of measurements; attach evidence to a keypress when it arrives.
export class TakeCameraReview {
    constructor(){
        this.started=performance.now();this.frames=[];this.findings=new Map();
        this.notes=0;this.readable=0;this.aligned=0;this.ambiguous=0;this.previous=-Infinity;
        this.pending=[];this.caughtUp=null;
        this.firstStamp=null;this.frameCount=0;this.handFrames=0;
    }
    frame(f){
        if(this.frames.length && f.stamp<=this.frames.at(-1).stamp)return;
        this.firstStamp??=f.stamp;
        this.frameCount++;
        if(f.handSeen)this.handFrames++;
        this.frames=this.frames.filter(old=>old.stamp<f.stamp && old.stamp>=f.stamp-2);
        this.frames.push(f);
        this.scoreThrough(f.stamp);
    }
    note(t,goal){
        this.notes++;
        this.pending.push({t,goal});
        this.scoreThrough(Math.max(this.frames.at(-1)?.stamp??-Infinity,t-2));
    }
    scoreThrough(stamp){
        while(this.pending.length && this.pending[0].t<=stamp){
            const {t,goal}=this.pending.shift();
            this.score(t,goal);
        }
        if(!this.pending.length)this.caughtUp?.();
    }
    async finish(){
        if(this.pending.length){
            await new Promise(resolve=>{
                const timeout=setTimeout(resolve,400);
                this.caughtUp=()=>{clearTimeout(timeout);resolve();};
            });
        }
        this.caughtUp=null;
        this.scoreThrough(Infinity);
        const span=(this.frames.at(-1)?.stamp??0)-this.firstStamp;
        const rate=span>=.5 && this.notes?' Camera sampling averaged '+Math.round((this.frameCount-1)/span)+' fps.':'';
        return this.summary()+rate;
    }
    score(t,goal){
        const recent=this.frames.filter(f=>f.stamp>this.previous && f.stamp>=t-1.2 && f.stamp<=t);
        this.previous=t;
        if(!recent.length || t-recent.at(-1).stamp>.50)return;
        if(recent.at(-1).ambiguous)this.ambiguous++;
        const window=recent.slice(-3);
        if(window.length<3 || window.some((f,i)=>!f.reading || (i && f.stamp-window[i-1].stamp>.55)))return;
        if(new Set(window.map(f=>f.tag).filter(Boolean)).size>1)return;
        const readings=window.map(f=>f.reading),actual=stableKeys(readings);
        const calibrated=window.every(f=>f.calibrated);
        const visibleShape=readings.every(h=>goal?.finger?h.bends?.[goal.finger]?.every(Number.isFinite):
            h.bends?.filter(pair=>pair?.every(Number.isFinite)).length>=3);
        if(!visibleShape && (!goal || !calibrated || !actual.some(Boolean)))return;
        this.readable++;
        // After the independent sequence diverges, the intended finger is unknown.
        if(!goal){
            if([1,2,3,4].filter(i=>looksStraight(readings,i)).length>=3){
                const finding=this.findings.get('general shape') || {cue:{kind:'shape'},count:0};
                finding.count++;this.findings.set('general shape',finding);
            }
            return;
        }
        if(calibrated && actual[goal.finger]===goal.target)this.aligned++;
        const cue=guidance(goal,readings,calibrated);
        if(!cue.kind)return;
        const id=[cue.kind,cue.finger,cue.key,cue.shift,cue.observed,goal.target].join('/');
        const finding=this.findings.get(id) || {cue,target:goal.target,count:0};
        finding.count++;this.findings.set(id,finding);
    }
    summary(){
        if(!this.notes)return 'Camera review needs a played note.';
        if(!this.frames.length)return 'No fresh camera frames reached this take. Check the Camo preview in Camera setup before trying again.';
        if(!this.handFrames && !this.readable)return 'Camo did not detect a hand during this take. In Camera setup, bring your playing hand and the keys into view.';
        if(!this.readable)return this.ambiguous
            ? 'Hand position was unclear. In Camera setup, select your playing hand before the next take.'
            : 'There were too few clear frames around the notes to judge hand position. For another reading, keep your whole hand in view and leave a beat between notes.';
        const coverage='The camera could assess hand position at '+this.readable+' of '+this.notes+' keypresses.';
        const best=[...this.findings.values()].sort((a,b)=>b.count-a.count)[0];
        if(!best)return coverage+(this.aligned?' Your target finger appeared over the intended key at '+this.aligned+' of those keypresses.':' No consistent correction stood out in those observations.');
        const {cue,target,count}=best;
        if(target===undefined)return coverage+' Several fingers looked nearly straight before '+count+' '+(count===1?'keypress.':'keypresses.')+' Try resting them in a gentle curve for the next phrase.';
        const when='While preparing '+keys[target-1]+(count>1?' ('+count+' times)':'')+', ';
        if(cue.kind==='shift')return coverage+' '+when+'several fingertips appeared shifted together. Next time, bring your thumb over '+keyName(cue.key)+' before playing.';
        if(cue.kind==='placement')return coverage+' '+when+'your '+digit(cue.finger)+' appeared over '+keys[cue.observed-1]+'. Set it over '+keyName(cue.key)+' on the next pass.';
        if(cue.finger===undefined)return coverage+' '+when+'several fingers looked nearly straight. Try a gentle curve while your thumb rests on its side.';
        return coverage+' '+when+'your '+digit(cue.finger)+' looked nearly straight. Try a gentle curve over the key on the next pass.';
    }
}

export function enableAlignment(panel,expected,reviewSession){
    for(const child of [...panel.children])if(child.tagName!=='SUMMARY')child.remove();
    const wrap=document.createElement('div');wrap.className='align-wrap';
    wrap.innerHTML='<p class="live-cue"></p><canvas width="720" height="406" aria-label="Live camera with tracked fingertips and keyboard guides"></canvas><div class="choose-hand" hidden><button type="button">Track hand A</button><button type="button">Track hand B</button></div><p>For key placement, fix the camera above the keyboard with C4 through C5 in view. Mark the four corners of the white-key strip. Mark it again if the camera moves.</p><button class="mark" type="button">Mark the keyboard</button><button class="cancel" type="button" hidden>Cancel</button><output role="status"></output>';
    panel.append(wrap);
    const card=document.querySelector('.gesture-card'),cue=card?.querySelector('p');
    const caption=wrap.querySelector('.live-cue'),canvas=wrap.querySelector('canvas'),ctx=canvas.getContext('2d');
    const mark=wrap.querySelector('.mark'),cancel=wrap.querySelector('.cancel'),out=wrap.querySelector('output');
    const chooser=wrap.querySelector('.choose-hand');
    let points=[],marking=false,mapping=null,snapshot=null,fetchedAt=0,history=[];
    let selected=null,context='',advice=null,unavailable=false,collecting=null;
    const fresh=()=>snapshot && !unavailable && snapshot.age+(performance.now()-fetchedAt)/1000<2;
    function handIndex(){
        if(!snapshot)return -1;
        if(!selected)return snapshot.hands.length===1?0:-1;
        return selected.index;
    }
    function canChoose(){
        return snapshot?.poses?.length===2;
    }
    function orderedHands(){return [0,1].sort((a,b)=>snapshot.poses[a].center[0]-snapshot.poses[b].center[0]);}
    function followSelection(){
        if(!selected || selected.lost)return;
        const [x,y]=selected.center;
        const candidates=(snapshot.poses||[]).map((p,i)=>({i,dist:Math.hypot(p.center[0]-x,p.center[1]-y),tag:p.tag}))
            .sort((a,b)=>a.dist-b.dist);
        const [near,other]=candidates;
        if(!near || near.dist>.12 || (other && other.dist-near.dist<.035) ||
            (selected.tag && near.tag && near.tag!==selected.tag)){
            selected.index=-1;selected.lost=true;history=[];return;
        }
        selected.index=near.i;selected.center=snapshot.poses[near.i].center;
        selected.tag??=near.tag;
    }
    function syncContext(goal){
        const i=handIndex();
        const id=goal?[goal.start,goal.target,selected?'chosen':snapshot?.poses?.[i]?.tag,i<0?'missing':'found'].join('/'):'';
        if(context!==id){history=[];context=id;}
    }
    function paint(){
        if(!snapshot?.pic || !panel.open)return;
        const w=canvas.width,h=canvas.height;
        ctx.drawImage(snapshot.pic,0,0,w,h);
        const line=(a,b)=>{ctx.beginPath();ctx.moveTo(a[0]*w,a[1]*h);ctx.lineTo(b[0]*w,b[1]*h);ctx.stroke()};
        const dot=(p,r,color)=>{ctx.beginPath();ctx.arc(p[0]*w,p[1]*h,r,0,2*Math.PI);ctx.strokeStyle=color;ctx.lineWidth=3;ctx.stroke()};
        ctx.strokeStyle='#98caff';ctx.lineWidth=2;
        if(mapping&&!marking){
            for(let n=0;n<=8;n++)line(mapping.inverse([n,0]),mapping.inverse([n,1]));
            for(const v of [0,1])line(mapping.inverse([0,v]),mapping.inverse([8,v]));
        }
        if(marking){
            for(const p of points)dot(p,5,'#ffd345');
            return;
        }
        if(!expected()||!fresh())return;
        if(canChoose())for(const [letter,i] of orderedHands().entries()){
            const pose=snapshot.poses[i];
            const [x,y]=pose.center;
            ctx.font='bold 18px system-ui';ctx.lineWidth=4;ctx.strokeStyle='#16191b';ctx.fillStyle='white';
            const label=letter===0?'A':'B';
            ctx.strokeText(label,x*w,y*h);ctx.fillText(label,x*w,y*h);
        }
        const tip=snapshot.hands[handIndex()]?.[advice?.finger];
        if(tip){
            dot(tip,9,'#ffe19b');
            if(mapping && advice.key){
                const target=mapping.inverse([advice.key-.5,.5]);
                ctx.strokeStyle='#b4e8c9';line(tip,target);dot(target,7,'#b4e8c9');
            }
        }
    }
    function report(){
        const goal=expected();syncContext(goal);
        if(card)card.hidden=!goal;
        advice=null;
        const pickOne=selected?.lost && snapshot?.poses?.length===1;
        chooser.hidden=!goal || marking || !fresh() || (!canChoose()&&!pickOne);
        chooser.lastElementChild.hidden=Boolean(pickOne);
        changeText(chooser.firstElementChild,pickOne?'Track this hand':'Track hand A');
        if(!goal){
            if(marking){marking=false;points=[];mark.disabled=false;cancel.hidden=true;}
            changeText(out,reviewSession?'':'Finger hints are hidden for this take.');changeText(caption,'');if(cue)changeText(cue,'');paint();return;
        }
        const i=handIndex(),pose=snapshot?.poses?.[i];
        let message;
        if(marking)message='Tap corner '+(points.length+1)+'/4. '+prompts[points.length];
        else if(!fresh())message=unavailable?'Camera unavailable. Check the Camo connection.':'Waiting for a fresh Camo frame.';
        else if(!snapshot.hands.length)message='Bring your right hand into view above the keys. Include your wrist and all five fingertips.';
        else if(snapshot.poses?.length && snapshot.poses.every(p=>!p.large))message='Bring the camera closer so the finger joints are easier to see. Keep your whole hand in the picture.';
        else if(i<0 && canChoose())message='Two hands are visible. Choose the letter on your right hand in the camera preview.';
        else if(i<0 && selected)message='Tracking lost your chosen hand. Open the camera and select your playing hand again.';
        else if(i<0)message='Show only your playing hand for a moment so the camera can follow it.';
        else if(pose && !pose.visible)message='Part of your hand is at the edge of the picture. Reframe the camera to include your wrist and all five fingertips.';
        else if(pose && !pose.large)message='Bring the camera closer so the finger joints are easier to see. Keep your whole hand in the picture.';
        else if(reviewSession)message='Playing hand in view. Your hand feedback will appear after the take.';
        else if(history.length<3)message='Hold your hand over the keys for a moment while the camera tracks it.';
        else {advice=guidance(goal,history,Boolean(mapping));message=advice.text;}
        if(cue)changeText(cue,message);
        changeText(caption,message);
        if(marking || !fresh() || i<0)changeText(out,message);
        else if(!mapping)changeText(out,'Mark the eight-key span to compare hand placement.');
        else if(reviewSession)changeText(out,'Keyboard marked for the next take.');
        else {
            const keysSeen=stableKeys(history);
            changeText(out,fingers.map((name,j)=>name+' '+(keysSeen[j]?'over '+keysSeen[j]+' (target '+(goal.start+j)+')':'uncertain')).join(' · '));
        }
        paint();
    }
    if(card)card.querySelector('button').onclick=()=>{panel.open=true;report();panel.scrollIntoView({block:'start'});};
    panel.addEventListener('toggle',()=>{if(!panel.open && marking)resetMark();else report();});
    for(const [letter,btn] of [...chooser.children].entries())btn.onclick=()=>{
        if(!fresh() || !snapshot.poses?.length)return;
        const index=canChoose()?orderedHands()[letter]:0;
        const pose=snapshot.poses[index];
        selected={index,tag:pose.tag,center:pose.center,lost:false};window.pianoCalibration={...window.pianoCalibration,selectedHand:{tag:pose.tag,center:pose.center}};history=[];report();
    };
    function resetMark(){marking=false;points=[];mark.disabled=false;cancel.hidden=true;history=[];report();}
    mark.onclick=()=>{if(!fresh() || !expected())return;
        points=[];marking=true;mark.disabled=true;cancel.hidden=false;report();};
    cancel.onclick=resetMark;
    canvas.onclick=e=>{
        if(!marking)return;
        const b=canvas.getBoundingClientRect();points.push([(e.clientX-b.left)/b.width,(e.clientY-b.top)/b.height]);
        if(points.length===4){
            try{
                const turns=points.map(([x,y],i)=>{const [u,v]=points[(i+1)%4],[w,z]=points[(i+2)%4];return (u-x)*(z-v)-(v-y)*(w-u)});
                if(!turns.every(k=>k>.012)&&!turns.every(k=>k<-.012))throw Error('Use four corners in the requested order and bring the keyboard closer.');
                mapping={forward:homography(points,plane),inverse:homography(plane,points)};
                window.pianoCalibration={...window.pianoCalibration,corners:points.map(p=>p.slice()),whiteKeys:keys.slice()};
                mark.textContent='Recalibrate';resetMark();
            }catch(err){points=[];report();changeText(out,err.message+' Start again. '+prompts[0]);}
        }else report();
    };
    function sample(recording){
        const goal=expected();syncContext(goal);
        const i=handIndex(),pose=snapshot.poses?.[i];
        const clear=fresh() && i>=0 && (!pose || (pose.visible&&pose.large));
        const reading=clear?{keys:snapshot.hands[i].map(tip=>projectedKey(tip,mapping)),bends:pose?.bends,
            playing:Boolean(recording) || (Number.isFinite(snapshot.noteAge)&&snapshot.noteAge>=0&&snapshot.noteAge<2.5)}:null;
        if(recording)recording.frame({stamp:snapshot.stamp,reading,tag:pose?.tag,calibrated:Boolean(mapping),
            ambiguous:i<0 && canChoose(),handSeen:snapshot.hands.length>0});
        if(!goal || !reading){history=[];return;}
        history.push(reading);
        if(history.length>3)history.shift();
    }
    function accept(obs,pic,started,size){
        if(canvas.width!==size[0]||canvas.height!==size[1]){
            mapping=null;mark.textContent='Mark the keyboard';
            [canvas.width,canvas.height]=size;
        }
        const gap=!fresh() || (snapshot && (obs.stamp<snapshot.stamp || obs.stamp-snapshot.stamp>1));
        if(gap){history=[];if(selected){selected.index=-1;selected.lost=true;}}
        snapshot={...obs,pic};fetchedAt=started;unavailable=false;
        followSelection();
    }
    async function collect(session){
        let after=0;
        while(reviewSession()===session){
            try{
                const started=performance.now();
                const r=await fetch('/take-frames?after='+after,{cache:'no-store',signal:AbortSignal.timeout(900)});
                if(!r.ok)throw Error();
                const {now,frames}=await r.json();
                if(reviewSession()!==session)return;
                for(const f of frames){
                    if(f.stamp<=after)continue;
                    after=f.stamp;
                    const age=now-f.stamp;
                    if(started-age*1000<session.started)continue;
                    accept({...f,age},null,started,f.size);
                    sample(session);
                }
            }catch{if(reviewSession()===session){unavailable=true;history=[];}}
            await new Promise(resolve=>setTimeout(resolve,80));
        }
    }
    function refresh(){
        const recording=reviewSession?.();
        if(recording && collecting!==recording){
            collecting=recording;collect(recording);
        }else if(!recording)collecting=null;
        report();
    }
    async function tick(){
        const recording=reviewSession?.();
        const needed=reviewSession ? (!recording && (panel.open || (selected&&!selected.lost))) : (expected()||panel.open);
        if(!document.hidden && !marking && needed){
            try{
                const started=performance.now();
                const r=await fetch('/observation',{cache:'no-store',signal:AbortSignal.timeout(1500)});
                if(!r.ok)throw Error();
                const obs=await r.json();
                if(!marking && obs.image && Number.isFinite(obs.age) && (!snapshot?.pic || obs.stamp!==snapshot.stamp)){
                    const pic=new Image();pic.src='data:image/jpeg;base64,'+obs.image;await pic.decode();
                    if(!marking && !reviewSession?.()){
                        accept(obs,pic,started,[pic.width,pic.height]);
                        sample(null);
                    }
                }
            }catch{unavailable=true;history=[];}
            report();
        }else if(document.hidden){history=[];}
        setTimeout(tick,250);
    }
    refresh();tick();return refresh;
}
