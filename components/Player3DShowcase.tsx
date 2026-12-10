'use client';

import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Environment, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import styles from './Showcase.module.css';

import { applyUniform, type Uniform } from './jerseyTexture';
const asset = '/models/jersey.glb';
useGLTF.preload(asset);
const W = 47, H = 61, step = 1 / 120;
const clamp = THREE.MathUtils.clamp;

// Rest-space positions let the collar, trim and front panel share the same
// spring field without splitting seams or changing the cached GLB.
function makeFabric(source: THREE.Group) {
  const object = source.clone(true);
  const bounds = new THREE.Box3().setFromObject(object);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const panels: (() => void)[] = [];
  const dispose: (() => void)[] = [];
  const depth = new Float32Array(W * H), velocity = depth.slice();
  const hand = {x:0, y:0, active:false, pressed:false, direction:1};
  let energy = 0, twist=0, rebound=0, phase=0;
  function billow(delta:number, dt:number) {
    // The shoulders follow the hand. Air resistance delays the loose hem.
    twist=clamp(twist-delta*.58,-.62,.62);
    for(let t=0;t<dt;t+=step){
      const h=Math.min(step,dt-t);
      rebound+=(-104*twist-12*rebound)*h;
      twist+=rebound*h;
    }
    phase+=dt*9;
  }
  function settle(){twist=rebound=phase=0}
  object.traverse(mesh => {
    if (!(mesh instanceof THREE.Mesh)) return;
    const g: THREE.BufferGeometry = mesh.geometry = mesh.geometry.clone();
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    pos.setUsage(THREE.DynamicDrawUsage);
    const rest = pos.array.slice();
    const cells = new Uint16Array(pos.count), u = new Float32Array(pos.count), v = u.slice();
    for (let i=0;i<pos.count;i++) {
      const x = clamp((pos.getX(i)-bounds.min.x)/size.x,0,1)*(W-1.001);
      const y = clamp((pos.getY(i)-bounds.min.y)/size.y,0,1)*(H-1.001);
      cells[i] = Math.floor(y)*W + Math.floor(x);
      u[i] = x%1; v[i] = y%1;
    }
    panels.push(() => {
      for (let i=0;i<pos.count;i++) {
        const j=cells[i], a=u[i], b=v[i];
        const d=(1-b)*((1-a)*depth[j]+a*depth[j+1])+b*((1-a)*depth[j+W]+a*depth[j+W+1]);
        const x=rest[i*3]-center.x, z=rest[i*3+2]-center.z+d;
        const drop=1-(Math.floor(j/W)+b)/(H-1);
        const loose=drop*drop, angle=twist*(.09*drop+.91*loose);
        const c=Math.cos(angle), s=Math.sin(angle);
        const ripple=loose*twist*Math.sin(9*x-6*drop+phase);
        pos.setXYZ(i,center.x+x*c+z*s+.09*angle,
          rest[i*3+1]+loose*twist*twist*(.12+.14*x*x)+.04*ripple,
          center.z+z*c-x*s+.12*ripple);
      }
      pos.needsUpdate=true;
      g.computeVertexNormals();
    });
    dispose.push(()=>g.dispose());
  });
  function integrate() {
    energy = 0;
    for(let y=1;y<H-1;y++) for(let x=1;x<W-1;x++) {
      const i=y*W+x, z=depth[i];
      const near=depth[i-1]+depth[i+1]+depth[i-W]+depth[i+W]-4*z;
      const dist=(x-hand.x)**2+(y-hand.y)**2;
      const pressure=hand.active && dist<180 ? (hand.pressed?62:38)*hand.direction*Math.exp(-dist/20) : 0;
      velocity[i] += (near*1020 - 225*z - 20*velocity[i] - pressure)*step;
      energy=Math.max(energy,Math.abs(velocity[i]));
    }
    for(let i=0;i<depth.length;i++) depth[i]+=velocity[i]*step;
  }
  return {object,center,hand,panels,integrate,dispose,billow,settle,
    get moving(){return energy>.002 || Math.abs(twist)+Math.abs(rebound)>.001},bounds,size};
}

function Jersey({player}:{player:Uniform}) {
  const {scene} = useGLTF(asset);
  const fabric = useMemo(()=>makeFabric(scene),[scene]);
  const invalidate=useThree(s=>s.invalidate);
  const view=useThree(s=>s.size);
  const {hand,object,center,bounds,size}=fabric;
  useEffect(()=>()=>fabric.dispose.forEach(fn=>fn()),[fabric]);
  useEffect(()=>applyUniform(object,player,invalidate),[object,player,invalidate]);
  const pivot=useRef<THREE.Group>(null);
  const turn=useRef({orientation:new THREE.Quaternion(),delta:new THREE.Quaternion(),axis:new THREE.Vector3(),wind:0,reduced:false,speed:0,id:null as number|null,x:0,y:0,time:0});
  const canvas=useThree(s=>s.gl.domElement);
  useEffect(()=>{
    const state=turn.current;
    state.orientation.identity();state.wind=state.speed=0; fabric.settle(); state.id=null; hand.active=false;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)');
    function motion(){state.reduced=reduced.matches;if(state.reduced){state.speed=0;fabric.settle();invalidate()}}
    motion();reduced.addEventListener('change',motion);
    function down(e:PointerEvent){
      if(e.button!==0 || state.id!==null)return;
      canvas.setPointerCapture(e.pointerId);
      state.id=e.pointerId;state.x=e.clientX;state.y=e.clientY;state.time=e.timeStamp;state.speed=0;
    }
    function move(e:PointerEvent){
      if(e.pointerId!==state.id)return;
      const dx=(e.clientX-state.x)/canvas.clientWidth;
      const dy=(e.clientY-state.y)/canvas.clientHeight;
      const angle=Math.hypot(dx,dy)*Math.PI*1.9;
      if(!angle)return;
      state.axis.set(dy,dx,0).normalize();
      rotate(angle);hand.active=false;
      state.speed=clamp(angle*1000/Math.max(10,e.timeStamp-state.time),-8,8);
      state.time=e.timeStamp;state.x=e.clientX;state.y=e.clientY;
      invalidate();
    }
    function up(e:PointerEvent){
      if(e.pointerId!==state.id)return;
      if(e.type!=='pointerup'||e.timeStamp-state.time>80||reduced.matches)state.speed=0;
      state.id=null;hand.active=false;hand.pressed=false;invalidate();
    }
    function reset(){fabric.settle();state.orientation.identity();state.wind=state.speed=0;invalidate()}
    function key(e:KeyboardEvent){
      if(e.key==='Home'){e.preventDefault();reset()}
      const x=Number(e.key==='ArrowDown')-Number(e.key==='ArrowUp');
      const y=Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft');
      if(x||y){
        e.preventDefault();state.speed=0;state.axis.set(x,y,0);rotate(.25);invalidate();
      }
    }
    canvas.tabIndex=0;
    canvas.setAttribute('aria-label','Jersey. Drag or use arrow keys to rotate. Double-click or press Home to reset.');
    canvas.addEventListener('pointerdown',down);
    canvas.addEventListener('pointermove',move);
    canvas.addEventListener('pointerup',up);
    canvas.addEventListener('pointercancel',up);
    canvas.addEventListener('lostpointercapture',up);
    canvas.addEventListener('dblclick',reset);
    canvas.addEventListener('keydown',key);
    return ()=>{
      reduced.removeEventListener('change',motion);
      canvas.removeEventListener('pointerdown',down);
      canvas.removeEventListener('pointermove',move);
      canvas.removeEventListener('pointerup',up);
      canvas.removeEventListener('pointercancel',up);
      canvas.removeEventListener('lostpointercapture',up);
      canvas.removeEventListener('dblclick',reset);
      canvas.removeEventListener('keydown',key);
    };
  },[canvas,hand,invalidate,player,fabric]);

  // Compose each gesture in screen space, even after a full flip.
  function rotate(angle:number){
    const state=turn.current;
    state.orientation.premultiply(state.delta.setFromAxisAngle(state.axis,angle)).normalize();
    state.wind+=angle*(Math.abs(state.axis.y)>=Math.abs(state.axis.x)?state.axis.y:state.axis.x);
  }

  function press(e:ThreeEvent<PointerEvent>) {
    e.stopPropagation();
    if(turn.current.id!==null && e.type==='pointermove' && Math.abs(turn.current.speed)>.2) return;
    hand.direction=1-2*(turn.current.orientation.x**2+turn.current.orientation.y**2);
    const p=object.worldToLocal(e.point.clone());
    hand.x=(p.x-bounds.min.x)/size.x*(W-1);
    hand.y=(p.y-bounds.min.y)/size.y*(H-1);
    hand.active=true;
    hand.pressed=!!e.buttons;
    invalidate();
  }
  function release(){hand.active=false; hand.pressed=false; invalidate()}
  useFrame((_,dt)=>{
    const state=turn.current;
    if (state.id===null && Math.abs(state.speed)>.015) {
      rotate(state.speed*Math.min(dt,.04));
      state.speed*=Math.exp(-6*dt);
      invalidate();
    }
    if(!state.reduced) fabric.billow(state.wind,Math.min(dt,.05));
    state.wind=0;
    if (pivot.current) {
      const group=pivot.current;
      group.quaternion.copy(state.orientation);
      group.updateMatrix();
      const m=group.matrix.elements, k=group.scale.x;
      // Reserve space for corners and fabric folds when the shirt tilts.
      const span=(i:number)=>(Math.abs(m[i])*size.x+Math.abs(m[i+4])*size.y+Math.abs(m[i+8])*.46)/k;
      group.scale.setScalar(Math.min(view.height/(114*size.y),view.width/(119*size.x),
        view.width/(106*span(0)),view.height/(106*span(1))));
    }
    const n=clamp(Math.round(dt/step),1,6);
    for(let i=0;i<n;i++) fabric.integrate();
    fabric.panels.forEach(update=>update());
    if(fabric.moving) invalidate();
  });
  return <group ref={pivot} scale={Math.min(view.height/(114*size.y),view.width/(119*size.x))}>
    <primitive object={object} position={[-center.x,-center.y,-center.z]}
      onPointerMove={press} onPointerDown={press} onPointerOut={release}
      onPointerCancel={release} onPointerUp={release}/>
  </group>;
}

export default function Player3DShowcase({player}:{player:Uniform}){
  return <div className={styles.fabric}>
    <Canvas frameloop="demand" dpr={[1,2]} gl={{antialias:true,alpha:true}}
      orthographic camera={{position:[0,0,6],zoom:100}}>
      <directionalLight position={[-3,3,4]} intensity={2.5} />
      <spotLight position={[2,3,-3]} intensity={88} angle={.85} penumbra={.35} color="#dae5f1"/>
      <Suspense fallback={null}>
        <Environment preset="city" extensions={loader=>loader.setPath('/models/')} environmentIntensity={.8}/>
        <Jersey player={player}/>
      </Suspense>
    </Canvas>
    <span className={styles.hint}>↔ &nbsp; Drag to spin</span>
  </div>;
}
