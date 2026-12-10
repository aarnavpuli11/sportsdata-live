import * as THREE from 'three';

export type Uniform = {name:string; number:string; team:string; teamId:string; season:string};
const colors:Record<string,string> = {
  ATL:'aa1e32 ffce41', BKN:'16171a ffffff', BOS:'006844 ffffff', CHA:'16244c 00bbbc',
  CHI:'ae102d 17181b', CLE:'711036 f5b342', DAL:'0b3963 46a0dc', DEN:'102341 fdb827',
  DET:'124582 f5314b', GSW:'154391 ffcd36', HOU:'b51639 cfd1d4', IND:'142e50 ffc74a',
  LAC:'162a4c e32142', LAL:'502785 fdb927', MEM:'172942 86b8df', MIA:'17181b a71940',
  MIL:'10412e efe1bf', MIN:'112746 79c64c', NOP:'112a49 c4a76a', NYK:'174e9a f88831',
  OKC:'09679f f4783a', ORL:'145b97 b4c5ce', PHI:'104b9d eb3044', PHX:'342365 ef7034',
  POR:'151619 e73944', SAS:'20242a bdc5cf', SAC:'502d84 aab0bc', TOR:'a40f2d 18191c',
  UTA:'252051 c3d3e2', WAS:'132f50 eb364b', PHW:'163d87 e9ba42', CIN:'173a71 e82939',
  KCO:'243e84 ce2939', PHO:'382167 f28130', NOH:'135c6b f4af42',
};

// A single pair of textures lives for the currently displayed player only.
export function applyUniform(model:THREE.Group, player:Uniform, invalidate:()=>void) {
  const {team,teamId,name,number,season}=player;
  const [base,trim]=(colors[team] || colors.SAS).split(' ').map(c=>'#'+c);
  const family=name.trim().replace(/\s+(Jr\.?|Sr\.?|II|III|IV|V)$/i,'').split(' ').slice(1).join(' ') || name;
  const label=number || season || team;
  let disposed=false;
  const release:(()=>void)[]=[];
  model.traverse(obj=>{
    if(!(obj instanceof THREE.Mesh))return;
    const original=obj.material as THREE.MeshStandardMaterial;
    const mat=original.clone();
    obj.material=mat;
    release.push(()=>{obj.material=original;mat.dispose()});
    if(!['Front','Back'].includes(mat.name)){
      mat.color.set(mat.name==='Trim'?trim:base);return;
    }
    const front=mat.name==='Front';
    const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=1360;
    const c=canvas.getContext('2d')!;
    c.fillStyle=base;c.fillRect(0,0,1024,1360);
    c.fillStyle='#0004';
    for(let y=0;y<1360;y+=7)for(let x=(y%2)*4;x<1024;x+=9)c.fillRect(x,y,3,3);
    c.fillStyle=trim;
    for(const x of [0,948])c.fillRect(x,0,76,1360);
    c.fillStyle=base;
    for(const x of [51,962])c.fillRect(x,0,11,1360);
    c.textAlign='center';c.textBaseline='middle';c.lineJoin='round';
    const print=(text:string,y:number,font:string,width:number)=>{
      c.font=font;c.fillStyle='#f9f9fa';c.fillText(text,512,y,width);
    };
    if(front) print(team||'NBA',424,'bold 133px Arial',650);
    else print(family.toUpperCase(),390,'bold 91px Arial',720);
    if (!number) {
      print('SEASON',705,'bold 55px Arial',520);
      print(label,850,'168px Impact, Arial',655);
    } else {
    c.font='560px Impact, Arial';
    c.strokeStyle=trim;c.lineWidth=36;c.strokeText(label,512,835,655);
    c.strokeStyle=base;c.lineWidth=15;c.strokeText(label,512,835,655);
    print(label,835,'560px Impact, Arial',655);
    }
    c.strokeStyle='#ffffff55';c.lineWidth=2;c.setLineDash([6,4]);
    c.strokeRect(0,1312,1024,11);
    c.fillStyle='#17191d';c.fillRect(138,1184,179,74);
    c.strokeStyle='#b4b9c1';c.setLineDash([]);c.strokeRect(138,1184,179,74);
    c.fillStyle='white';c.font='bold 22px Arial';c.fillText(team,228,1207,155);
    c.font='18px monospace';c.fillText(season,228,1237,155);
    const map=new THREE.CanvasTexture(canvas);
    map.flipY=false;map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=4;
    mat.map=map;mat.color.set(0xffffff);mat.needsUpdate=true;
    release.push(()=>map.dispose());
    if(front && teamId && colors[team]){
      const logo=new Image();
      logo.onload=()=>{
        if(disposed)return;
        c.fillStyle=base;c.fillRect(175,302,674,230);
        c.drawImage(logo,330,240,364,364);
        map.needsUpdate=true;invalidate();
      };
      logo.src=team==='SAS'?'/spurs.svg':'/team-marks/'+encodeURIComponent(teamId)+'.svg';
    }
  });
  invalidate();
  return ()=>{disposed=true;release.forEach(fn=>fn())};
}
