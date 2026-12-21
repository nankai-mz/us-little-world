import * as T from "three";

// Low-resolution diffuse transport for the rest pose. Accumulate the lit
// surfaces once, trace to the first occupied cell along 14 directions, then
// sample the local incoming light on the outward side of each vertex.
export function bakeBounce(model:T.Group){
  const n=36, plane=n*n, size=n**3, pitch=24;
  const weight=new Float32Array(size),light=new Float32Array(size*3);
  const point=new T.Vector3(),normal=new T.Vector3();
  const key=new T.Vector3(-.5,.78,.68).normalize();
  const parts:T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>[]=[];
  model.updateMatrixWorld(true);
  model.traverse(o=>{
    if(!(o instanceof T.Mesh)||!(o.material instanceof T.MeshStandardMaterial)||o.material.transparent)return;
    const p=o.geometry.attributes.position,norm=o.geometry.attributes.normal;
    if(!norm)return;
    if(o.geometry.attributes.color)parts.push(o);
    const albedo=o.material.color;
    for(let i=0;i<p.count;i++){
      point.fromBufferAttribute(p,i).applyMatrix4(o.matrixWorld);
      normal.fromBufferAttribute(norm,i).transformDirection(o.matrixWorld);
      const h=Math.round(point.x/pitch)+18+n*(Math.round(point.y/pitch)+4)+plane*(Math.round(point.z/pitch)+18);
      const e=.26+.68*Math.max(0,normal.dot(key))+.12*normal.y;
      light[3*h]+=e*albedo.r;light[3*h+1]+=e*albedo.g;light[3*h+2]+=e*albedo.b;
      weight[h]++;
    }
  });
  const incoming=new Float32Array(size*3);
  const dirs=[1,-1,n,-n,plane,-plane];
  for(const x of [-1,1])for(const y of [-n,n])for(const z of [-plane,plane])dirs.push(x+y+z);
  for(let h=0;h<size;h++){
    if(!weight[h])continue;
    for(const d of dirs){
      // March from each source over empty cells, with distance falloff.
      for(let k=1;k<=5;k++){
        const q=h+k*d;
        if(q<0||q>=size||weight[q]||Math.abs(q%n-h%n)>k||
           Math.abs(Math.floor(q/n)%n-Math.floor(h/n)%n)>k)break;
        const gain=.095/(weight[h]*(1+.17*k*k));
        for(let c=0;c<3;c++)incoming[q*3+c]+=light[h*3+c]*gain;
      }
    }
  }
  const sum=new T.Vector3();
  for(const m of parts){
    const {position:p,normal:norm,color}=m.geometry.attributes;
    for(let i=0;i<p.count;i++){
      normal.fromBufferAttribute(norm,i).transformDirection(m.matrixWorld);
      point.fromBufferAttribute(p,i).applyMatrix4(m.matrixWorld).addScaledVector(normal,31).multiplyScalar(1/pitch);
      const x=point.x+18,y=point.y+4,z=point.z+18;
      const a=Math.floor(x),b=Math.floor(y),c=Math.floor(z);
      sum.setScalar(0);
      for(let j=0;j<8;j++){
        const dx=j&1,dy=(j>>1)&1,dz=j>>2;
        const q=3*(a+dx+n*(b+dy)+plane*(c+dz));
        const w=(dx?x-a:1-x+a)*(dy?y-b:1-y+b)*(dz?z-c:1-z+c);
        sum.x+=incoming[q]*w;sum.y+=incoming[q+1]*w;sum.z+=incoming[q+2]*w;
      }
      color.setXYZ(i,color.getX(i)*(1+.62*sum.x),color.getY(i)*(1+.62*sum.y),color.getZ(i)*(1+.62*sum.z));
    }
  }
}
