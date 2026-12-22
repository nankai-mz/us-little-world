import { bakeBounce } from "./dollBounce";
import { drape, hairFringe } from "./dollDrape";
import {bakeContact,hairLight,movingContact,skinLight,velvetLight} from "./dollSurface";
import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

type Point=[number,number,number];
const cream=0xffefbb,white=0xfff6fb,blue=0xb4c5ff,hair=0xffdfd0,skin=0xffc5bb;
const v=(p:Point)=>new T.Vector3(...p);
function group(parent:T.Object3D,name:string,...pos:Point) {
  const g=new T.Group();
  g.name=name;g.position.set(...pos);parent.add(g);return g;
}

// Cross sections follow a four-point or longer spline, tapering to the ends.
function strand(path:Point[],widths:number[],depth:number) {
  const curve=new T.CatmullRomCurve3(path.map(v));
  const radial=Math.max(...widths)<3?5:Math.max(...widths)>35?24:16, rows=path.length>6?48:Math.max(...widths)<4?16:26, verts=[],indices=[],uv=[];
  let axis=new T.Vector3(0,0,1);
  for(let i=0;i<=rows;i++){
    const u=i/rows,c=curve.getPoint(u),t=curve.getTangent(u);
    // Keep thick curls from folding into themselves on tight inside bends.
    if(path.length>6){
      const span=.125*(1-T.MathUtils.smoothstep(u,.42,.76));
      if(span>0) t.lerp(curve.getPoint(Math.min(1,u+span))
        .sub(curve.getPoint(Math.max(0,u-span))).normalize(),.85).normalize();
    }
    const side=new T.Vector3().crossVectors(t,axis).normalize();
    axis=new T.Vector3().crossVectors(side,t).normalize();
    const k=u*(widths.length-1),j=Math.min(widths.length-2,Math.floor(k));
    const f=k-j, a0=widths[Math.max(0,j-1)],a1=widths[j],a2=widths[j+1],a3=widths[Math.min(widths.length-1,j+2)];
    const w=Math.max(.04,a1+.5*f*(a2-a0+f*(2*a0-5*a1+4*a2-a3+f*(3*(a1-a2)+a3-a0))));
    for(let m=0;m<radial;m++){
      const a=m*Math.PI*2/radial;
      const p=c.clone().addScaledVector(side,w*Math.cos(a)).addScaledVector(axis,w*depth*Math.sin(a));
      verts.push(p.x,p.y,p.z);
      uv.push(m/radial,u);
      if(i){
        const b=(i-1)*radial+m,d=(i-1)*radial+(m+1)%radial;
        indices.push(b,b+radial,d,d,b+radial,d+radial);
      }
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute("position",new T.Float32BufferAttribute(verts,3));
  geo.setAttribute("uv",new T.Float32BufferAttribute(uv,2));
  geo.setIndex(indices);geo.computeVertexNormals();
  return geo;
}

function portrait(closed:boolean){
  const art=document.createElement("canvas");art.width=1024;art.height=880;
  const c=art.getContext("2d")!;
  c.translate(512,440);c.scale(2.94,2.9);
  function oval(x:number,y:number,w:number,h:number,color:string|CanvasGradient){
    c.beginPath();c.ellipse(x,y,w,h,0,0,Math.PI*2);c.fillStyle=color;c.fill();
  }
  function path(d:string,color:string|CanvasGradient){c.fillStyle=color;c.fill(new Path2D(d))}
  for(const s of [-1,1]){
    c.save();c.scale(s,1);
    const cheek=c.createRadialGradient(89,66,2,89,66,63);
    cheek.addColorStop(0,"#ff8194a0");cheek.addColorStop(.48,"#ff9bab50");cheek.addColorStop(1,"#ff869100");
    c.save();c.translate(0,26);c.scale(1,.65);oval(90,65,64,64,cheek);c.restore();
    path("M34 -2 Q61 -26 84 -9 Q58 -18 34 -2","#d69b9188");
    if(closed)path("M32 43 Q62 9 98 40 L104 32 L98 48 Q64 22 32 48","#653338");
    else {
      oval(65,31,35,34,"#fff5f3");
      c.shadowColor="#71323866";c.shadowBlur=6;
      const iris=c.createLinearGradient(0,2,0,61);
      iris.addColorStop(0,"#48242c");iris.addColorStop(.58,"#814544");iris.addColorStop(1,"#f8ab91");
      oval(60,32,29,31,"#603133");
      oval(60,33,27,30,iris);
      c.save();c.clip();c.shadowBlur=0;
      for(let k=0;k<68;k++){
        const a=k*2.39996,inner=15+4*Math.sin(k*41);
        c.beginPath();c.moveTo(60+inner*Math.cos(a),30+inner*Math.sin(a));
        c.lineTo(60+29*Math.cos(a),30+32*Math.sin(a));
        c.strokeStyle=k%2?"#ffdaa31c":"#5a18251c";c.lineWidth=.85;c.stroke();
      }
      const pupil=c.createRadialGradient(60,29,6,60,29,23);
      pupil.addColorStop(0,"#351925");pupil.addColorStop(.62,"#47222ae8");pupil.addColorStop(1,"#49232700");
      oval(60,29,24,24,pupil);
      const sky=c.createLinearGradient(0,8,0,31);
      sky.addColorStop(0,"#fce8ff48");sky.addColorStop(1,"#fff3e800");
      oval(58,21,25,14,sky);
      const amber=c.createRadialGradient(61,61,0,61,61,25);
      amber.addColorStop(0,"#ffcfacbd");amber.addColorStop(1,"#f79c8800");
      oval(61,59,25,25,amber);c.restore();
      path("M29 31 C30 -11 84 -19 101 23 L105 21 L101 28 L105 27 L99 41 Q94 4 66 5 Q39 3 29 31","#74403e");
      path("M80 2 L92 -2 L90 8 L99 6 L95 17","#764547ce");
      c.shadowBlur=0;
      const glow=c.createRadialGradient(55,16,0,55,16,24);
      glow.addColorStop(0,"#fff5df38");glow.addColorStop(1,"#fff5df00");
      oval(55,16,24,24,glow);
      oval(49,14,4.1,3.9,"#fffaffee");oval(78,46,3.4,4,"#ffe7bfaf");
      oval(58,56,9,3,"#ffb49b55");oval(39,46,2,2,"white");
    }
    const under=c.createRadialGradient(63,63,1,63,63,29);
    under.addColorStop(0,"#f5979760");under.addColorStop(1,"#ffb2a900");
    c.save();c.translate(0,34);c.scale(1,.48);oval(63,63,30,30,under);c.restore();
    oval(90,65,2,1,"#fff4e695");
    c.restore();
  }
  const nose=c.createRadialGradient(0,54,0,0,54,10);
  nose.addColorStop(0,"#dc8e884a");nose.addColorStop(1,"#db8a8900");
  oval(0,54,11,9,nose);oval(-1,51,1.8,1,"#fff9ef60");
  if(closed) path("M-16 71 Q0 88 16 71 Q0 94 -16 71","#b45c65");
  else {
    path("M-19 69 Q0 72 19 69 C23 102 -23 102 -19 69","#b2555e");
    oval(0,87,13,6,"#ffb4ab");
    path("M-16 70 L-12 76 L-8 71 M8 71 L12 76 L16 70","#fff4ea");
  }
  const map=new T.CanvasTexture(art);map.colorSpace=T.SRGBColorSpace;return map;
}

// Follow the same curved sections as the underlying lock. Narrow strips
// share one draw per joint, and taper at both ends without hard tube seams.
function flyaways(surface:T.BufferGeometry,seed:number){
  const p=surface.getAttribute("position"),n=surface.getAttribute("normal");
  const verts:number[]=[],colors:number[]=[],indices:number[]=[];
  const rand=()=> (seed=seed*16807%2147483647)/2147483647;
  const uv=surface.getAttribute('uv');
  const cols=Math.round(1/uv.getX(1)),rows=p.count/cols-1;
  const center=new T.Vector3(),normal=new T.Vector3(),other=new T.Vector3(),side=new T.Vector3();
  for(let j=0;j<68;j++){
    const angle=rand()*cols,phase=rand()*6.28,drift=rand()*2-1;
    const first=Math.floor(rand()*rows*.39),last=Math.floor(rows*(.49+rand()*.51));
    const loose=j%7===0;
    const lift=loose?6+rand()*8:.45+rand()*2.4;
    const radius=.32+rand()*.53;
    const color=new T.Color(rand()<.31?0xdd9987:0xfff7e7);
    for(let i=first;i<=last;i++){
      const t=(i-first)/(last-first),taper=Math.sin(t*Math.PI);
      const a=cols+angle+drift*t*3.1+.72*Math.sin(phase+6*t);
      const k=i*cols+Math.floor(a)%cols,b=i*cols+(Math.floor(a)+1)%cols;
      center.fromBufferAttribute(p,k).lerp(other.fromBufferAttribute(p,b),a%1);
      normal.fromBufferAttribute(n,k).lerp(other.fromBufferAttribute(n,b),a%1).normalize();
      side.fromBufferAttribute(p,b).sub(other.fromBufferAttribute(p,k)).normalize();
      center.addScaledVector(normal,lift*taper*(.8+.2*Math.cos(phase+7*t)));
      const id=verts.length/3;
      for(const s of [-1,1]){
        other.copy(center).addScaledVector(side,s*radius*taper);
        verts.push(other.x,other.y,other.z);
        colors.push(color.r,color.g,color.b);
      }
      if(i>first)indices.push(id-2,id-1,id,id,id-1,id+1);
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute("position",new T.Float32BufferAttribute(verts,3));
  geo.setAttribute("color",new T.Float32BufferAttribute(colors,3));
  geo.setIndex(indices);
  const mat=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,transparent:true,opacity:.33,depthWrite:false});
  mat.forceSinglePass=true;
  const mesh=new T.Mesh(geo,mat);
  mesh.name="Loose hair";
  return mesh;
}

export function buildDoll(animated=false,compact=false){
  const model=new T.Group();model.name="Cream kitten";
  const head=group(model,"Head",0,338,0);
  const materials=new Map<number,T.MeshPhysicalMaterial>();
  const unit=new T.SphereGeometry(1,compact?20:24,compact?14:16);
  const small=new T.SphereGeometry(1,compact?12:14,compact?8:10);
  function textile(silk:boolean){
    const size=silk||compact?512:1024,tex=document.createElement("canvas");
    tex.width=tex.height=size;
    const c=tex.getContext("2d")!;
    c.fillStyle="#fff";c.fillRect(0,0,size,size);
    let seed=96;
    const rand=()=> (seed=seed*16807%2147483647)/2147483647;
    for(let i=0;i<(silk?4450:compact?38750:155000);i++){
      const x=rand()*size,y=rand()*size;
      c.strokeStyle=silk?"#a4564913":"#c29b9118";
      c.lineWidth=silk?rand()*.61+.23:1.2;
      c.beginPath();c.moveTo(x,y);
      c.quadraticCurveTo(x+rand()*6-3,y+2,x+rand()*4-2,y+(silk?155:rand()*6));c.stroke();
    }
    if(silk){
      for(const y of [160,340]){
        const sheen=c.createLinearGradient(0,y-55,0,y+55);
        sheen.addColorStop(0,"#ffffff00");sheen.addColorStop(.5,"#ffffff75");sheen.addColorStop(1,"#ffffff00");
        c.fillStyle=sheen;c.fillRect(0,y-55,size,110);
      }
    }
    const texture=new T.CanvasTexture(tex);texture.colorSpace=T.SRGBColorSpace;
    if(compact && !silk){
      texture.wrapS=texture.wrapT=T.MirroredRepeatWrapping;
      texture.repeat.set(2,2);
    }
    return texture;
  }
  // Tileable fiber slopes keep fine texture in the highlights. Mipmaps
  // average the normals toward flat at a distance to prevent shimmer.
  function fiberNormals(){
    const size=256,art=document.createElement("canvas");
    art.width=art.height=size;
    const c=art.getContext("2d")!,pixels=c.createImageData(size,size);
    let seed=419;
    const sample=()=> (seed=seed*16807%2147483647)/2147483647-.5;
    const h=Float32Array.from({length:size*size},sample);
    const at=(x:number,y:number)=>h[(x&255)+((y&255)<<8)];
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const i=4*(y*size+x);
      const dx=(at(x+1,y)-at(x-1,y))*.52+(at(x+1,y+1)-at(x-1,y+1))*.25;
      const dy=(at(x,y+1)-at(x,y-1))*.36;
      const scale=127/Math.sqrt(1+dx*dx+dy*dy);
      pixels.data.set([128+dx*scale,128+dy*scale,128+scale,255],i);
    }
    c.putImageData(pixels,0,0);
    const map=new T.CanvasTexture(art);
    map.wrapS=map.wrapT=T.RepeatWrapping;map.repeat.set(4,3);
    return map;
  }
  const fleece=textile(false),silk=textile(true),napMap=fiberNormals();
  function mesh(parent:T.Object3D,geo:T.BufferGeometry,color:number){
    const wool=[cream,white,0xffbaba,0xfff8fb].includes(color);
    const locks=[hair,0xffddc7,0xffdfcc,0xf9c9b0,0xffdbc5].includes(color);
    if(!materials.has(color)) materials.set(color,new T.MeshPhysicalMaterial({
      normalMap:wool?napMap:null,normalScale:new T.Vector2(.29,.29),
      sheen:wool?.69:locks?.14:0,sheenColor:new T.Color(wool?0xfff8ff:0xffebe1),
      sheenRoughness:wool?.93:.53,
      color,map:wool?fleece:
        locks?silk:null,
      emissive:color===0xffe8e4?0x625d61:0x27191d,roughness:locks?.68:.91,side:T.DoubleSide
    }));
    const m=new T.Mesh(geo,materials.get(color)!);parent.add(m);return m;
  }
  function ball(g:T.Object3D,color:number,p:Point,scale:Point,angle=0){
    const m=mesh(g,Math.max(...scale)<36?small:unit,color);m.position.set(...p);m.scale.set(...scale);m.rotation.z=angle;return m;
  }
  function lock(g:T.Object3D,color:number,p:Point[],r:number[],depth=.65){
    // Thin wisps diffuse the key light to avoid sparkling during rotation.
    const fine=Math.max(...r)<3;
    const m=mesh(g,strand(p,r,depth),fine?(color===hair || color===0xf9c9b0?0xffdcca:0xffe1cf):color);
    if(fine){
      // Keep subpixel flyaways from flashing dark as their normals turn away.
      m.material.color.setHex(0x94766b);
      m.material.emissive.setHex(color===hair||color===0xf9c9b0?0xc8ae9e:0xdac2ad);
      m.material.roughness=1;m.material.specularIntensity=.04;
    }
    return m;
  }
  function bow(parent:T.Object3D,p:Point,size:number,angle:number){
    const g=group(parent,"Ribbon",...p);g.rotation.z=angle;g.scale.setScalar(size);
    for(const s of [-1,1]){
      // Cinch the satin at the knot, leaving a rounded fold along the free edge.
      const loop=new T.SphereGeometry(1,20,14);
      const p=loop.getAttribute("position");
      for(let k=0;k<p.count;k++){
        const u=(p.getX(k)+1)*.5,v=p.getY(k),w=p.getZ(k);
        const breadth=Math.sign(v)*Math.abs(v)**.72;
        const crease=Math.exp(-(((v-.12*s)/.27)**2))*Math.sin(Math.PI*u);
        const reach=44*u+4*v*v+1.5*s*u;
        p.setXYZ(k,s*reach,5*u+breadth*(8+20*u)+s*2*u,
          s*w*(10+6*u)+4*Math.sin(Math.PI*u)-9*crease+v*4);
      }
      loop.computeVertexNormals();
      const satin=mesh(g,loop,0xb3c5fc);
      satin.material.sheen=.45;
      satin.material.sheenColor.setHex(0xcad6ff);
      satin.material.sheenRoughness=.52;
      satin.material.roughness=.55;
      lock(g,blue,[[s*3,-3,-4],[s*10,-14,-7],[s*17,-25,-3],[s*27,-38+s*4,1]],
        [6,8,9,8],.36);
    }
    ball(g,0xbdccff,[0,0,6],[10,12,11],.12);
  }
  ball(head,0xf3b89b,[0,60,-28],[192,157,148]);
  // Share the cheek profile between the skin and the animated expression layer.
  function sculptFace(shell:boolean){
    const geo=new T.SphereGeometry(1,80,56,0,shell?Math.PI:2*Math.PI);
    const pos=geo.getAttribute("position"),uv=geo.getAttribute("uv");
    const offset=shell?1:0;
    for(let i=0;i<pos.count;i++){
      const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
      const cheek=Math.exp(-(((y+.56)/.3)**2));
      const jaw=T.MathUtils.smoothstep(-y,.62,1);
      const width=157+11*cheek-6*jaw+offset;
      const height=(132+offset)*Math.sign(y)*Math.abs(y)**.89+4*jaw;
      const depth=z*(135+offset+8*cheek)+5*jaw;
      pos.setXYZ(i,x*width,height,depth);
      if(shell)uv.setXY(i,.5+x*width*2.8/1024,.5+height*2.8/880);
    }
    geo.computeVertexNormals();
    return geo;
  }
  mesh(head,sculptFace(false),0xffe8e4).position.set(0,15,43);
  const faceGeo=sculptFace(true);
  const pos=faceGeo.getAttribute("position");
  // Give the irises a gentle convex surface for moving reflections.
  for(let i=0;i<pos.count;i++){
    const d=((Math.abs(pos.getX(i))-63)/35)**2+((pos.getY(i)+32)/36)**2;
    pos.setZ(i,pos.getZ(i)+5*Math.max(0,1-d)**2);
  }
  faceGeo.computeVertexNormals();
  const expressions=[portrait(false),portrait(true)];
  const face=new T.Mesh(faceGeo,new T.MeshPhysicalMaterial({map:expressions[0],transparent:true,depthWrite:false,roughness:.35,specularIntensity:.23}));
  face.position.set(0,15,43);face.name="Expression";head.add(face);
  const tails=[],arms=[],feet=[];
  for(const s of [-1,1]){
    // Sculpt the helix and recessed concha as a single continuous surface.
    const pinna=new T.SphereGeometry(1,24,16);
    const ep=pinna.attributes.position;
    for(let k=0;k<ep.count;k++){
      const x=ep.getX(k),y=ep.getY(k),z=ep.getZ(k);
      const hollow=s*x>0?14*Math.exp(-4*(y*y+z*z)):0;
      ep.setXYZ(k,s*156+x*24-s*hollow,-46+y*30,23+z*(23+y*4)-6*y);
    }
    pinna.computeVertexNormals();mesh(head,pinna,skin);
    lock(head,hair,[[s*112,124,36],[s*172,68,47],[s*167,1,57],[s*139,-78,73],[s*120,-95,101]],[5,34,33,20,.2],1.4);
    // Cross-sections from the part to the tie. The lower edge rolls under
    // the skull, while the upper edge disappears inside the bonnet.
    const nape=new T.PlaneGeometry(1,1,42,32);
    const np=nape.attributes.position,nu=nape.attributes.uv;
    const contours=[
      [[0,104,-202],[58,102,-196],[144,107,-155],[189,106,-76],[200,104,19]],
      [[0,-24,-184],[59,-18,-182],[145,-4,-142],[184,6,-77],[193,26,19]],
      [[0,-72,-139],[49,-82,-153],[126,-65,-126],[177,-43,-79],[179,-32,18]],
      [[0,-94,-83],[50,-107,-94],[116,-92,-91],[159,-69,-59],[153,-55,18]],
      [[0,-82,-9],[46,-96,-24],[94,-86,-30],[133,-65,-22],[140,-35,23]]
    ].map(line=>new T.CatmullRomCurve3(line.map(([x,y,z])=>new T.Vector3(s*x,y,z))));
    for(let i=0;i<=42;i++){
      const u=i/42;
      const profile=new T.CatmullRomCurve3(contours.map(c=>c.getPoint(u)));
      for(let j=0;j<=32;j++){
        const k=j*43+(s===1?42-i:i),t=j/32;
        const p=profile.getPoint(t);
        const flow=t+.14*Math.sin(u*4.3+t*2.8)-u*.12;
        const channel=2.7*Math.sin(flow*34+.6*Math.cos(u*7))+1.05*Math.cos(flow*62+u);
        p.z-=channel+4*Math.sin(Math.PI*u);
        p.y+=channel*.42;
        np.setXYZ(k,p.x,p.y,p.z);
        nu.setXY(k,.2+flow*.63,u);
      }
    }
    nape.computeVertexNormals();mesh(head,nape,hair);
    lock(head,hair,[[s*85,159,79],[s*142,93,114],[s*155,14,100],[s*132,-68,124],[s*82,-108,147]],[12,45,42,26,.3]);
    lock(head,0xffdfcc,[[s*92,149,117],[s*121,63,151],[s*129,-21,149],[s*103,-55,152],[s*81,-59,155]],[8,27,21,9,.1]);
    lock(head,hair,[[s*33,175,110],[s*72,115,156],[s*99,61,159],[s*130,3,139]],[3,42,28,.1]);
    lock(head,0xffead5,[[s*120,139,136],[s*164,56,120],[s*168,-35,121]],[1,2,.1]);
    lock(head,0xffdfcc,[[s*117,130,98],[s*159,59,81],[s*161,-32,90],[s*139,-87,114],[s*107,-105,152]],[6,29,23,11,.1]);
    // Tapered temple wisps bridge the fringe and the tucked side locks.
    for(let k=0;k<5;k++){
      const d=k*4+s*1.8;
      lock(head,k%2?hair:0xffdfcc,[[s*(48+d),150,138],[s*(75+d),96,172-d*.3],
        [s*(103+d),40,163-d*.4],[s*(122+d),-13,157-d*.5],
        [s*(104+d),-50-d,150],[s*(77+d*1.4),-63-d*.6,154]],
        [.1,5+k,6+k*.5,3.6,1.5,.07],.48);
    }
    // Sweep a curved patch from the part line past the temples. Each row
    // controls the inner edge, crown and outer edge independently.
    const guides=[
      [[35,160,129],[55,114,173],[73,69,174],[105,15,159],[111,-37,149],[86,-61,157]],
      [[78,159,125],[106,110,159],[130,62,156],[143,6,145],[132,-46,145],[88,-63,157]],
      [[130,143,82],[159,95,103],[174,41,107],[169,-16,110],[146,-64,125],[93,-70,151]]
    ].map(row=>new T.CatmullRomCurve3(row.map(([x,y,z])=>new T.Vector3(x*s,y,z))));
    const panel=new T.PlaneGeometry(1,1,30,42);
    const coords=panel.getAttribute("uv"),pp=panel.getAttribute("position");
    for(let k=0;k<pp.count;k++){
      const t=1-coords.getY(k),u=s<0?1-coords.getX(k):coords.getX(k);
      const [inner,crest,outer]=guides.map(curve=>curve.getPoint(t));
      const point=inner.multiplyScalar((1-u)**2).addScaledVector(crest,2*u*(1-u)).addScaledVector(outer,u*u);
      point.z+=Math.sin(Math.PI*u)*(8+Math.cos(19*u+t*3))*Math.sin(Math.PI*t);
      pp.setXYZ(k,point.x,point.y,point.z);coords.setXY(k,u*.24,t);
    }
    panel.computeVertexNormals();mesh(head,panel,hair);
    const tail=group(head,"Curl",s*182,-78,-59);
    tails.push(tail);
    // A single flowing mass prevents adjacent tubes from casting stripes on one another.
    const core=lock(tail,hair,[[0,0,0],[s*52,-39,-21],[s*68,-94,-29],[s*51,-142,-10],
      [s*54,-176,-12],[s*76,-193,-22],[s*105,-182,-47],[s*107,-164,-58],[s*96,-157,-60]],
      [14,37,41,34,25,16,9,4,.15],1.04);
    lock(tail,0xffecdc,[[0,0,5],[s*90,-42,-22],[s*116,-99,-15],[s*87,-149,6]],[.8,1.1,1,.1]);
    tail.add(flyaways(core.geometry,s===1?604:963));
    for(let j=0;j<6;j++){
      const d=j*5;
      lock(head,j%2?0xffeadb:hair,[[s*(90+d),144,121],[s*(134+d),78,145-d*.6],
        [s*(144+d*1.8),9,138-d],[s*(130+d*2),-52,135-d],
        [s*(91+d*2.3),-84-j*4,148-d]],[.15,1.2,1.6,.84,.05]);
    }
    // Wrap the tie around the hair so the front and back folds meet in profile.
    const tie=ball(tail,blue,[s*3,0,3],[24,11,31],s*.33);
    tie.rotation.x=.11*s;
    bow(tail,[s*6,-2,29],1.17,s*.46);
    bow(tail,[s*5,-1,-22],1.08,s*.4);
  }
  // A shared fringe surface keeps the roots continuous. Grooves deepen at the tips.
  const fringe=new T.PlaneGeometry(1,1,84,28);
  const fp=fringe.getAttribute("position"),fu=fringe.getAttribute("uv");
  for(let i=0;i<fp.count;i++){
    const u=2*fu.getX(i)-1,along=1-fu.getY(i);
    const t=Math.min(1,along*28/25);
    const fold=Math.max(0,along*28-25)*Math.PI/6;
    const flow=u+.058*Math.sin(4*u+3*t)+.02*Math.cos(7*u-t);
    const groove=Math.pow(.5+.5*Math.cos(flow*14.1+.75*Math.sin(6*flow)),8);
    const notch=(at:number,width:number)=>Math.exp(-(((flow-at)/width)**2));
    const tips=4*notch(-.62,.046)+1*notch(-.19,.026)+2*notch(.37,.042)+7*notch(.72,.055);
    const x=64*u*(.68+.39*Math.sin(t*2.45))+3*Math.sin(4*t+u);
    const y=169-151*t+t**6*(7*u*u+tips+1.2*Math.sin(8*u+.4))-4*Math.sin(fold);
    const z=128+68*Math.sin(t*1.94)-16*u*u-.84*groove*t-.45*tips*t**4-16*(1-Math.cos(fold));
    fp.setXYZ(i,x,y,z);fu.setXY(i,flow*.25+.5,along);
  }
  fringe.computeVertexNormals();mesh(head,fringe,hair);
  for(let j=-5;j<=5;j++){
    const x=j*9.6+Math.sin(4*j)*3;
    lock(head,j%2?0xffead5:0xf9c9b0,[[x*.62,139,163],[x*.9,91,179],
      [x+Math.sin(j)*4,47,194-10*(x/50)**2],[x*.92+4*Math.cos(j),14+2*Math.sin(j*2)+Math.abs(j)*.8,189-13*(x/50)**2]],[.1,1.05,.79+.52*Math.cos(j*4),.03]);
  }
  for(let i=0;i<2;i++){
    const x=75+16*i,y=94-29*i;
    ball(head,blue,[x+23,y+6,176],[31,5,6],.27);
    ball(head,white,[x,y,185],[15,15,14]);
  }
  // The bonnet rises above the fringe and drops behind the ponytails.
  const hood=new T.SphereGeometry(1,72,32,0,Math.PI*2,0,Math.PI/2);
  const hp=hood.getAttribute("position");
  for(let i=0;i<hp.count;i++){
    const y=hp.getY(i),z=hp.getZ(i);
    hp.setXYZ(i,hp.getX(i)*231,92+188*y+z*98-45*Math.max(0,z)*(1-z*z),z*(z<0?246:209)-9);
  }
  hood.computeVertexNormals();mesh(head,hood,cream);
  // One scalloped fleece band with continuous normals across the lobes.
  const brim=new T.TorusGeometry(1,.1,20,224);
  const bp=brim.getAttribute("position"),bu=brim.getAttribute("uv");
  for(let i=0;i<bp.count;i++){
    const a=bu.getX(i)*Math.PI*2,b=bu.getY(i)*Math.PI*2;
    const z=Math.cos(a),x=Math.sin(a),lobe=Math.cos(14*a+.6*Math.sin(5*a));
    const radius=30+4.2*lobe+1.8*Math.cos(23*a)+1.3*Math.sin(9*a+2*b)+.8*Math.cos(31*a-3*b);
    const out=radius*Math.cos(b);
    bp.setXYZ(i,(231+out)*x,88+98*z-45*Math.max(0,z)*(1-z*z)+2*lobe+radius*Math.sin(b),
      ((z<0?246:209)+out)*z-9);
  }
  brim.computeVertexNormals();
  const pile=0xfff8fb;
  mesh(head,brim,pile);
  for(const s of [-1,1]){
    // Shape a cupped ear with a rolled rim, pink lining and tapered tip.
    for(const [tint,scale,depth,base] of [[cream,1,42,-24],[white,.95,33,1],[0xffbaba,.62,19,16]]){
      const ear=new T.SphereGeometry(1,26,18);
      const p=ear.getAttribute("position");
      for(let i=0;i<p.count;i++){
        const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
        const r=x*x+y*y;
        const u=scale*(64*x*(1-.31*y)+s*6*y*y);
        const v=scale*(72*y+9*(1-y*y));
        const cup=z>0?(tint===white?24:tint===cream?12:10)*Math.exp(-3.2*r):0;
        p.setXYZ(i,s*195+.77*u+s*.638*v,185-s*.638*u+.77*v,base+z*depth-cup-9*y);
      }
      ear.computeVertexNormals();mesh(head,ear,tint);
    }
    lock(head,0x824347,[[s*76,252,26],[s*79,292,27],[s*82,311,28],[s*82,315,28]],[24,16,6,.2],1);
    ball(head,0x693c3a,[s*64,239,185],[13,12,12]);
    ball(head,white,[s*24,205,206],[39,29,26],-s*.23);
  }
  const nose=new T.SphereGeometry(1,24,16);
  const tip=nose.attributes.position;
  for(let i=0;i<tip.count;i++){
    const x=tip.getX(i),y=tip.getY(i),z=tip.getZ(i);
    tip.setXYZ(i,15*x*(1+.47*y),227+10*y+3*Math.abs(x)-3*Math.exp(-18*x*x),230+8*z);
  }
  nose.computeVertexNormals();mesh(head,nose,0xff7291);
  for(let i=-1;i<=1;i++)ball(head,white,[i*19,293-Math.abs(i)*10,0],[25,26,26]);
  bow(head,[-180,135,175],1.11,.91);
  // Fleece-lined jacket and boots.
  // Rounded jacket panels gather at the hem and elbow, with a recessed front seam.
  function garment(parent:T.Group,sleeve:boolean){
    const geo=new T.SphereGeometry(1,sleeve?36:80,40);
    const p=geo.getAttribute("position");
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i),a=Math.atan2(x,z);
      const hem=Math.exp(-(((y+.54)/.34)**2));
      const shoulder=Math.exp(-(((y-.55)/.32)**2));
      const gather=hem*(Math.sin(9*a+1.8*y)+.45*Math.cos(15*a-3*y))
        +shoulder*Math.sin(7*a-2*y);
      if(sleeve){
        const elbow=Math.exp(-(((y+.27)/.38)**2))*Math.sin(13*y+2*x+z);
        const r=32+1.25*gather+1.4*elbow-3*y;
        p.setXYZ(i,x*r,-30+55*y,z*(r+3));
      }else{
        const seam=z>0?3.6*Math.exp(-((x/.043)**2)):0;
        const r=84-11*y+2.4*gather+6*hem;
        p.setXYZ(i,x*r,160+85*y+hem*1.6*Math.sin(5*a),z*(r*.85-seam));
      }
    }
    geo.computeVertexNormals();
    mesh(parent,geo,cream);
  }
  garment(model,false);
  const collar=new T.TorusGeometry(1,.1,16,56);
  const cp=collar.attributes.position,cu=collar.attributes.uv;
  for(let i=0;i<cp.count;i++){
    const a=cu.getX(i)*Math.PI*2,b=cu.getY(i)*Math.PI*2;
    const stitch=1.4*Math.sin(11*a+.72*Math.cos(b))+.9*Math.sin(17*a+b);
    const radius=(18+stitch)*Math.cos(b);
    cp.setXYZ(i,(69+radius)*Math.sin(a),225-8*Math.cos(a)+
      (19+stitch)*Math.sin(b)-5*Math.exp(-((Math.sin(a)*4)**2)),(64+radius)*Math.cos(a));
  }
  collar.computeVertexNormals();mesh(model,collar,white);
  const band=new T.TorusGeometry(71,16.5,18,72);
  const edgePos=band.getAttribute("position");
  for(let i=0;i<edgePos.count;i++){
    const x=edgePos.getX(i),z=edgePos.getY(i);
    edgePos.setXYZ(i,x,96-edgePos.getZ(i)+1.1*Math.sin(x*.08)+.7*Math.sin(z*.19+x*.21),z*.86);
  }
  band.computeVertexNormals();mesh(model,band,white);
  lock(model,0xf5d9a9,[[0,207,54],[0,177,67],[0,149,73],[0,126,72],[0,103,64]],[1,1.3,1.35,1.35,1]);
  for(const s of [-1,1]){
    const arm=group(model,"Sleeve",s*64,195,0);arms.push(arm);
    garment(arm,true);
    ball(arm,white,[0,-66,0],[34,19,37]);
    ball(arm,skin,[0,-91,0],[24,29,24]);
    ball(model,white,[s*40,77,0],[43,21,55]);
    ball(model,skin,[s*43,55,0],[31,36,32]);
    const foot=group(model,"Boot",s*44,26,0);feet.push(foot);
    ball(foot,white,[0,0,12],[42,27,59]);
    ball(foot,white,[0,16,0],[38,18,42]);
    bow(foot,[0,12,56],.36,0);
    lock(model,blue,[[s*16,208,53],[s*17,191,69],[s*21,171,75],[s*23,154,78]],[3.8,4,3.7,3.6],1);
    ball(model,white,[s*23,154,80],[12,12,12]);
    ball(model,0xfff2d3,[s*52,127,58],[24,17,13],s*-.4).rotation.y=s*.52;
    lock(model,blue,[[s*35,145,74],[s*42,137,72],[s*55,132,67],[s*69,132,54]],[2,3.6,3.2,1],1);
  }

  // Object-space noise keeps neighboring fibers in small tufts as the joint moves.
  function fuzz(x:number,y:number,z:number){
    return .55*Math.sin(x*.16+y*.29+Math.sin(z*.21))*Math.cos(z*.23-y*.12)
      +.3*Math.cos(x*.47-z*.34+y*.27)+.15*Math.sin(x*1.1+z*.55);
  }
  // Batch rigid pieces per joint, keeping curls, sleeves and boots articulated.
  // Bake the ribbon transforms into the owning joint to share draw calls.
  const ribbons:T.Group[]=[];
  model.traverse(o=>{if(o instanceof T.Group && o.name==="Ribbon")ribbons.push(o)});
  for(const ribbon of ribbons){
    const joint=ribbon.parent!;
    ribbon.updateMatrix();
    for(const piece of [...ribbon.children]){
      piece.applyMatrix4(ribbon.matrix);joint.add(piece);
    }
    joint.remove(ribbon);
  }
  const fringeShade=hairFringe(head,silk);
  const groups:T.Group[]=[];
  model.traverse(o=>{if(o instanceof T.Group) groups.push(o)});
  for(const parent of groups){
    const bins=new Map<T.Material,T.BufferGeometry[]>();
    for(const m of [...parent.children]){
      if(!(m instanceof T.Mesh) || m===face || m.name==="Loose hair") continue;
      m.updateMatrix();
      const copy=m.geometry.clone().applyMatrix4(m.matrix);
      const list=bins.get(m.material)??[];
      list.push(copy);bins.set(m.material,list);
      parent.remove(m);
      if(m.geometry!==unit && m.geometry!==small) m.geometry.dispose();
    }
    for(const [mat,list] of bins){
      const merged=mergeGeometries(list);
      // Bake soft occlusion under the brim and along the cheek into the rigid head.
      if(parent===head && mat instanceof T.MeshStandardMaterial && (mat.map===silk || mat===materials.get(0xffe8e4))){
        const p=merged.getAttribute("position"),colors=[];
        const normals=merged.getAttribute("normal");
        const dir=new T.Vector3(),base=new T.Vector3();
        for(let i=0;i<p.count;i++){
          const x=Math.abs(p.getX(i)),y=p.getY(i),z=p.getZ(i);
          if(mat.map===silk){
            base.set(p.getX(i),y-40,z).normalize();
            dir.fromBufferAttribute(normals,i);
            if(dir.dot(base)>0){
              dir.lerp(base,.54).normalize();
              normals.setXYZ(i,dir.x,dir.y,dir.z);
            }
          }
          const occlusion=mat.map===silk
            ? Math.exp(-(((y-84-z*.43)/48)**2))*.17
            : .12*T.MathUtils.smoothstep(x,85,150)+fringeShade(p.getX(i),y,z);
          colors.push(1-occlusion*.63,1-occlusion,1-occlusion*.92);
        }
        merged.setAttribute("color",new T.Float32BufferAttribute(colors,3));
        const shaded=mat.clone();shaded.vertexColors=true;
        if(mat.map===silk){shaded.name="Silk";hairLight(shaded)}
        else skinLight(shaded);
        const part=new T.Mesh(merged,shaded);
        part.castShadow=part.receiveShadow=true;parent.add(part);
        list.forEach(g=>g.dispose());continue;
      }
      // Approximate contact shadows and warm bounce from the coat on the fleece.
      if(mat instanceof T.MeshStandardMaterial && mat.map===fleece){
        velvetLight(mat);
        const pos=merged.getAttribute("position"),rgb=[];
        for(let k=0;k<pos.count;k++){
          const y=pos.getY(k),z=pos.getZ(k),x=pos.getX(k);
          const seam=parent===model && mat===materials.get(cream) && z>0
            ? .13*Math.exp(-((x/3.4)**2)) : 0;
          const shade=parent===model
            ?seam+.24*Math.exp(-(((y-198)/26)**2))+.13*Math.exp(-(((y-114)/14)**2))
            :parent===head?.16*Math.exp(-(((y-95-.43*z)/32)**2)):0;
          const nap=.032*fuzz(x,y,z);
          rgb.push(1-.48*shade+nap,1-shade+nap,1-.91*shade+nap);
        }
        merged.setAttribute("color",new T.Float32BufferAttribute(rgb,3));
        mat.vertexColors=true;
      }
      if(mat instanceof T.MeshStandardMaterial && mat.map===silk){
        mat.name="Silk";hairLight(mat);
        const p=merged.getAttribute("position");
        merged.setAttribute("color",new T.Float32BufferAttribute(new Float32Array(p.count*3).fill(1),3));
        mat.vertexColors=true;
      }
      const m=new T.Mesh(merged,mat);
      m.receiveShadow=true;
      m.castShadow=mat instanceof T.MeshStandardMaterial && (mat.map===silk||mat.map===fleece||mat===materials.get(skin));
      if(mat instanceof T.MeshStandardMaterial && mat===materials.get(skin)){m.name='Skin';skinLight(mat)}
      parent.add(m);list.forEach(g=>g.dispose());
    }
  }
  arms[0].rotation.z=-.29;arms[1].rotation.z=.29;
  bakeContact(model,animated);
  bakeBounce(model);
  // One tapered triangle carries a small fan of individual, curved fibers.
  // Give every tile a gutter so distant mip levels keep a soft silhouette.
  const tuftArt=document.createElement("canvas");
  tuftArt.width=tuftArt.height=256;
  const brush=tuftArt.getContext("2d")!;
  let tuftSeed=607;
  const next=()=> (tuftSeed=tuftSeed*16807%2147483647)/2147483647;
  for(let tile=0;tile<16;tile++){
    brush.save();brush.translate((tile%4)*64,Math.floor(tile/4)*64);
    brush.strokeStyle="#fff";brush.lineCap="round";
    const bend=next()*12-6;
    for(let j=0;j<19;j++){
      const start=7+next()*50,end=4+next()*26;
      const tip=32+(start-32)*end/85;
      brush.lineWidth=.8+next()*2.1;
      brush.globalAlpha=.45+next()*.55;
      brush.beginPath();brush.moveTo(start,61);
      brush.bezierCurveTo(start+bend,47,tip+next()*9-4,end+10,tip,end);
      brush.stroke();
    }
    brush.restore();
  }
  // Keep the transparent texels white to prevent dark fringes after filtering.
  const pixels=brush.getImageData(0,0,256,256);
  for(let k=0;k<pixels.data.length;k+=4)pixels.data[k]=pixels.data[k+1]=pixels.data[k+2]=255;
  const tuftMap=new T.DataTexture(new Uint8Array(pixels.data.buffer),256,256);
  tuftMap.generateMipmaps=true;tuftMap.minFilter=T.LinearMipmapLinearFilter;
  tuftMap.magFilter=T.LinearFilter;tuftMap.colorSpace=T.SRGBColorSpace;tuftMap.needsUpdate=true;
  let seed=125;
  const random=()=> (seed=seed*16807%2147483647)/2147483647;
  for(const joint of [head,model,...arms]){
    const verts:number[]=[],colors:number[]=[],tuftUV:number[]=[];
    const p=new T.Vector3(),n=new T.Vector3(),t=new T.Vector3();
    for(const part of joint.children){
      if(!(part instanceof T.Mesh)||part.material.map!==fleece)continue;
      const geo=part.geometry,idx=geo.index,positions=geo.attributes.position;
      const tint=part.material.color;
      const tri=[new T.Vector3(),new T.Vector3(),new T.Vector3()];
      const edge=new T.Vector3(),ac=new T.Vector3(),smooth=new T.Vector3();
      for(let k=0;k<idx.count;k+=3){
        const ids=[idx.getX(k),idx.getX(k+1),idx.getX(k+2)];
        tri.forEach((a,j)=>a.fromBufferAttribute(positions,ids[j]));
        const area=edge.subVectors(tri[1],tri[0]).cross(ac.subVectors(tri[2],tri[0])).length()*.5;
        const longPile=part.material===materials.get(pile);
        const count=Math.floor(area*(longPile?.074:.012)*(compact?.78:1)+random());
        for(let j=0;j<count;j++){
          const u=Math.sqrt(random()),w=random()*u;
          p.copy(tri[0]).multiplyScalar(1-u).addScaledVector(tri[1],u-w).addScaledVector(tri[2],w);
          n.fromBufferAttribute(geo.attributes.normal,ids[0]).multiplyScalar(1-u)
            .addScaledVector(smooth.fromBufferAttribute(geo.attributes.normal,ids[1]),u-w)
            .addScaledVector(smooth.fromBufferAttribute(geo.attributes.normal,ids[2]),w).normalize();
          t.set(random()-.5,random()-.5,random()-.5).cross(n).normalize();
          const clump=fuzz(p.x,p.y,p.z);
          const len=(longPile?4.4+random()*6.8:2.8+random()*4.2)*(1+.46*clump);
          const spread=longPile?1.35+random()*1.45:.94+random()*.68;
          const tile=Math.floor(random()*16);
          const drift=longPile?random()*6-3:.8;
          const shade=geo.attributes.color;
          smooth.fromBufferAttribute(shade,ids[0]).multiplyScalar(1-u)
            .addScaledVector(ac.fromBufferAttribute(shade,ids[1]),u-w)
            .addScaledVector(ac.fromBufferAttribute(shade,ids[2]),w);
          const comb=fuzz(p.z+12,p.x,p.y*.62);
          const tilt=fuzz(p.y*.78,p.z,p.x+22);
          for(const side of [-1,1,0]){
            const q=edge.copy(p).addScaledVector(t,side?side*spread:drift).addScaledVector(n,side?-.45:len);
            if(!side){q.x+=comb*len*.6;q.y+=len*(tilt*.52-.31);q.z+=clump*len*.5}
            verts.push(q.x,q.y,q.z);
            tuftUV.push((tile%4+.5+side*.48)/4,(Math.floor(tile/4)+(side?.98:.02))/4);
            const value=(side?.87:1.01)+.053*clump;
            const mix=side?.86:.39;
            colors.push(tint.r*value*(1-mix+mix*smooth.x),
              tint.g*value*(1-mix+mix*smooth.y),
              tint.b*value*(1-mix+mix*smooth.z));
          }
        }
      }
    }
    const geo=new T.BufferGeometry();
    geo.setAttribute("position",new T.Float32BufferAttribute(verts,3));
    geo.setAttribute("color",new T.Float32BufferAttribute(colors,3));
    geo.setAttribute("uv",new T.Float32BufferAttribute(tuftUV,2));
    const pileMat=new T.MeshBasicMaterial({map:tuftMap,vertexColors:true,side:T.DoubleSide,transparent:true,opacity:.42,depthWrite:false});
    pileMat.forceSinglePass=true;
    joint.add(new T.Mesh(geo,pileMat));
  }
  unit.dispose();small.dispose();
  const updateCloth=drape(model,arms);
  return {model,head,arms,feet,tails,face,expressions,fleece,silk,napMap,tuftMap,updateCloth};
}

export function mountDoll(canvas:HTMLCanvasElement, root:HTMLButtonElement, redraw=()=>{}){
  const context=canvas.getContext("webgl2",{alpha:true,antialias:true});
  if(!context)return;
  const renderer=new T.WebGLRenderer({canvas,context,alpha:true,antialias:true});
  const scene=new T.Scene();
  const camera=new T.OrthographicCamera(-366,366,366,-366,1,2400);
  camera.position.set(0,322,1400);
  const compact=matchMedia("(max-width: 700px), (pointer: coarse)").matches;
  const {model,head,arms,feet,tails,face,expressions,fleece,silk,napMap,tuftMap,updateCloth}=buildDoll(true,compact);
  scene.add(model);

  const updateContact=movingContact(model,head,arms,tails,feet);
  const light=new T.DirectionalLight(0xfff6f0,1.06);
  light.position.set(-400,930,650);
  light.target.position.y=330;
  light.castShadow=true;
  Object.assign(light.shadow.camera,{left:-420,right:420,top:420,bottom:-420,near:1,far:1800});
  const shadowSize=compact?384:512;
  light.shadow.mapSize.set(shadowSize,shadowSize);light.shadow.intensity=.17;light.shadow.normalBias=2;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
  const rim=new T.DirectionalLight(0xfff5eb,1.78);rim.position.set(2,3,-4);
  const bounce=new T.PointLight(0xffe9d8,107000,1250,2);
  bounce.position.set(275,-145,360);
  scene.add(light,light.target,rim,bounce,new T.HemisphereLight(0xfffaff,0xffedf1,2.37));
  // Measure only continuous animation frames. Idle wakeups and initial shader
  // compilation should never trigger a permanent resolution drop.
  let budget=compact?(navigator.hardwareConcurrency<=4?512:640):800;
  let lastDraw=0,slow=0,samples=0;
  const resize=()=>{
    const n=Math.min(budget,Math.max(448,Math.round(root.clientWidth*devicePixelRatio)));
    if(canvas.width!==n) renderer.setSize(n,n,false);
  };
  resize();
  const observer=new ResizeObserver(()=>{
    const previous=canvas.width;
    resize();
    if(previous!==canvas.width) redraw();
  });
  observer.observe(root);
  const lost=()=>{delete root.dataset.three};
  canvas.addEventListener("webglcontextlost",lost);
  canvas.addEventListener("webglcontextrestored",redraw);
  return {
    draw(now:number,action:string,elapsed:number,lean:number,force:number,lift:number,gather:number,wave:number,_px:number,_py:number,turn:number,contact=true){
      if(document.hidden||context.isContextLost())return;
      const gap=now-lastDraw;
      if(compact && budget>448 && lastDraw && gap>0 && gap<75){
        if(gap>28)slow++;
        if(++samples===24){
          if(slow>=12){budget=Math.max(448,budget-96);resize()}
          samples=slow=0;
        }
      }else samples=slow=0;
      lastDraw=now;
      const t=now/1000;
      model.rotation.y=Number(root.dataset.yaw??-.16);
      camera.position.y=328+lift*15;
      model.position.y=lift*40-force*8+Math.sin(t*2.4)*3;
      head.rotation.z=.018*Math.sin(t*1.9)-lean*.1+(action==="pat"?.09*Math.sin(elapsed*.01):0);
      head.rotation.x=force*.065+(action==="sleep"?.16:0);
      head.rotation.y=.025*Math.sin(t*1.3);
      const closed=["sleep","stroke","hug","pat","head"].includes(action)||t%4.3>4.14;
      face.material.map=expressions[closed?1:0];
      face.material.specularIntensity=closed?0:.23;
      for(let i=0;i<2;i++){
        const s=i*2-1;
        tails[i].rotation.z=s*(lift*.33+.055*Math.sin(t*2.5))+.023*turn;
        arms[i].rotation.z=s*(.29+wave*1.3-gather*.8+(action==="paw"?.9:0));
        arms[i].rotation.x=-gather*1.14;
        arms[i].position.z=gather*20;
        feet[i].rotation.x=s*lift*.68;
      }
      updateCloth(gather,lift,force,wave);
      updateContact(contact);
      renderer.render(scene,camera);
      if(!context.isContextLost() && root.dataset.three!=="ready")root.dataset.three="ready";
    },
    destroy(){
      observer.disconnect();canvas.removeEventListener("webglcontextlost",lost);
      canvas.removeEventListener("webglcontextrestored",redraw);
      model.traverse(o=>{if(o instanceof T.Mesh){o.geometry.dispose();o.material.dispose()}});
      expressions.forEach(m=>m.dispose());fleece.dispose();silk.dispose();napMap.dispose();tuftMap.dispose();
      light.shadow.dispose();renderer.dispose();delete root.dataset.three;
    }
  };
}
