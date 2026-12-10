import * as T from './three.module.js';
import {GLTFLoader} from './assets/three/GLTFLoader.js';
import {RoomEnvironment} from './assets/three/RoomEnvironment.js';
import {RoundedBoxGeometry} from './assets/three/RoundedBoxGeometry.js';

const v = (x,y,z) => new T.Vector3(x,y,z);
const keyX = number => number - 4.5;
const unitScale = 43; // approximately one real white key per scene unit
const wrist = v(0,1.66,6.66);
const frontPadZ = [2.46,1.45,1.25,1.48,1.87];
const keyTravel = .095;
const approach = .45;
const hover = .16;
const travelAt = press => keyTravel*Math.max(0,(press-approach)/(1-approach));
const padHeight = press => hover*Math.max(0,1-press/approach)-travelAt(press);
const identity = new T.Quaternion();
const basis = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(v(0,1,0),v(0,0,1),v(1,0,0)));
const inverseBasis = basis.clone().invert();

function surface(color, roughness, metalness=0) {
    return new T.MeshStandardMaterial({color,roughness,metalness});
}

function numberedFace(number) {
    const canvas = document.createElement('canvas');
    canvas.width=128; canvas.height=128;
    const ctx=canvas.getContext('2d');
    ctx.font='500 84px Helvetica Neue, Arial';ctx.textAlign='center';
    ctx.fillStyle='#f4f4f2';ctx.fillText(number,64,94);
    const tex=new T.CanvasTexture(canvas);
    tex.colorSpace=T.SRGBColorSpace;
    const label=new T.Mesh(new T.PlaneGeometry(.66,.66),new T.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false}));
    label.rotation.x=-Math.PI/2;
    return label;
}

function buildKeyboard(scene) {
    function box(w,h,d,r,mat,x,y,z) {
        const mesh = new T.Mesh(new RoundedBoxGeometry(w,h,d,3,r),mat);
        mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;scene.add(mesh);
        return mesh;
    }
    const body=surface(0x202327,.29,.36), dark=surface(0x17191b,.23,.06);
    const whiteMat=surface(0xe7e6dc,.31,.025), liner=surface(0x393237,.98);
    box(27,.75,7.75,.13,body,0,-.75,-.3);
    box(27,.75,1.55,.08,body,0,.02,-3.73);
    box(26.8,.10,.085,.025,liner,0,.105,-2.98);
    const keys=[];
    for(let k=-8;k<=17;k++) {
        const white=box(.976,.55,5.97,.048,whiteMat.clone(),keyX(k),-.275,0);
        if(k>=1&&k<=8) {
            const label=numberedFace(k);
            label.position.set(keyX(k),.405,-3.62);
            scene.add(label);
            keys[k]=white;
        }
        if([0,1,3,4,5].includes(((k-1)%7+7)%7)){
            box(.55,.44,3.72,.055,dark,keyX(k)+.50,.22,-1.12);
        }
    }
    const marker=box(.85,.045,.15,.015,new T.MeshBasicMaterial({color:0x8fc8ff}),0,.43,-3.19);
    return {keys,marker};
}

// Shade the dorsal details in bind space, so nail beds and knuckle creases follow the skin.
function applySkinDetail(material, model) {
    const bonePoint = name => {
        const p=model.getObjectByName(name).position;
        return v(p.z,p.x,p.y).multiplyScalar(1000);
    };
    const glsl = p => 'vec3('+p.toArray().map(n=>n.toFixed(4)).join(',')+')';
    const features=[];
    for(const [i,name] of ['thumb','index-finger','middle-finger','ring-finger','pinky-finger'].entries()){
        const tip=bonePoint(name+'-tip'),distal=bonePoint(name+'-phalanx-distal');
        const dir=tip.clone().sub(distal).normalize();
        const up=i===0?v(-.8,.6,0):v(0,1,0);
        const across=dir.clone().cross(up).normalize();
        const normal=across.clone().cross(dir).normalize();
        const center=distal.clone().lerp(tip,.91);
        features.push('nailDetail(p,'+glsl(center)+','+glsl(dir)+','+glsl(across)+','+glsl(normal)+','+
            (i===4?'4.05':'4.95')+','+(i===0?'7.3':'6.2')+',nail,rim);');
        for(const joint of (i===0?['distal']:['intermediate','distal'])){
            const c=bonePoint(name+'-phalanx-'+joint);
            features.push('crease += wrinkle(p,'+glsl(c)+','+glsl(dir)+','+glsl(across)+','+glsl(normal)+');');
        }
    }
    material.onBeforeCompile=shader=>{
        shader.vertexShader='varying vec3 bindSkin;\n'+shader.vertexShader.replace('#include <begin_vertex>',
            '#include <begin_vertex>\n bindSkin = position.zxy * 1000.0;');
        shader.fragmentShader=`
varying vec3 bindSkin;
float grain(vec3 p){return fract(sin(dot(p,vec3(24.7,9.2,81.1)))*4216.17);}
void nailDetail(vec3 p,vec3 c,vec3 d,vec3 a,vec3 n,float w,float h,inout float nail,inout float rim){
    vec3 q=p-c;float x=dot(q,a)/w;float y=dot(q,d)/h;
    float shape=pow(abs(x),2.7)+pow(abs(y),3.0);
    float dorsal=smoothstep(1.0,3.8,dot(q,n));
    nail=max(nail,(1.0-smoothstep(.84,1.04,shape))*dorsal);
    rim=max(rim,(1.0-smoothstep(.55,1.02,shape))*smoothstep(.60,.89,y)*dorsal);
}
float wrinkle(vec3 p,vec3 c,vec3 d,vec3 a,vec3 n){
    vec3 q=p-c;float x=dot(q,a),y=dot(q,d)+.068*x*x;
    return exp(-.043*x*x)*smoothstep(1.8,4.0,dot(q,n))*
        (.7*exp(-3.0*y*y)+.42*exp(-2.5*(y-1.75)*(y-1.75))+.3*exp(-2.1*(y+1.8)*(y+1.8)));
}
`+shader.fragmentShader.replace('#include <color_fragment>',`
#include <color_fragment>
vec3 p=bindSkin;float nail=0.0,rim=0.0,crease=0.0;
`+features.join('\n')+`
float pores=grain(floor(p*1.8));
float mottling=sin(p.x*.17+p.z*.13)*sin(p.y*.19-p.z*.11);
diffuseColor.rgb *= (1.0+.021*mottling+.025*(pores-.5)-.24*crease);
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.61,.335,.285),nail*.83);
diffuseColor.rgb+=vec3(.16,.14,.12)*rim;
`).replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.32,nail);');
    };
}
// The WebXR hand stores joint poses as siblings, all expressed in the armature's frame.
async function buildHand(scene) {
    const {scene:model} = await new GLTFLoader().loadAsync('/assets/right-hand.glb');
    const root = new T.Group();
    root.add(model); scene.add(root); model.scale.setScalar(unitScale);
    model.quaternion.copy(basis);
    const wristBone=model.getObjectByName('wrist');
    const wristRest=wristBone.position.clone();
    model.position.copy(wrist).sub(wristRest.clone().applyQuaternion(basis).multiplyScalar(unitScale));
    const bindPoint = bone => bone.position.clone().sub(wristRest).applyQuaternion(basis).multiplyScalar(unitScale).add(wrist);
    const skin=new T.MeshPhysicalMaterial({color:0xb6806b,roughness:.60,metalness:0,
        clearcoat:.08,clearcoatRoughness:.56,sheen:.17,sheenColor:0xe9bba6,sheenRoughness:.79});
    applySkinDetail(skin,model);
    model.traverse(obj=>{if(obj.isMesh){obj.material=skin;obj.castShadow=true;obj.receiveShadow=true;obj.frustumCulled=false;}});
    // A tapered knit cuff overlaps the mesh at the wrist and extends beyond the player's edge.
    const sleeveMat=surface(0x343c46,.94);
    const knitCanvas=document.createElement('canvas');knitCanvas.width=256;knitCanvas.height=64;
    const knit=knitCanvas.getContext('2d');
    for(let x=0;x<256;x++)for(let y=0;y<64;y++){
        const value=Math.round(108+32*Math.cos(x*.79)+18*Math.cos(y*.98+x*.76));
        knit.fillStyle='rgb('+[value,value,value].join(',')+')';knit.fillRect(x,y,1,1);
    }
    const fabric=new T.CanvasTexture(knitCanvas);fabric.wrapS=fabric.wrapT=T.RepeatWrapping;
    fabric.repeat.set(4,3);sleeveMat.bumpMap=fabric;sleeveMat.bumpScale=.022;
    const fabricShape=new T.CylinderGeometry(1.22,1,5.8,80,54);
    const fabricPositions=fabricShape.attributes.position;
    for(let i=0;i<fabricPositions.count;i++){
        const y=fabricPositions.getY(i), x=fabricPositions.getX(i), z=fabricPositions.getZ(i);
        const angle=Math.atan2(x,z);
        const fold=1+.045*Math.cos(y*4.9+2*Math.sin(angle))+.023*Math.sin(y*8.1+angle);
        fabricPositions.setXYZ(i,x*fold,y,z*fold);
    }
    fabricShape.computeVertexNormals();
    const cuff=new T.Mesh(fabricShape,sleeveMat);
    cuff.rotation.x=Math.PI/2;cuff.scale.set(1.27,1,.94);
    cuff.position.copy(wrist).add(v(.04,.01,3.11));cuff.castShadow=true;root.add(cuff);
    const hem=new T.Mesh(new T.TorusGeometry(1,.065,12,64),sleeveMat);
    hem.scale.set(1.28,.95,1);hem.position.copy(wrist).add(v(.04,.01,.23));root.add(hem);
    const chains=['thumb','index','middle','ring','pinky'].map((name,f)=>{
        const names=f===0?['thumb-metacarpal','thumb-phalanx-proximal','thumb-phalanx-distal','thumb-tip']:
            ['phalanx-proximal','phalanx-intermediate','phalanx-distal','tip'].map(s=>name+'-finger-'+s);
        const bones=names.map(n=>model.getObjectByName(n)), rest=bones.map(bindPoint);
        return {bones,rest,rot:bones.map(b=>b.quaternion.clone()),
            length:rest.slice(1).map((p,i)=>p.distanceTo(rest[i]))};
    });
    const padOffsets=chains.map(()=>v(0,0,0));
    function pose(f,press,offset=f-2,black=false) {
        const {bones,rest,rot,length:[first,second,last]}=chains[f];
        const anchor=rest[0];
        // Thumb travels across the keyboard; the other four curl towards the palm.
        const distalDirection=(f===0?v(-.66,-.42,-.63):v(.035,-.79,-.61)).normalize();
        const tip=v(offset,padHeight(press)+(black?.44:0),black?.25:frontPadZ[f]).sub(padOffsets[f]);
        const distal=tip.clone().addScaledVector(distalDirection,-last);
        const axis=distal.clone().sub(anchor), distance=axis.length();axis.normalize();
        const along=(first**2-second**2+distance**2)/(2*distance);
        const arc=v(0,1,0).addScaledVector(axis,-axis.y).normalize();
        const middle=anchor.clone().addScaledVector(axis,along).addScaledVector(arc,Math.sqrt(Math.max(0,first**2-along**2)));
        const points=[anchor,middle,distal,tip];
        let rotation=identity;
        bones.forEach((bone,i)=>{
            bone.position.copy(points[i]).sub(wrist).multiplyScalar(1/unitScale).applyQuaternion(inverseBasis).add(wristRest);
            if(i<3) {
                const from=rest[i+1].clone().sub(rest[i]).normalize().applyQuaternion(inverseBasis);
                const to=points[i+1].clone().sub(points[i]).normalize().applyQuaternion(inverseBasis);
                rotation=new T.Quaternion().setFromUnitVectors(from,to);
            }
            bone.quaternion.copy(rotation).multiply(rot[i]);
        });
    }
    // Measure the lowest skinned vertex of each distal pad in keyboard coordinates.
    // These offsets convert a target on the visible contact surface to a joint target.
    let mesh;
    model.traverse(object=>{if(object.isSkinnedMesh)mesh=object;});
    const {skinIndex,skinWeight,position}=mesh.geometry.attributes;
    const pads=chains.map(()=>[]);
    for(let i=0;i<position.count;i++){
        let biggest=0;
        for(let k=1;k<4;k++)if(skinWeight.getComponent(i,k)>skinWeight.getComponent(i,biggest))biggest=k;
        const bone=mesh.skeleton.bones[skinIndex.getComponent(i,biggest)];
        const finger=chains.findIndex(c=>c.bones.slice(-2).includes(bone));
        if(finger>=0)pads[finger].push(i);
    }
    for(let iteration=0;iteration<3;iteration++){
        chains.forEach((_,f)=>pose(f,1));
        root.updateMatrixWorld(true);
        for(let f=0;f<5;f++){
            const low=v(0,Infinity,0);
            for(const i of pads[f]){
                const point=mesh.localToWorld(mesh.getVertexPosition(i,new T.Vector3()));
                if(point.y<low.y)low.copy(point);
            }
            padOffsets[f].add(low.sub(v(f-2,padHeight(1),frontPadZ[f])));
        }
    }
    return {root,pose};
}

export function pianoX(pitch){
    return Math.floor(pitch/12)*7+[0,.5,1,1.5,2,3,3.5,4,4.5,5,5.5,6][pitch%12]-35;
}

function concertKeyboard(scene){
    const keys=new Map(),white=surface(0xe7e6dc,.31),black=surface(0x17191b,.25);
    const slab=new T.Mesh(new T.BoxGeometry(53,.6,7.3),surface(0x202327,.3));
    slab.position.set((pianoX(21)+pianoX(108))/2,-.65,-.3);scene.add(slab);
    for(let pitch=21;pitch<=108;pitch++){
        const x=pianoX(pitch),raised=!Number.isInteger(x);
        const geo=raised?new RoundedBoxGeometry(.55,.44,3.72,2,.05):new RoundedBoxGeometry(.976,.55,5.97,2,.048);
        const key=new T.Mesh(geo,(raised?black:white).clone());
        key.position.set(x,raised?.22:-.275,raised?-1.12:0);
        key.userData.base=key.material.color.clone();key.userData.y=key.position.y;
        key.castShadow=true;key.receiveShadow=true;scene.add(key);keys.set(pitch,key);
        if(pitch%12===0){
            const label=numberedFace('C'+(Math.floor(pitch/12)-1));label.scale.setScalar(1.35);
            label.position.set(x,.03,-3.4);scene.add(label);
        }
    }
    return keys;
}

function concertMotion(scene,status){
    const keys=concertKeyboard(scene),rigs={};
    let viewCenter,viewWidth;
    const colors={right:new T.Color(0x89c7ff),left:new T.Color(0xe5b57c)};
    Promise.all(['right','left'].map(async side=>{
        rigs[side]=await buildHand(scene);
        if(side==='left')rigs.left.root.scale.x=-1;
    })).then(()=>status.textContent='').catch(()=>status.textContent='Follow the highlighted keys and score below.');
    return (state,camera,w,h,snap)=>{
        for(const key of keys.values()){
            key.material.color.copy(key.userData.base);key.position.y=key.userData.y;
        }
        const locations=[];
        for(const side of ['right','left']){
            const part=state.parts[side],rig=rigs[side],direction=side==='right'?1:-1;
            if(rig)rig.root.visible=Boolean(part);
            if(!part)continue;
            const center=part.center;
            locations.push(center);
            if(rig)rig.root.position.set(center,part.lift||0,0);
            for(let f=0;f<5;f++){
                const pitch=part.slots[f],down=part.pressed.includes(f);
                const offset=((part.xs?.[f]??pianoX(pitch))-center)*direction;
                if(rig)rig.pose(f,down?1:0,offset,!Number.isInteger(pianoX(pitch)));
                if(down && keys.has(pitch)){
                    const key=keys.get(pitch);key.material.color.copy(colors[side]);
                    key.position.y-=keyTravel;
                }
            }
        }
        const lo=Math.min(...locations),hi=Math.max(...locations);
        const mid=locations.length?(lo+hi)/2:0;
        const width=Math.max(14,8.6*w/h,locations.length?hi-lo+11:16);
        const follow=state.playing?snap:1;
        viewCenter=(viewCenter??mid)+follow*(mid-(viewCenter??mid));
        viewWidth=Math.max(width,(viewWidth??width)+follow*(width-(viewWidth??width)));
        camera.left=-viewWidth/2;camera.right=viewWidth/2;camera.top=viewWidth*h/w/2;camera.bottom=-camera.top;camera.updateProjectionMatrix();
        camera.position.set(viewCenter+(state.overhead?0:2.2),state.overhead?15:11,state.overhead?.35:8.5);
        camera.lookAt(viewCenter,.1,1.15);
    };
}

export function startScene(getState,{concert=false}={}) {
    const canvas=document.querySelector('canvas'), status=document.getElementById('modelState');
    let renderer;
    try {renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'low-power'})}
    catch {status.textContent=concert?'3D unavailable. Follow the score and finger numbers below.':'3D unavailable. Follow the numbered phrase below.';return;}
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));
    renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
    renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=.94;
    const scene=new T.Scene();scene.background=new T.Color(0x262b30);
    const room=new RoomEnvironment();
    const pmrem=new T.PMREMGenerator(renderer), map=pmrem.fromScene(room,.055);
    scene.environment=map.texture;room.dispose();pmrem.dispose();
    const sky=new T.HemisphereLight(0xe7efff,0x4a4140,.52);scene.add(sky);
    const light=new T.DirectionalLight(0xfff1e2,2.45);
    light.position.set(-5,10,3);light.castShadow=true;light.shadow.mapSize.set(2048,2048);
    Object.assign(light.shadow.camera,{left:-9,right:9,top:9,bottom:-9,far:32});
    light.shadow.normalBias=.025;light.shadow.bias=-.00025;scene.add(light);
    const floor=new T.Mesh(new T.PlaneGeometry(150,150),surface(0x262b30,.98));
    floor.rotation.x=-Math.PI/2;floor.position.y=-1.16;floor.receiveShadow=true;scene.add(floor);
    const playConcert=concert?concertMotion(scene,status):null;
    const {keys,marker}=concert?{}:buildKeyboard(scene);
    let hand=null;
    if(!concert)buildHand(scene).then(h=>{hand=h;status.textContent=''}).catch(()=>{status.textContent='Hand model unavailable. Follow the blue key.'});
    const camera=new T.OrthographicCamera(-7,7,4,-4,.1,100);
    const reduced=matchMedia('(prefers-reduced-motion: reduce)');
    const ivory=new T.Color(0xe7e6dc), blue=new T.Color(0x91bad2);
    const look=v(0,.12,-.6);
    let view=0,center=null,previous=performance.now(),lastWidth=0,lastHeight=0;
    const weights=[0,0,0,0,0];
    function render(t){
        requestAnimationFrame(render);
        if(document.hidden || (concert && document.body.classList.contains('taking')))return;
        const elapsed=Math.min(.12,(t-previous)/1000);previous=t;
        const state=getState(), snap=reduced.matches?1:1-Math.exp(-elapsed*13);
        const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
        if(w!==lastWidth||h!==lastHeight){
            renderer.setSize(w,h,false);
            const width=Math.max(10.6,7.65*w/h);
            camera.left=-width/2;camera.right=width/2;camera.top=width*h/w/2;camera.bottom=-camera.top;
            camera.updateProjectionMatrix();lastWidth=w;lastHeight=h;
        }
        if(concert){playConcert(state,camera,w,h,snap);renderer.render(scene,camera);return;}
        view+=((state.overhead?1:0)-view)*snap;
        camera.position.set(3.6*(1-view),10+5*view,8.5*(1-view)+.24);
        camera.lookAt(look);
        const destination=keyX(state.start+2);
        if(center===null)center=destination;
        let lift=0;
        if(Math.abs(center-destination)>.0001){
            // Release before crossing adjacent keys. During translation every pad is above the black keys.
            weights.fill(0);
            center+=(destination-center)*(reduced.matches?1:1-Math.exp(-elapsed*12));
            if(Math.abs(center-destination)<.015)center=destination;
            else lift=.64;
        }
        const press=state.guiding && !lift?(reduced.matches?1:.5+.5*Math.cos(t/390)):0;
        if(hand){
            hand.root.visible=state.guiding;hand.root.position.set(center,lift,0);
            for(let f=0;f<5;f++){
                weights[f]+=((f===state.target-state.start?press:0)-weights[f])*snap;
                if(state.guiding)hand.pose(f,weights[f]);
            }
        }
        keys.forEach((mesh,k)=>{
            const finger=k-state.start, weight=state.guiding && !lift && hand ? (weights[finger]||0) : 0;
            mesh.material.color.copy(state.guiding&&k===state.target?blue:ivory);
            mesh.position.y=-.275-travelAt(weight);
        });
        marker.visible=state.guiding;marker.position.set(keyX(state.target),.42,-3.16);
        renderer.render(scene,camera);
    }
    requestAnimationFrame(render);
}
