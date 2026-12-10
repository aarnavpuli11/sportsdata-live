// Build an original, wearable jersey asset. No human mesh or network requests.
import * as T from 'three';

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const path=fileURLToPath(new URL('../public/models/jersey.glb',import.meta.url));
await mkdir(dirname(path),{recursive:true});
const doc={asset:{version:'2.0',generator:'SportsData Live / jersey'},scene:0,scenes:[{nodes:[0]}],nodes:[{name:'Basketball jersey',mesh:0}],meshes:[{primitives:[]}],materials:[],accessors:[],bufferViews:[],buffers:[]};
const parts=[];let size=0;
function add(bytes){
 const buf=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const index=doc.bufferViews.push({buffer:0,byteOffset:size,byteLength:buf.length})-1;
 const padding=(4-buf.length%4)%4;parts.push(buf,Buffer.alloc(padding));size+=buf.length+padding;return index;
}

function attr(a,n,indices=false){
 const d={bufferView:add(a),componentType:indices?5125:5126,count:a.length/n,type:['','SCALAR','VEC2','VEC3'][n]};
 if(!indices){d.min=Array(n).fill(Infinity);d.max=Array(n).fill(-Infinity);a.forEach((x,i)=>{d.min[i%n]=Math.min(x,d.min[i%n]);d.max[i%n]=Math.max(x,d.max[i%n])})}
 return doc.accessors.push(d)-1
}

function emit(g,material){
 g.computeVertexNormals();const {position,normal,uv}=g.attributes;
 doc.meshes[0].primitives.push({attributes:{POSITION:attr(position.array,3),NORMAL:attr(normal.array,3),TEXCOORD_0:attr(uv.array,2)},indices:attr(new Uint32Array(g.index.array),1,true),material})
}
for (const name of ['Front','Trim','Binding','Back']) {
  doc.materials.push({name,doubleSided:true,pbrMetallicRoughness:{metallicFactor:.03,roughnessFactor:.83}});
}
const N=144,M=148;
function point(u,t,side){
 const k=u*2-1,a=Math.abs(k),neck=Math.sqrt(Math.max(0,1-(a/.49)**2));
 const y=1.55-3.1*t-(1-t)**5*((side>0?.53:.16)*neck+.14*a*a)+.026*Math.sin(8*k)*t**6;
 const w=.91+.20*t+.145*Math.tanh((t-.275)*15)-.085*Math.sin(t*Math.PI);
 const x=w*k;
 // The two cloth panels follow one drape, separated by a narrow seam.
 const fold=.017*Math.sin(18*k+2*t)+.009*Math.cos(34*k-3*t)+.006*Math.sin(50*k+8*t);
 const depth=.038*Math.sqrt(1-k*k)+.021*Math.max(0,1-t/.32)*a;
 const shoulder=a>.49?Math.min(1,t*22):1;
 const drape=fold*(.58+.42*t)+.012*Math.sin(6*t+3*k);
 return new T.Vector3(x,y,drape+side*depth*shoulder);

}
function trim(points,r,mat){emit(new T.TubeGeometry(new T.CatmullRomCurve3(points),112,r,8,false),mat)}
for(const side of [1,-1]){
 let pos=[],uv=[],idx=[];
 for(let j=0;j<=M;j++)for(let i=0;i<=N;i++){
  const u=i/N,t=j/M,p=point(u,t,side);pos.push(...p.toArray());uv.push(side===1?u:1-u,(1.55-p.y)/3.1);
  if(i*j){const b=j*(N+1)+i;idx.push(b-N-2,b-1,b,b-N-2,b,b-N-1)}
 }
 if(side<0)idx.reverse();
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(idx);emit(g,side===1?0:3);
 for(let t of [0,.013,.023])trim(Array.from({length:101},(_,i)=>point(.255+i*.0049,t,side)),t===.013?.012:.009,t===.013?2:1)
 for(let u of [0,1])trim(Array.from({length:61},(_,i)=>point(u,i*.005,side)),.011,1)
}
doc.buffers=[{byteLength:size}];let json=Buffer.from(JSON.stringify(doc));json=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]);
const words=(...a)=>Buffer.from(new Uint32Array(a).buffer);
const glb=Buffer.concat([words(0x46546c67,2,28+json.length+size,json.length,0x4e4f534a),json,words(size,0x004e4942),...parts]);
await writeFile(path,glb);
const check=await readFile(path);
if(check.toString('ascii',0,4)!=='glTF'||check.readUInt32LE(8)!==check.length||!size)throw Error('Invalid GLB');
console.log('Jersey verified',path,check.length,'bytes');
