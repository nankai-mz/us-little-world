import * as T from "three";

// Sample the front hair silhouette in head space. The mask stays aligned with
// the moving head and can also be baked into the exported skin vertex colors.
export function hairFringe(head:T.Group,silk:T.Texture){
  const size=112,mask=new Float32Array(size*size);
  for(const piece of head.children){
    if(!(piece instanceof T.Mesh)||piece.material.map!==silk)continue;
    const p=piece.geometry.getAttribute("position");
    for(let i=0;i<p.count;i++){
      const z=p.getZ(i);
      if(z<118)continue;
      const x=Math.round(p.getX(i)/3)+56,y=Math.round(p.getY(i)/3)+55;
      if(x<0||x>=size||y<0||y>=size)continue;
      const index=x+y*size;
      mask[index]=Math.max(mask[index],T.MathUtils.smoothstep(z,118,152));
    }
  }
  const tmp=new Float32Array(mask.length);
  for(const stride of [1,size,1,size]){
    tmp.fill(0);
    for(let i=4*stride;i<mask.length-4*stride;i++){
      for(let j=-4;j<=4;j++)tmp[i]+=mask[i+j*stride]*(5-Math.abs(j))/25;
    }
    mask.set(tmp);
  }
  return (x:number,y:number,z:number)=>{
    if(z<55||Math.abs(x)>154||y>120)return 0;
    const index=Math.round(x/3)+56+(Math.round((y+6)/3)+55)*size;
    return Math.min(.26,mask[index]*.58)*T.MathUtils.smoothstep(z,55,129);
  };
}

// Precompute deformation and normal deltas once. All knitted parts, trims,
// pockets and their fibers use the same local displacement field.
export function drape(model:T.Group,arms:T.Group[]){
  const pieces:T.Mesh[]=[];
  for(const joint of [model,...arms]){
    const sleeve=joint!==model;
    for(const piece of joint.children){
      if(!(piece instanceof T.Mesh)||piece.name==='Skin')continue;
      const g=piece.geometry as T.BufferGeometry;
      const pos=g.getAttribute("position"),normal=g.getAttribute("normal");
      const blend=(hug:boolean)=>{
        const delta=new T.Float32BufferAttribute(new Float32Array(pos.count*3),3);
        delta.name=hug?"Gather":"Bounce";
        for(let i=0;i<pos.count;i++){
          const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
          const height=sleeve?(y+85)/104:(y-75)/142;
          if(height<=0||height>=1)continue;
          const weight=Math.sin(Math.PI*height)**2;
          const front=T.MathUtils.smoothstep(z,-15,58);
          const crease=Math.sin(.145*y+.042*Math.abs(x)+.014*z);
          if(sleeve){
            const squeeze=hug?.11:.064;
            const bulge=weight*(squeeze*crease+(hug?.052:.028));
            delta.setXYZ(i,x*bulge,weight*(hug?5:-4),z*bulge-4*weight);
          }else if(hug){
            delta.setXYZ(i,-x*.086*weight,weight*(3+crease*1.8),
              weight*(front*(-9+3*crease)-1));
          }else{
            delta.setXYZ(i,x*.045*weight,weight*(8.5+crease*1.8),
              weight*(z*.051+front*2.7*crease));
          }
        }
        return delta;
      };
      g.morphTargetsRelative=true;
      g.morphAttributes.position=[blend(true),blend(false)];
      if(normal){
        g.morphAttributes.normal=g.morphAttributes.position.map(offset=>{
          const shape=new T.BufferGeometry(),p=pos.clone();
          for(let i=0;i<p.count;i++)p.setXYZ(i,pos.getX(i)+offset.getX(i),
            pos.getY(i)+offset.getY(i),pos.getZ(i)+offset.getZ(i));
          shape.setIndex(g.index);shape.setAttribute("position",p);shape.computeVertexNormals();
          const n=shape.getAttribute("normal");
          for(let i=0;i<n.count;i++)n.setXYZ(i,n.getX(i)-normal.getX(i),
            n.getY(i)-normal.getY(i),n.getZ(i)-normal.getZ(i));
          return n as T.BufferAttribute;
        });
      }
      piece.updateMorphTargets();pieces.push(piece);
    }
  }
  return (gather:number,lift:number,force:number,wave:number)=>{
    const bounce=T.MathUtils.clamp(lift-.82*force+.27*wave,-.65,1);
    for(const m of pieces){
      m.morphTargetInfluences![0]=gather;
      m.morphTargetInfluences![1]=bounce;
    }
  };
}
