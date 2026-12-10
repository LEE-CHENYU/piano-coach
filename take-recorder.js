const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const get=(url,timeout=1700)=>fetch(url,{cache:'no-store',signal:AbortSignal.timeout(timeout)});

// A struck string has a quick attack, decaying overtones, and a shorter release after key-up.
export function makePiano(ctx,output){
    const voices=new Set(),held=new Map();
    const partials=new Float32Array([0,1,.36,.19,.095,.05,.025]);
    const wave=ctx.createPeriodicWave(new Float32Array(partials.length),partials);
    function release(v,when){
        if(!v)return;
        when=Math.max(ctx.currentTime,when);
        if(v.end<=when)return;
        v.gain.gain.cancelAndHoldAtTime(when);
        v.gain.gain.setTargetAtTime(.0001,when,.037);
        v.osc.stop(when+.19);v.end=when;
    }
    return {
        press(p,velocity,when=ctx.currentTime,length=null){
            release(held.get(p),when);
            const osc=ctx.createOscillator(),gain=ctx.createGain(),peak=.04+.11*velocity/127;
            osc.setPeriodicWave(wave);osc.frequency.value=440*2**((p-69)/12);
            gain.gain.setValueAtTime(.0001,when);gain.gain.exponentialRampToValueAtTime(peak,when+.009);
            gain.gain.exponentialRampToValueAtTime(peak*.43,when+.22);
            gain.gain.setTargetAtTime(.0001,when+.22,1.7);
            osc.connect(gain).connect(output);
            const v={osc,gain,end:Infinity};voices.add(v);held.set(p,v);
            osc.onended=()=>{voices.delete(v);if(held.get(p)===v)held.delete(p);osc.disconnect();gain.disconnect();};
            osc.start(when);osc.stop(when+15);
            if(length!==null)release(v,when+Math.max(.015,length));
        },
        lift(p,when=ctx.currentTime){release(held.get(p),when);},
        silence(){for(const v of voices)release(v,ctx.currentTime);}
    };
}

export async function startTake({startBar,hand,onStatus,useAI,onMidi}){
    if(!globalThis.MediaRecorder || !HTMLCanvasElement.prototype.captureStream)
        throw Error('Open the coach in Chrome to record video and MIDI.');
    const ctx=new AudioContext(),canvas=document.createElement('canvas');
    canvas.width=720;canvas.height=406;
    const g=canvas.getContext('2d',{alpha:false}),dest=ctx.createMediaStreamDestination();
    const synth=makePiano(ctx,dest),stream=canvas.captureStream(24);
    const silence=ctx.createConstantSource();silence.offset.value=0;silence.connect(dest);silence.start();
    stream.addTrack(dest.stream.getAudioTracks()[0]);
    const clean=()=>{stream.getTracks().forEach(t=>t.stop());ctx.close().catch(()=>{});};
    let initial,initialFrame,recorder;
    try{
        await ctx.resume();
        const [midi,cam]=await Promise.all([get('/performance-events'),get('/record-frame').catch(()=>null)]);
        if(!midi.ok)throw Error('The piano service is unavailable.');
        initial=await midi.json();
        initialFrame=cam?.status===200?await cam.blob():null;
        if(!initial.connected&&!initialFrame)throw Error('Connect the piano or open Camo Studio with a live camera before recording.');
        const mime=['video/mp4;codecs=avc1.42001E,mp4a.40.2','video/webm;codecs=vp8,opus','video/webm','video/mp4'].find(t=>MediaRecorder.isTypeSupported(t));
        recorder=new MediaRecorder(stream,{...(mime?{mimeType:mime}:{}),videoBitsPerSecond:1500000});
    }catch(e){clean();throw e;}
    const startedAt=Date.now(),localStart=performance.now(),timeline=await (async()=>{
        try{const r=await get('/performance-events');if(!r.ok)throw Error();return await r.json();}
        catch{return initial;}
    })();
    const origin=timeline.now,localOrigin=performance.now(),events=[],frames=[],chunks=[];
    let samples=[],period=2,lastSample=null;
    function sampleFrame(t,clear){
        if(!useAI)return;
        const bucket=Math.floor(t/period),previous=samples.at(-1);
        if(previous?.bucket===bucket && (previous.clear || !clear))return;
        const sample={t,clear,bucket,image:canvas.toDataURL('image/jpeg',.57)};
        if(previous?.bucket===bucket)samples.pop();
        samples.push(sample);lastSample=sample;
        if(samples.length>=8){
            period*=2;
            const merged=new Map();
            for(const item of samples){
                item.bucket=Math.floor(item.t/period);
                if(!merged.has(item.bucket)||item.clear&&!merged.get(item.bucket).clear)merged.set(item.bucket,item);
            }
            samples=[...merged.values()];
        }
    }
    let cursor=timeline.seq,after=origin,cutoff=Infinity,active=true,interrupted=false,wasConnected=timeline.connected;
    let lastImage=-Infinity,attacks=0,stopCapture,message='';
    const done=new Promise(resolve=>stopCapture=resolve);
    function slate(){
        g.fillStyle='#202427';g.fillRect(0,0,canvas.width,canvas.height);
        g.fillStyle='#dde3e5';g.font='20px system-ui';g.textAlign='center';g.fillText('Waiting for Camo video',360,204);
    }
    async function draw(blob){
        const bmp=await createImageBitmap(blob);
        try{
            const scale=Math.min(canvas.width/bmp.width,canvas.height/bmp.height);
            const w=scale*bmp.width,h=scale*bmp.height;
            g.fillStyle='#17191b';g.fillRect(0,0,canvas.width,canvas.height);g.drawImage(bmp,(720-w)/2,(406-h)/2,w,h);
        }finally{bmp.close();}
        lastImage=performance.now();
    }
    function report(){onStatus({seconds:(performance.now()-localStart)/1000,attacks,frames:frames.length});}
    try{
        slate();if(initialFrame)await draw(initialFrame);
        recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
        recorder.onstop=stopCapture;
        recorder.onerror=e=>{message=e.error?.message||'Video encoder error';};
        recorder.start(1000);
    }catch(e){clean();throw e;}
    async function midiRead(finalRead=false){
        let data;
        try{
            const r=await get('/performance-events?after='+cursor);if(!r.ok)throw Error();
            data=await r.json();
        }catch{if(finalRead)interrupted=true;return;} // A later cursor request retrieves buffered events.
        if(data.seq<cursor || data.events.length && data.events[0][0]!==cursor+1 || wasConnected&&!data.connected)interrupted=true;
        wasConnected=data.connected;cursor=data.seq;
        for(const [seq,p,vel,t] of data.events){
            if(t<origin || t>cutoff)continue;
            events.push([seq,p,vel,t-origin]);
            onMidi?.(p,vel,(data.wall??Date.now()/1000)-data.now+t);
            const when=ctx.currentTime+Math.max(0,.09-(data.now-t));
            if(vel){attacks++;synth.press(p,vel,when);}else synth.lift(p,when);
        }
    }
    async function cameraRead(){
        try{
            const r=await get('/record-frame?after='+after);
            if(r.status===200){
                const stamp=Number(r.headers.get('X-Frame-Time'));after=stamp;
                if(stamp>=origin && stamp<=cutoff){
                    await draw(await r.blob());
                    const clear=Number(r.headers.get('X-Clear-Hands'))>0;
                    frames.push({t:stamp-origin,clear,straight:r.headers.get('X-Straight')==='1'});
                    sampleFrame(stamp-origin,clear);
                }
            }
        }catch{/* Gaps are reported from actual frame counts at review. */}
        if(performance.now()-lastImage>1100){slate();}
    }
    async function poll(read,interval){
        while(active){const before=performance.now();await read();if(active)await delay(Math.max(5,interval-(performance.now()-before)));}
    }
    const loops=[poll(midiRead,65),poll(cameraRead,38)],statusTimer=setInterval(report,450);report();
    return {async stop(){
        cutoff=origin+(performance.now()-localOrigin)/1000;active=false;clearInterval(statusTimer);
        try{
            // Give the last buffered MIDI attack a short audible tail before closing the encoder.
            const midiLoop=loops[0].then(()=>midiRead(true));
            await Promise.race([midiLoop,delay(230)]);
            await delay(150);
            if(recorder.state!=='inactive')recorder.stop();
            await Promise.all([...loops,midiLoop,done]);
            const media=new Blob(chunks,{type:recorder.mimeType});
            if(!media.size && !events.length && !frames.length)throw Error(message||'No video frames or MIDI notes were captured.');
            const mediaError=message||(!media.size?'The video encoder produced an empty clip. The take measurements are saved.':'');
            const pool=[...new Set([...samples,lastSample].filter(Boolean))].sort((a,b)=>a.t-b.t);
            const stills=(pool.length<=4?pool:[0,1,2,3].map(i=>pool[Math.round(i*(pool.length-1)/3)])).map(({t,image})=>({t,image}));
            return {stills,useAI,mediaError,id:startedAt,seconds:cutoff-origin,startBar,hand,events,frames,interrupted,media};
        }finally{clean();}
    }};
}

let database;
function openDatabase(){
    if(!database)database=new Promise((resolve,reject)=>{
        const r=indexedDB.open('passacaglia-performances',1);
        r.onupgradeneeded=()=>r.result.createObjectStore('takes',{keyPath:'id'});
        r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
    });
    return database;
}
export async function takeStore(method,arg){
    const db=await openDatabase();
    return new Promise((resolve,reject)=>{
        const tx=db.transaction('takes',method==='put'?'readwrite':'readonly'),store=tx.objectStore('takes');
        const r=arg===undefined?store[method]():store[method](arg);
        tx.oncomplete=()=>resolve(r.result);tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);
    });
}
