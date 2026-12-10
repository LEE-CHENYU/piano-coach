class CamoLight extends HTMLElement{
    connectedCallback(){
        if(this.firstChild)return;
        this.innerHTML='<label>Camera flashlight <input type="range" min="0" max="100" step="5" disabled></label> <output>Checking…</output> <button type="button">Refresh</button><p role="status"></p>';
        const input=this.querySelector('input'),out=this.querySelector('output'),msg=this.querySelector('p'),button=this.querySelector('button');
        const request=async value=>{
            input.disabled=button.disabled=true;
            try{
                const r=await fetch('/camo-light',value===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({level:value})});
                if(!r.ok)throw Error();
                const state=await r.json();
                if(state.available){input.value=state.level;out.value=state.level?state.level+'%':'Off';input.disabled=false;msg.textContent='';}
                else {out.value='Unavailable';msg.textContent=state.message;}
            }catch{out.value='Unavailable';msg.textContent='Open Camo Studio and check its Video adjustments.';}
            button.disabled=false;
        };
        input.oninput=()=>out.value=Number(input.value)?input.value+'%':'Off';
        input.onchange=()=>request(Number(input.value));button.onclick=()=>request();request();
    }
}
customElements.define('camo-light',CamoLight);
