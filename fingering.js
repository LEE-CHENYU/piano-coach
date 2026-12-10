// White-key positions start at middle C. Fingers are numbered independently.
export const fingers = ['thumb','index','middle','ring','little'];
export const roots = [6,2,5,1,4,2,3,6];
const rootsHomes = [3,1,1,1,1,1,1,3];
const labels = ['C4','D4','E4','F4','G4','A4','B4','C5'];

export function placement(keys, index) {
    const i=Math.min(index,keys.length-1);
    let start=1;
    if(keys.length>=4 && keys.every((k,j)=>k===roots[j])){
        start=rootsHomes[i];
    }else{
        for(const key of keys.slice(0,i+1)){
            if(key<start)start=key;
            if(key>start+4)start=key-4;
        }
    }
    return {start,target:keys[i],finger:keys[i]-start};
}

export function renderPlacement(container, keys, index, visible) {
    container.hidden=!visible;
    if(!visible)return;
    const {start,finger}=placement(keys,index);
    const label=document.createElement('p');
    label.textContent='Right hand · thumb on '+labels[start-1]+' (key '+start+')';
    const row=document.createElement('div');
    fingers.forEach((name,i)=>{
        const item=document.createElement('span');
        if(i===finger)item.className='press';
        const title=document.createElement('small');
        title.textContent=(i+1)+' · '+name;
        const key=document.createElement('b');
        key.textContent=labels[start+i-1]+' · key '+(start+i);
        item.append(title,key);row.append(item);
    });
    container.replaceChildren(label,row);
}
