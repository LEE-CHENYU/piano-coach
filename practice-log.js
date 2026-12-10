// Save locally before sending. A unique run and ordinal make retries and page exits idempotent.
const prefix='piano-journal-v1:',pending=new Map(),logs=new Set();
let flushing=false,timer,offset=null,writeProblem=false;
function readPending(){
    const rows=new Map(pending);
    try{for(let i=0;i<localStorage.length;i++){
        const k=localStorage.key(i);if(k?.startsWith(prefix)&&!rows.has(k))rows.set(k,JSON.parse(localStorage.getItem(k)));
    }}catch{}
    return [...rows.entries()].filter(([,v])=>v).sort(([,a],[,b])=>a.at-b.at||a.n-b.n);
}
function queue(row){
    const key=prefix+row.run+':'+row.n;pending.set(key,row);
    try{localStorage.setItem(key,JSON.stringify(row));}catch{}
    if(!timer)timer=setTimeout(()=>{timer=null;flush();},160);
}
async function flush(){
    if(flushing)return;
    flushing=true;
    try{
        for(;;){
            const batch=readPending().slice(0,24);if(!batch.length)break;
            const r=await fetch('/history-events',{method:'POST',headers:{'Content-Type':'application/json'},
                body:JSON.stringify(batch.map(([,v])=>v)),signal:AbortSignal.timeout(8000)});
            if(!r.ok)throw Error('history unavailable');
            for(const [k] of batch){pending.delete(k);try{localStorage.removeItem(k);}catch{}}
            if(batch.some(([,r])=>r.kind==='end'))window.dispatchEvent(new Event('practice-saved'));
        }
        writeProblem=false;
    }catch{writeProblem=true;}
    finally{flushing=false;const status=document.querySelector('[data-log-status]');if(status)status.textContent=writeProblem?'Practice history queued on this device':'Practice history';}
}
export function syncClock(s){if(Number.isFinite(s.now))offset=(s.wall??Date.now()/1000)-s.now;}
export function noteTime(mono){return Number.isFinite(mono)&&offset!==null?mono+offset:Date.now()/1000;}
export function annotate(run,source,data){
    if(run)queue({run,n:source==='camera'?1000000000:1000000001,at:Date.now()/1000,kind:'annotation',data:{source,...data}});
}
export class PracticeLog{
    constructor(){logs.add(this);}
    start(meta){this.end('changed');this.meta={...meta,...(window.pianoCalibration?{calibration:structuredClone(window.pianoCalibration)}:{})};this.id=crypto.randomUUID();this.n=0;this.shown=Date.now()/1000;}
    event(kind,data={},at=Date.now()/1000){
        if(!this.meta)return;
        if(!this.n){queue({run:this.id,n:this.n++,kind:'start',at:Math.min(this.shown,at),data:{...this.meta,shownAt:this.shown}});}
        queue({run:this.id,n:this.n++,kind,at,data});
    }
    end(reason,at=Date.now()/1000){
        if(this.n&&this.meta)this.event('end',{reason},at);
        this.meta=null;this.n=0;
    }
}
function beacon(){
    const batch=readPending().slice(0,16).map(([,r])=>r);
    if(batch.length)navigator.sendBeacon('/history-events',new Blob([JSON.stringify(batch)],{type:'application/json'}));
}
window.addEventListener('pagehide',()=>{for(const log of logs)log.end('page closed');beacon();});
window.addEventListener('online',flush);
function keepCaptureActive(){
    if(!document.hidden&&[...logs].some(log=>log.meta))
        fetch('/history-pulse',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(2500)}).catch(()=>{});
}
setInterval(keepCaptureActive,2500);
document.addEventListener('visibilitychange',keepCaptureActive);
setInterval(flush,4000);flush();
