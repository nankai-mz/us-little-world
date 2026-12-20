import * as T from "three";

// Unit sphere coordinates are shared by the plush skin and its coat.
function coat(count:number) {
  const geometry = new T.BufferGeometry();
  const points = new Float32Array(count*6);
  let seed=732;
  const random=()=> (seed=seed*16807%2147483647)/2147483647;
  for(let i=0;i<count;i++) {
    // The camera stays in front. Keep a margin behind the silhouette for turns.
    const z=random()*1.34-.34, radius=Math.sqrt(1-z*z), angle=random()*Math.PI*2;
    const x=Math.cos(angle)*radius,y=Math.sin(angle)*radius;
    const length=1.009+random()**2*.032;
    const flow=Math.sin(28*x+6*Math.sin(y*9))*.008;
    points.set([x,y,z,x*length+flow+(random()-.5)*.021,y*length-.006-random()*.017,z*length],6*i);
  }
  geometry.setAttribute("position",new T.BufferAttribute(points,3));
  return geometry;
}

function furMaterial() {
  return new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{motion:{value:new T.Vector3()},time:{value:0}},
    vertexShader:`
      uniform vec3 motion;
      uniform float time;
      varying vec4 tint;
      void main(){
        vec3 p=position;
        float tip=mod(float(gl_VertexID),2.);
        float seed=fract(floor(float(gl_VertexID)*.5)*.618034);
        float local=exp(-6.*dot(p.xy-motion.xy,p.xy-motion.xy));
        p.x+=tip*(.004*sin(time*3.+p.y*9.+seed)+local*motion.z*.055);
        vec3 n=normalize(normalMatrix*position);
        float sun=max(dot(n,normalize(vec3(3.,4.,1.8))),0.);
        float rim=pow(1.-abs(n.z),2.)*smoothstep(-.4,.85,n.x+n.y);
        vec3 base=mix(vec3(.85,.64,.51),vec3(1.,.90,.82),.49+.44*n.y);
        tint=vec4(base+sun*.10+rim*vec3(.24,.22,.17)+(seed-.56)*.23,
          (.19+seed*.29+rim*.22)*(1.-tip*.45));
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`varying vec4 tint;void main(){gl_FragColor=tint;}`,
  });
}

export function mountRabbit(canvas:HTMLCanvasElement, root:HTMLButtonElement) {
  const context=canvas.getContext("webgl2",{alpha:true,antialias:true});
  if(!context) return;
  const renderer=new T.WebGLRenderer({canvas,context,alpha:true,antialias:true});
  const mobile=matchMedia("(pointer: coarse)").matches;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  const scene=new T.Scene();
  const camera=new T.OrthographicCamera(-1.32,1.32,1.32,-1.32,.1,15);
  camera.position.z=6;
  const sun=new T.DirectionalLight(0xfff1db,1.25);
  sun.position.set(3,4,1.8);
  sun.castShadow=true;
  Object.assign(sun.shadow.camera,{left:-1.6,right:1.6,top:1.6,bottom:-1.6,near:.1,far:10});
  const shadowSize=mobile?512:1024;
  sun.shadow.mapSize.set(shadowSize,shadowSize);
  sun.shadow.normalBias=.016;
  const fill=new T.DirectionalLight(0xffebe2,.74);
  fill.position.set(-2,1,4);
  const rim=new T.DirectionalLight(0xffefcf,3.4);
  rim.position.set(2,2,-3);
  scene.add(sun,fill,rim,new T.HemisphereLight(0xfffaf4,0xffcfb1,1.85));

  const model=new T.Group();
  scene.add(model);
  const sphere=new T.SphereGeometry(1,56,36);
  const smallSphere=new T.SphereGeometry(1,28,20);
  const plush=new T.MeshStandardMaterial({color:0xffebdc,roughness:.95});
  const pink=new T.MeshStandardMaterial({color:0xff9d92});
  const eye=new T.MeshStandardMaterial({color:0x49200f,roughness:.25});
  const glint=new T.MeshBasicMaterial({color:0xfffefa});
  const wool=furMaterial();
  const bodyCoat=coat(72000),smallCoat=coat(6700);
  let tier=mobile?1:2;
  function resize(){
    const pixels=Math.min([384,560,736][tier],Math.max(400,Math.round(root.clientWidth*devicePixelRatio)));
    if(canvas.width!==pixels || canvas.height!==pixels) renderer.setSize(pixels,pixels,false);
    bodyCoat.setDrawRange(0,2*[22000,46000,72000][tier]);
    smallCoat.setDrawRange(0,2*[1900,4200,6700][tier]);
    root.dataset.quality=String(tier);
  }
  resize();
  const sizeObserver=new ResizeObserver(resize);
  sizeObserver.observe(root);
  function oval(parent:T.Object3D,x:number,y:number,z:number,w:number,h:number,d:number,
    material:T.Material=plush, hair?:T.BufferGeometry) {
    const obj=new T.Mesh(hair===bodyCoat?sphere:smallSphere,material);
    obj.position.set(x,y,z);
    obj.scale.set(w,h,d);
    obj.castShadow=material===plush;
    obj.receiveShadow=true;
    if(hair) obj.add(new T.LineSegments(hair,wool));
    parent.add(obj);
    return obj;
  }
  const body=oval(model,0,0,0,.96,.87,.83,plush,bodyCoat);
  const face=new T.Group();
  model.add(face);
  const sides=[-1,1].map(s=>{
    const ear=oval(model,s*.33,.75,-.14,.29,.535,.25,plush,smallCoat);
    const lining=oval(ear,0,.04,.65,.56,.69,.42,pink);
    // Fine nap softens the boundary of the recessed pink lining.
    lining.add(new T.LineSegments(smallCoat,wool));
    const paw=oval(model,s*.49,-.14,.69,.19,.175,.18,plush,smallCoat);
    const foot=oval(model,s*.39,-.81,.04,.207,.17,.21,plush,smallCoat);
    const pupil=oval(face,s*.265,.255,.783,.066,.098,.049,eye);
    oval(pupil,.28,.36,.92,.22,.155,.09,glint);
    return {s,ear,paw,foot,pupil};
  });

  // Transparent painted details follow the curvature of the face.
  const art=document.createElement("canvas");
  art.width=art.height=768;
  const ctx=art.getContext("2d")!;
  const map=new T.CanvasTexture(art);
  map.generateMipmaps=false;
  map.minFilter=T.LinearFilter;
  map.colorSpace=T.SRGBColorSpace;
  const shell=new T.SphereGeometry(1,64,44,0,Math.PI);
  const pos=shell.getAttribute("position"),uv=shell.getAttribute("uv");
  for(let i=0;i<pos.count;i++) uv.setXY(i,.5+pos.getX(i)/2,.5+pos.getY(i)/2);
  const decal=new T.Mesh(shell,new T.MeshBasicMaterial({map,transparent:true,depthWrite:false}));
  decal.scale.set(1,.91,.877);
  decal.renderOrder=2;
  face.add(decal);
  let expression:string | undefined;
  function paint(action:string,side:string) {
    if(expression===action+side) return;
    expression=action+side;
    ctx.clearRect(0,0,768,768);
    const sleeping=action==="sleep";
    for(const {s,pupil} of sides) {
      const closed=sleeping || ["pat","stroke","belly","hug","head"].includes(action)
        || (action==="cheek" && s===(side==="left"?-1:1));
      pupil.visible=!closed;
      const x=384+s*172;
      const blush=ctx.createRadialGradient(x,318,0,x,318,89);
      blush.addColorStop(0,closed?"#ff7566b3":"#ff807695");
      blush.addColorStop(1,"#ff887700");
      ctx.fillStyle=blush;ctx.fillRect(x-90,228,180,180);
      ctx.lineCap="round";
      ctx.strokeStyle="#ef8061cb";ctx.lineWidth=6;
      for(let j=-1;j<=1;j++) {
        ctx.beginPath();ctx.moveTo(x+j*20,310);ctx.lineTo(x+j*20-8,325);ctx.stroke();
      }
      if(closed){
        ctx.strokeStyle="#582617";ctx.lineWidth=9;
        ctx.beginPath();ctx.moveTo(360+s*102,281);
        ctx.quadraticCurveTo(384+s*102,sleeping?303:245,408+s*102,281);ctx.stroke();
      }
    }
    ctx.fillStyle="#963f2c";ctx.beginPath();
    if(sleeping) ctx.ellipse(384,330,14,11,0,0,Math.PI*2);
    else if(["hug","pat","head","stroke","cheek"].includes(action)){
      ctx.moveTo(353,309);ctx.quadraticCurveTo(384,345,415,309);
      ctx.lineWidth=9;ctx.strokeStyle="#692d1a";ctx.stroke();ctx.beginPath();
    } else {
      ctx.moveTo(341,309);ctx.quadraticCurveTo(384,322,427,309);
      ctx.bezierCurveTo(427,411,341,411,341,309);
    }
    ctx.fill();
    if(!sleeping){
      ctx.save();ctx.clip();ctx.fillStyle="#ff9988";ctx.beginPath();
      ctx.ellipse(384,381,36,31,0,0,Math.PI*2);ctx.fill();ctx.restore();
    }
    map.needsUpdate=true;
  }

  let visible=true;
  let previous=0, slow=0, fast=0, rendered=0;
  const observer=new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting;
    previous=0;
  });
  observer.observe(root);
  let disposed=false;
  const lost=()=>{delete root.dataset.three;visible=false;disposed=true};
  canvas.addEventListener("webglcontextlost",lost);
  return {
    draw(now:number,action:string,elapsed:number,lean:number,force:number,lift:number,
      gather:number,wave:number,px:number,py:number,turn:number) {
      if(!visible || disposed || document.hidden) return;
      const interval=now-previous;
      // Ignore idle intervals, switching tabs and the first shader compilation.
      if(action && elapsed>100 && interval>0 && interval<100 && rendered>3){
        slow=interval>26 ? slow+1 : Math.max(0,slow-1);
        fast=interval<19 ? fast+1 : 0;
        if((slow>=7 && tier>0) || (fast>=100 && tier<2)){
          tier+=slow>=7?-1:1;
          slow=fast=0;
          resize();
        }
      }
      previous=now;
      const side=root.dataset.side??"";
      paint(action,side);
      const t=now*.001;
      const idle=!action;
      const selected=side==="left"?-1:1;
      const rub=["pat","head","stroke"].includes(action)?Math.sin(elapsed*.009)*.09:0;
      const nod=action==="feed"?Math.sin(elapsed*.022)*.032:0;
      const breath=Math.sin(t*(action==="sleep"?1.8:2.4));
      const tuck=action==="sleep"?.1:0;
      const swing=idle?Math.sin(t*1.7)*.026:0;
      const blink=Math.max(0,1-Math.abs(t%4.4-4.27)/.115);
      model.position.set(.04*lean,-.245+.21*lift-.073*force+.01*breath+nod-tuck,0);
      model.rotation.set(.02+nod,.17*lean+(idle?.13:0)+swing,.18-.12*lean+rub-.17*lift+swing);
      const h=1-.088*force+.04*lift+.011*breath-tuck;
      const width=1+.045*force+.35*tuck;
      body.scale.set(.935*width,.885*h,.83);
      face.scale.set(.975*width,1.018*h,1);
      face.position.y=.018+nod*.4;
      for(const {s,ear,paw,foot,pupil} of sides){
        const tickle=action==="ear" && s===selected?Math.sin(elapsed*.016)*.36:0;
        ear.position.y=.775*h-.028*lift;
        ear.rotation.z=-s*(action==="sleep"?.97:.31+.14*force-.1*lift)+tickle+.035*Math.sin(t*3+s)+turn*.025-rub*.55;
        ear.rotation.x=.12*lift+.05*Math.sin(t*2+s);
        const high=action==="paw" && s===selected?Math.abs(Math.sin(elapsed*.007)):wave;
        paw.position.set(s*(.49-.26*gather+.18*high),-.145+.12*gather+.36*high+(idle?s*.104:0)+.018*Math.sin(t*2.4+s),.72+.135*gather-.1*high);
        paw.rotation.z=s*(.45+high);
        foot.position.y=-.83*h+(idle && s===-1?.13:0)+s*.045*lift;
        foot.position.x=s*(.405+.06*lift+(idle && s===-1?.125:0));
        foot.position.z=idle && s===-1?.24:.06;
        foot.rotation.z=s*(.12+.4*lift)+.13*force;
        pupil.scale.y=.098*(1-.94*blink);
      }
      wool.uniforms.time.value=t;
      wool.uniforms.motion.value.set((px-100)/100,(100-py)/100,lean*force+turn*.05);
      renderer.render(scene,camera);
      rendered++;
      if(!context.isContextLost()) root.dataset.three="ready";
    },
    destroy(){
      disposed=true;
      observer.disconnect();
      canvas.removeEventListener("webglcontextlost",lost);
      delete root.dataset.three;
      sizeObserver.disconnect();
      delete root.dataset.quality;
      for(const asset of [sphere,smallSphere,shell,bodyCoat,smallCoat,plush,pink,eye,glint,wool,map,decal.material]) asset.dispose();
      sun.shadow.dispose();
      renderer.dispose();
    }
  };
}
