import * as T from "three";

// The V coordinate runs from root to tip. Reconstruct its direction after
// deformation, including in the standalone viewer where the model is rescaled.
export function hairLight(material:T.MeshStandardMaterial){
  material.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace("#include <opaque_fragment>",`
      vec3 dpX=dFdx(vViewPosition), dpY=dFdy(vViewPosition);
      vec2 du=dFdx(vMapUv), dv=dFdy(vMapUv);
      vec3 axis=dpY*du.x-dpX*dv.x;
      axis*=sign(du.x*dv.y-dv.x*du.y)*inversesqrt(max(dot(axis,axis),1e-24));
      vec3 eye=isOrthographic ? vec3(0.,0.,1.) : normalize(vViewPosition);
      vec3 halfDir=normalize(eye+normalize(vec3(-.47,.65,.85)));
      float streak=dot(axis,halfDir);
      float strand=clamp(sampledDiffuseColor.g,0.,1.);
      float lobe=streak+.18+.23*(strand-.84);
      // Separate the cuticle reflection and the tinted internal lobe.
      float cuticle=exp(-22.*lobe*lobe);
      float internal=exp(-10.*(streak-.16)*(streak-.16));
      float facing=clamp(dot(normal,eye),0.,1.);

      vec3 backLamp=normalize(vec3(.38,.68,-.71));
      float forward=clamp(-dot(normal,backLamp)*.48+.52,0.,1.);
      float thin=1.-smoothstep(.06,.77,facing);
      float across=1.-abs(dot(backLamp,axis));
      float transmit=thin*(.38+.62*across)*(.45+.55*forward);
      vec3 absorb=exp(-vec3(.13,.42,.59)*(1.8-facing));
      float azimuth=clamp(dot(eye,backLamp)-dot(axis,eye)*dot(axis,backLamp),-1.,1.);
      float through=exp(-4.*(azimuth+.8)*(azimuth+.8));
      outgoingLight+=vec3(1.,.93,.89)*cuticle*(.046+.098*facing)*strand;
      outgoingLight+=absorb*(.063*internal+.14*through*thin)*(.4+.6*strand);
      outgoingLight+=vec3(.27,.18,.15)*transmit*(.52+.48*strand);
      #include <opaque_fragment>
    `);
  };
}

// Bake near-field ambient occlusion once in the doll's rest pose. A blurred
// occupancy volume approximates progressively wider cones along each normal.
export function bakeContact(model:T.Group,animated=false){
  const world=new T.Vector3(),dir=new T.Vector3();
  const N=80,step=10,plane=N*N;
  const field=new Float32Array(N**3),tmp=new Float32Array(field.length);
  const meshes:T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>[]=[];
  model.updateMatrixWorld(true);
  model.traverse(o=>{
    if(!("isMesh" in o)||o.name==="Expression")return;
    const m=o as T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>;
    if(!m.geometry.hasAttribute("normal"))return;
    if(animated && ['Sleeve','Boot','Curl'].includes(m.parent?.name??''))return;
    meshes.push(m);
    const p=m.geometry.getAttribute("position");
    for(let i=0;i<p.count;i++){
      world.fromBufferAttribute(p,i).applyMatrix4(m.matrixWorld);
      const x=Math.round((world.x)/step)+40;
      const y=Math.round((world.y)/step)+7;
      const z=Math.round((world.z)/step)+40;
      field[x+y*N+z*plane]=1;
    }
  });
  for(const stride of [1,N,plane]){
    for(let i=stride;i<field.length-stride;i++)
      tmp[i]=(field[i-stride]+2*field[i]+field[i+stride])*.25;
    field.set(tmp);
  }
  function sample(x:number,y:number,z:number){
    const i=Math.floor(x),j=Math.floor(y),k=Math.floor(z);
    const a=x-i,b=y-j,c=z-k,h=i+j*N+k*plane;
    const slice=(q:number)=>(field[q]*(1-a)+field[q+1]*a)*(1-b)
      +(field[q+N]*(1-a)+field[q+N+1]*a)*b;
    return slice(h)*(1-c)+slice(h+plane)*c;
  }
  for(const m of meshes){
    const g=m.geometry,p=g.getAttribute("position"),n=g.getAttribute("normal");
    const color=g.getAttribute("color");
    if(!color)continue;
    for(let i=0;i<p.count;i++){
      world.fromBufferAttribute(p,i).applyMatrix4(m.matrixWorld);
      dir.fromBufferAttribute(n,i).transformDirection(m.matrixWorld);
      const x=(world.x)/step+40,y=(world.y)/step+7,z=(world.z)/step+40;
      const at=(d:number)=>sample(x+d*dir.x,y+d*dir.y,z+d*dir.z);
      const ao=(world.y<90?.48:1)*Math.min(.29,.31*at(1.7)+.15*at(3.1));
      color.setXYZ(i,color.getX(i)*(1-.62*ao),color.getY(i)*(1-ao),color.getZ(i)*(1-.94*ao));
    }
  }
}



// Estimate projected solid angle at each vertex. Spheres follow the moving
// joints; only their centers change per frame, without a screen-space depth pass.
export function movingContact(model:T.Group,head:T.Group,arms:T.Group[],tails:T.Group[],feet:T.Group[]){
  const proxies:{node:T.Group,offset:T.Vector3,radius:number}[]=[];
  function add(node:T.Group,x:number,y:number,z:number,radius:number){
    proxies.push({node,offset:new T.Vector3(x,y,z),radius});
  }
  add(model,0,154,0,71);
  add(head,0,12,31,123);
  add(head,0,24,-82,110);
  for(let i=0;i<2;i++){
    const s=i*2-1;
    add(arms[i],0,-34,0,31);
    add(arms[i],0,-85,0,26);
    add(tails[i],s*49,-42,-16,33);
    add(tails[i],s*64,-108,-21,37);
    add(feet[i],0,3,16,34);
  }
  const spheres=proxies.map(()=>new T.Vector4());
  const done=new Set<T.MeshStandardMaterial>();
  model.traverse(o=>{
    if(!(o instanceof T.Mesh))return;
    const mat=o.material;
    if(!(mat instanceof T.MeshStandardMaterial)||done.has(mat))return;
    done.add(mat);
    const previous=mat.onBeforeCompile.bind(mat);
    const key=mat.customProgramCacheKey();
    mat.customProgramCacheKey=()=>key+"-jointAO";
    mat.onBeforeCompile=(shader,renderer)=>{
      previous(shader,renderer);
      // Gentle highlight compression in linear light; no full-screen blur pass.
      shader.fragmentShader=shader.fragmentShader.replace("#include <opaque_fragment>",`
        vec3 excess=max(vec3(0.),outgoingLight-.81);
        outgoingLight=min(outgoingLight,vec3(.81))+excess/(1.+2.9*excess);
        outgoingLight+=.024*sqrt(max(outgoingLight,vec3(0.)));
        #include <opaque_fragment>
      `);
      shader.uniforms.uJointBounds={value:spheres};
      shader.vertexShader=`uniform vec4 uJointBounds[${spheres.length}];
        varying float vJointAO;
      `+shader.vertexShader.replace("#include <project_vertex>",`
        #include <project_vertex>
        vec3 worldP=(modelMatrix*vec4(transformed,1.)).xyz;
        vec3 worldN=normalize(mat3(modelMatrix)*objectNormal);
        float blocked=0.;
        for(int i=0;i<${spheres.length};i++){
          vec3 delta=uJointBounds[i].xyz-worldP;
          float radius=uJointBounds[i].w;
          float invD=inversesqrt(max(dot(delta,delta),.001));
          float cosine=dot(worldN,delta)*invD;
          float extent=min(radius*invD,1.);
          float weight=smoothstep(.14,.74,extent);
          blocked+=max(0.,cosine+.12)*extent*extent*weight;
        }
        vJointAO=1.-min(.47,blocked*.53);
      `);
      shader.fragmentShader="varying float vJointAO;\n"+shader.fragmentShader.replace(
        "#include <aomap_fragment>",`
        #include <aomap_fragment>
        reflectedLight.indirectDiffuse*=mix(vec3(1.),vec3(vJointAO),vec3(.78,1.,.96));
        reflectedLight.indirectSpecular*=vJointAO;
      `);
    };
  });
  const center=new T.Vector3();
  return (enabled=true)=>{
    model.updateMatrixWorld(true);
    proxies.forEach(({node,offset,radius},i)=>{
      center.copy(offset).applyMatrix4(node.matrixWorld);
      spheres[i].set(center.x,center.y,center.z,enabled?radius:0);
    });
  };
}




// Integrate a two-scale diffusion profile across the light terminator.
// On a curved surface the cosine varies faster near grazing incidence.
// Gaussian convolution of max(x,0) uses the normal PDF and an approximate CDF.
export function skinLight(mat:T.MeshStandardMaterial){
  mat.onBeforeCompile=shader=>{
    shader.fragmentShader=`
      vec3 blurredCosine(float x, vec3 sigma){
        vec3 q=clamp(x/sigma,-5.,5.);
        vec3 cdf=.5+.5*tanh(.797885*q*(1.+.044715*q*q));
        return x*cdf+sigma*.3989423*exp(-.5*q*q);
      }
    `+shader.fragmentShader.replace("#include <opaque_fragment>",`
      vec3 key=normalize(vec3(-.48,.73,.67));
      float nl=dot(normal,key);
      float edge=1.-clamp(normal.z,0.,1.);
      vec3 radius=vec3(.55,.32,.215)*(.85+.35*edge);
      vec3 scatter=mix(blurredCosine(nl,radius*.38),blurredCosine(nl,radius),.64);
      // Approximate the optical path through the curved skin along the rim light.
      float chord=max(.06,-dot(normal,normalize(vec3(.36,.46,-.83))));
      vec3 transmitted=exp(-vec3(1.75,3.55,5.1)*chord);
      float softBack=pow(max(.0,dot(normal,normalize(vec3(-.45,-.33,.84)))),2.);
      outgoingLight+=vec3(.082,.06,.062)*softBack;
      outgoingLight+=diffuseColor.rgb*(scatter-max(nl,0.))*.79;
      outgoingLight+=transmitted*vec3(.24,.125,.089)*(1.-smoothstep(-.58,.68,nl));
      #include <opaque_fragment>
    `);
  };
}

// Soft grazing scatter on the fabric base below the silhouette fibers.
export function velvetLight(mat:T.MeshStandardMaterial){
  mat.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace("#include <opaque_fragment>",`
      float fuzzEdge=1.-clamp(normal.z,0.,1.);
      float weave=clamp((sampledDiffuseColor.g-.84)*6.,0.,1.);
      outgoingLight+=vec3(.19,.155,.13)*fuzzEdge*fuzzEdge*(.62+.38*weave);
      #include <opaque_fragment>
    `);
  };
}
