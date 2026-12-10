// Orthographic orbit around the floor, in NBA tenths of a foot.
export function registerCourt(ftIn) {
  if (customElements.get('shot-map')) return;
  customElements.define('shot-map',class extends HTMLElement {
    connectedCallback() {
      const shots=JSON.parse(this.dataset.points);
      const canvas=this.querySelector('canvas'), ctx=canvas.getContext('2d');
      const readout=this.querySelector('output'), button=this.querySelector('button');
      const flat=this.querySelector('.flatCourt');
      let yaw=-.19, selected=-1, drag=null, dots=[];
      const draw=()=>{
        const w=canvas.clientWidth,h=canvas.clientHeight;
        if (!w || !h) return;
        const ratio=Math.min(2,devicePixelRatio);
        canvas.width=w*ratio; canvas.height=h*ratio;
        ctx.scale(ratio,ratio);
        const style=getComputedStyle(this), color=k=>style.getPropertyValue('--'+k).trim();
        const line=color('mute'), ink=color('sec'), good=color('up'), bad=color('dn');
        const c=Math.cos(yaw),s=Math.sin(yaw), pitch=.68, lift=Math.sqrt(1-pitch*pitch);
        const end=Math.max(422.5,...shots.map(p=>p[1]));
        const mid=(end-47.5)/2;
        const raw=(x,y,z=0)=>[x*c-(y-mid)*s,(x*s+(y-mid)*c)*pitch-z*lift];
        const corners=[[-250,-47.5],[250,-47.5],[250,end],[-250,end]];
        const bounds=[...corners,[-30,-7.5,135],[30,-7.5,135],...shots].map(([x,y,z])=>raw(x,y,z||0));
        const xs=bounds.map(p=>p[0]),ys=bounds.map(p=>p[1]);
        const left=Math.min(...xs), right=Math.max(...xs), top=Math.min(...ys), bottom=Math.max(...ys);
        const scale=Math.min((w-28)/(right-left),(h-32)/(bottom-top));
        const project=(x,y,z=0)=>{const [a,b]=raw(x,y,z);return [w/2+(a-(left+right)/2)*scale,h/2+(b-(top+bottom)/2)*scale]};
        function path(points,stroke=line,width=1,fill='',alpha=.78){
          ctx.beginPath();ctx.globalAlpha=alpha;
          points.forEach((p,i)=>{const [x,y]=project(...p);if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y)});
          if(fill){ctx.fillStyle=fill;ctx.fill()}
          ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();ctx.globalAlpha=1;
        }
        function arc(y,r,a,b,z=0,stroke=line,width=1){
          path(Array.from({length:81},(_,i)=>{const t=a+(b-a)*i/80;return [r*Math.cos(t),y+r*Math.sin(t),z]}),stroke,width)
        }
        const pi=Math.PI;
        path([...corners,corners[0]].map(([x,y])=>[x,y,-7]),line,2,color('bg'),.48);
        path([...corners,corners[0]],line,1.4,color('tile'),.95);
        for(let x=-240;x<=240;x+=20)path([[x,-47.5],[x,end]],line,.65,'',.13);
        path([[-80,-47.5],[-80,142.5],[80,142.5],[80,-47.5]],line,1,color('tile'));
        arc(142.5,60,0,2*pi);arc(0,40,0,pi);arc(422.5,60,pi,2*pi);
        if(end>422.5)path([[-250,422.5],[250,422.5]]);
        const a=Math.acos(220/237.5);
        arc(0,237.5,a,pi-a,0,ink,1.3);
        for(const x of [-220,220])path([[x,-47.5],[x,237.5*Math.sin(a)]],ink,1.3);
        const r=Math.max(2.6,Math.min(4.4,w/110));
        dots=shots.map(([x,y,m])=>[...project(x,y,2),m]);
        ctx.lineCap='round';
        for(const [x,y,m] of dots){
          ctx.beginPath();ctx.globalAlpha=.85;
          if(m){ctx.arc(x,y,r,0,2*pi);ctx.fillStyle=good;ctx.fill();ctx.strokeStyle=color('bg');ctx.lineWidth=.85}
          else {ctx.moveTo(x-r,y-r);ctx.lineTo(x+r,y+r);ctx.moveTo(x-r,y+r);ctx.lineTo(x+r,y-r);ctx.strokeStyle=bad;ctx.lineWidth=1.65}
          ctx.stroke()
        }
        ctx.globalAlpha=1;
        path([[-30,-7.5,95],[-30,-7.5,130],[30,-7.5,130],[30,-7.5,95],[-30,-7.5,95]],ink,1.2,color('tile'));
        path([[-10,-7.5,100],[-10,-7.5,115],[10,-7.5,115],[10,-7.5,100]],ink);
        for(let i=-1;i<=1;i++)path([[i*7,0,100],[i*4,0,86]],ink,.8);
        arc(0,7.5,0,2*pi,100,ink,2);
        if(selected>=0){
          const [x,y,m,t]=shots[selected], [px,py]=dots[selected];
          ctx.setLineDash([4,4]);path([[x,y,2],[0,0,2],[0,0,100]],ink,1.5);ctx.setLineDash([]);
          ctx.beginPath();ctx.arc(px,py,r+4,0,2*pi);ctx.strokeStyle=ink;ctx.lineWidth=2;ctx.stroke();
          readout.textContent=(m?'Made ':'Missed ')+(t?'3':'2')+' · '+ftIn(Math.hypot(x,y))+' from rim';
          readout.style.color=m?good:bad;
        }else{readout.textContent='Drag to rotate · Hover or tap a shot';readout.style.color=ink}
      };
      function pick(e){
        const b=canvas.getBoundingClientRect();let best=16,idx=-1;
        dots.forEach(([x,y],i)=>{const d=Math.hypot(e.clientX-b.left-x,e.clientY-b.top-y);if(d<best){best=d;idx=i}});
        if(selected!==idx){selected=idx;draw()}
      }
      canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag={x:e.clientX,yaw};pick(e)};
      canvas.onpointermove=e=>{
        if(!drag)return pick(e);
        const dx=e.clientX-drag.x;
        if(Math.abs(dx)>3||drag.moved){drag.moved=true;yaw=drag.yaw+dx*4/canvas.clientWidth;selected=-1;draw()}
      };
      canvas.onlostpointercapture=canvas.onpointercancel=()=>{drag=null};
      canvas.onpointerleave=e=>{if(!drag&&e.pointerType==='mouse'){selected=-1;draw()}};
      canvas.onkeydown=e=>{
        if(e.key==='Home'){selected=-1;yaw=-.19}
        else if(e.key==='ArrowRight'||e.key==='ArrowLeft')selected=(Math.max(0,selected)+(e.key==='ArrowRight'?(selected<0?0:1):-1)+shots.length)%shots.length;
        else return;
        e.preventDefault();draw()
      };
      button.onclick=()=>{flat.hidden=!flat.hidden;canvas.hidden=readout.hidden=!flat.hidden;button.textContent=flat.hidden?'2D view':'3D view';draw()};
      this.resize=new ResizeObserver(draw);this.resize.observe(canvas);
      this.theme=new MutationObserver(draw);this.theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
      draw();
    }
    disconnectedCallback(){this.resize?.disconnect();this.theme?.disconnect()}
  })
}
