// Show recommendations after the practice journal confirms a finished take was saved.
class PracticePlanSummary extends HTMLElement {
    connectedCallback(){
        this.hidden=true;
        this.onSaved=async()=>{
            try{
                const r=await fetch('/history-next',{cache:'no-store',signal:AbortSignal.timeout(8000)});
                if(!r.ok)return;
                const {cards}=await r.json(), list=document.createElement('ul');
                for(const [key,label] of [['repair','Repair'],['extend','Extend'],['retest','Retest tomorrow']]){
                    const li=document.createElement('li'), link=document.createElement('a');
                    link.href=cards[key].href;link.textContent=cards[key].title;
                    li.append(label+' · ',link);list.append(li);
                }
                const summary=document.createElement('summary');summary.textContent='Your next practice plan';
                const details=document.createElement('details');details.append(summary,list);
                this.replaceChildren(details);this.hidden=false;
            }catch{}
        };
        window.addEventListener('practice-saved',this.onSaved);
    }
    disconnectedCallback(){window.removeEventListener('practice-saved',this.onSaved);}
}
customElements.define('practice-plan-summary',PracticePlanSummary);
