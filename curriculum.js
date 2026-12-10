// Key numbers run from middle C up through the C one octave above.
export const notes = ['C4','D4','E4','F4','G4','A4','B4','C5'];
export const pitches = [60,62,64,65,67,69,71,72];
const roots = [6,2,5,1,4,2,3,6];
const quarter = length => Array(length).fill(1);

export const stages = [
  {title:'Find your place', short:'Key numbers', prompt:'Find two black keys near the middle. The white key immediately to their left is middle C, key 1. Rest your right thumb there. Count up to key 5 with your little finger.',
   task:'Play four numbered keys. Take as long as you need.', form:'numbers', keys:[1,3,2,5]},
  {title:'Give each key a name', short:'Letter names', prompt:'From middle C, the white keys read C D E F G A B C. Say the letter before you play it. C4 is middle C; C5 is the next C up. Slide your hand right when a note is beyond your little finger.',
   task:'Play the letters in the indicated octave, without number hints.', form:'letters',keys:[1,3,5,8,7,6,4,2]},
  {title:'Read three landmarks', short:'Staff landmarks', prompt:'The treble staff has five lines. Middle C sits on a short extra line underneath. E is on the bottom line. G is on the second line from the bottom. Find the line through the middle of the notehead.',
   task:'Read C, E and G from the staff without letter labels.', form:'staff',keys:[1,3,5,3]},
  {title:'Follow steps and skips', short:'Reading by interval', prompt:'From a line to the next space is one step: move to the next white key. Line to the next line (or space to space) is a skip: pass over one white key. A lower mark means move left.',
   task:'Read two short bars, following their shape from a landmark.', form:'staff',keys:[3,4,5,3,4,6,7,8]},
  {title:'Keep a pulse', short:'Rhythm', prompt:'A filled note with a stem gets one beat here. An open note with a stem gets two. Say “one, two, three, four” evenly. For a two-beat note, let the first beat sound and wait through the second before the next attack.',
   task:'Read two bars at a steady, comfortable pulse. Listen first if you like.', form:'staff',keys:[1,2,3,5,4,3],beats:[1,1,2,2,1,1], timed:true},
  {title:'Read a phrase on your own', short:'Foundation check', prompt:'Read the eight chord roots from the Passacaglia study. Before starting, locate the first note and look ahead to the biggest jump. A second check gives you an unfamiliar phrase to read.',
   task:'Play the familiar study, then a fresh reading at your own tempo.', form:'staff',keys:roots,timed:true},
];

function shuffle(seq) {
  const items=[...seq];
  for(let i=items.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [items[i],items[j]]=[items[j],items[i]];
  }
  return items;
}
function walk() {
  const out=[shuffle([1,3,5])[0]];
  while(out.length<8){
    const prev=out.at(-1);
    const choices=[-2,-1,1,2].map(d=>prev+d).filter(k=>k>=1&&k<=8);
    out.push(shuffle(choices)[0]);
  }
  return out;
}
export function makePhrase(level,check,passes,exclude=[]) {
  const stage=stages[level];
  const fixed=!check || (level===5 && passes===0);
  for(let attempt=0;attempt<100;attempt++){
    let keys=stage.keys.slice(), beats=stage.beats?.slice()||quarter(keys.length);
    if(!fixed){
      if(level===0)keys=shuffle([1,2,3,4,5]).slice(0,4);
      if(level===1)keys=shuffle([1,2,3,4,5,6,7,8]);
      if(level===2)keys=[...shuffle([1,3,5]),shuffle([1,3,5])[0]];
      if(level===3||level===5)keys=walk();
      if(level===4){keys=walk().slice(0,6);beats=shuffle([1,1,2]).concat(shuffle([1,1,2]));}
    }
    const id=keys.join('')+'/'+beats.join('');
    if(fixed||!exclude.includes(id))return {keys,beats,id};
  }
  throw Error('Could not generate a fresh phrase');
}
export function evaluate(phrase,take,timed) {
  const want=phrase.keys.map(k=>pitches[k-1]);
  const diff=want.findIndex((n,i)=>n!==take[i]?.note);
  if(diff!==-1 || want.length!==take.length){
    const i=diff===-1?want.length:diff;
    const key=pitches.indexOf(take[i]?.note)+1;
    const names=['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
    const actual=take[i]?.note;
    const heard=actual===undefined?'the take ended':('you played '+(key?notes[key-1]:names[actual%12]+(Math.floor(actual/12)-1)));
    return {pass:false,text:i===want.length?'The pitches were correct through the end. I heard extra notes afterward.':
      'At note '+(i+1)+', the target was '+notes[phrase.keys[i]-1]+'; '+heard+'. Try that transition slowly.'};
  }
  if(!timed)return {pass:true,text:'Every pitch was in order.'};
  const spacing=take.slice(1).map((e,i)=>(e.t-take[i].t)/phrase.beats[i]);
  const sorted=[...spacing].sort((a,b)=>a-b);
  const mid=Math.floor(sorted.length/2);
  const pulse=sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;
  if(pulse<=0)return {pass:false,text:'Separate each note so the pulse is audible.'};
  const off=spacing.findIndex(t=>Math.abs(t/pulse-1)>.30);
  if(off!==-1)return {pass:false,text:'All pitches were correct. After note '+(off+1)+', the next note came '+(spacing[off]<pulse?'early':'late')+'. Count '+phrase.beats[off]+' beat(s) there.'};
  return {pass:true,text:'All pitches in order, with steady note spacing at about '+Math.round(60/pulse)+' BPM.'};
}
