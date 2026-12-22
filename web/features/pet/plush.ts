// Stable roots keep the nap from sparkling when a new expression mounts.
const makeFibers = () => Array.from({length: 1300}, (_, i) => {
  const angle = i * 2.399963 + .026*Math.sin(i*53);
  const r = Math.sqrt((i + .5) / 1300);
  const x = Math.cos(angle) * r, y = Math.sin(angle) * r;
  return {x: 100 + x * (92 + 4*y), y: 101 + y * 92,
    dx: x * 3 + Math.sin(i*47), dy: y * 3 + 1.3, phase: i * 13,
    length: .66 + Math.sin(i*73)*.29};
});

function brush(canvas: HTMLCanvasElement, time:number, lean:number, speed:number,
  force:number, px:number, py:number, lift:number, gather:number, wave:number) {
  const fibers = rabbitFibers ??= makeFibers();
  const c = canvas.getContext("2d");
  if (!c) return;
  c.setTransform(canvas.width/200,0,0,canvas.height/200,0,0);
  c.clearRect(0,0,200,200);
  // The window stays on the right as the animal rolls towards the finger.
  const light = c.createRadialGradient(152-lean*26,52-lift*18,2,145,64,82);
  light.addColorStop(0,"rgba(255,252,219,"+(.23+lift*.16)+")");
  light.addColorStop(1,"transparent");
  c.fillStyle = light;
  c.beginPath();
  c.ellipse(100,101,92,92,0,0,Math.PI*2);
  c.fill();
  for(const side of [-1,1]) {
    const x = 96+side*(51-30*gather+16*wave);
    const y = 134-18*gather-32*wave;
    const shadow=c.createRadialGradient(x,y,1,x,y,28);
    shadow.addColorStop(0,"rgba(130,56,16,"+(.18+.08*gather-.12*wave)+")");
    shadow.addColorStop(1,"transparent");
    c.fillStyle=shadow;
    c.fill();
  }
  if (force > 0) {
    const touch = c.createRadialGradient(px,py,0,px,py,34);
    touch.addColorStop(0,"rgba(154,74,33,"+force*.22+")");
    touch.addColorStop(.7,"rgba(255,249,225,"+force*.32+")");
    touch.addColorStop(1,"transparent");
    c.fillStyle = touch;
    c.fill();
  }
  c.lineWidth = .44;
  c.lineCap = "round";
  for (let layer=0;layer<3;layer++) {
    c.beginPath();
    c.strokeStyle = ["#aa54231c","#fff9df40","#fffdf94c"][layer];
    for(let i=layer;i<fibers.length;i+=3) {
      const f = fibers[i];
      const dx=f.x-px, dy=f.y-py;
      const local = force * Math.max(0,1-(dx*dx+dy*dy)/2100);
      const bend = Math.sin(time*.009+f.phase)*(.24+Math.abs(speed)) - speed*2;
      const tipX = (f.dx + bend + local*(dx*.19+lean*5))*f.length;
      const tipY = (f.dy + local*dy*.18 + lift*1.6)*f.length;
      c.moveTo(f.x,f.y);
      c.quadraticCurveTo(f.x+tipX*.32,f.y+tipY*.72,f.x+tipX,f.y+tipY);
    }
    c.stroke();
  }
}

let rabbitFibers: ReturnType<typeof makeFibers> | undefined;
// Independent damped springs for compression and sideways weight transfer.
export function plushMotion(root: HTMLButtonElement) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let rabbit:ReturnType<typeof import("./rabbit3d").mountRabbit>;
  let disposed=false;
  const glCanvas=root.querySelector<HTMLCanvasElement>(".mochi-gl");
  const doll = root.dataset.look==="doll";
  const mount = doll
    ? import("./doll3d").then(m=>m.mountDoll)
    : import("./rabbit3d").then(m=>m.mountRabbit);
  if(glCanvas) void mount.then(async mountRabbit=>{
    // Allow the preview to paint before synchronous geometry construction.
    if(doll) {
      const preview=root.querySelector<HTMLImageElement>(".mochi-poster");
      if(preview) await Promise.race([
        preview.decode().catch(()=>{}),
        new Promise(resolve=>setTimeout(resolve,250)),
      ]);
      await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
    }
    if(disposed) return;
    rabbit=mountRabbit(glCanvas,root,wake);
    wake();
  }).catch(()=>{if(!disposed) delete root.dataset.three});
  let frame=0, last=0, start=0, action="", nextFrame=0;
  let force=0, velocity=0, target=0, lean=0, turn=0, goal=0;
  let px=100,py=100;
  const css = (key:string,n:number) => {
    const value=n.toFixed(4);
    if(root.style.getPropertyValue("--"+key)!==value) root.style.setProperty("--"+key,value);
  };
  function update(now:number) {
    frame=0;
    if(rabbit && now<nextFrame-1){
      frame=requestAnimationFrame(update);
      return;
    }
    nextFrame=Math.max(now,nextFrame)+1000/60;
    const dt=Math.min(.032,(now-last)/1000);
    last=now;
    const elapsed=now-start;
    const jump=action==="play" || action==="foot";
    const active=elapsed < 1500 && !!action;
    const cycle=elapsed%500/500;
    const lift=jump && active ? Math.max(0,1-4*(cycle-.5)**2) : 0;
    const pulse=jump && active ? Math.max(0,1-Math.min(cycle,1-cycle)*6)*.85 :
      active && action==="belly" ? .36*Math.sin(elapsed*.027) : 0;
    if (reduced.matches) {
      lean=turn=velocity=force=0;
    } else {
      velocity+=((target+pulse-force)*385-23*velocity)*dt;
      force+=velocity*dt;
      turn+=((goal-lean)*200-18*turn)*dt;
      lean+=turn*dt;
    }
    css("press",force);
    css("lean",lean);
    css("lift",reduced.matches ? 0 : lift);
    css("lag",turn*.09);
    const moving = active && !reduced.matches;
    const gather = action==="hug" && !reduced.matches
      ? Math.min(1,elapsed/330)
      : moving && action==="feed"
      ? Math.max(0,Math.min(1,elapsed/336,(1400-elapsed)/224)) : 0;
    const wave = moving && (action==="play" || action==="belly") && elapsed<1260
      ? Math.sin(Math.PI*elapsed/420)**2 : 0;
    rabbit?.draw(reduced.matches?0:now,action,reduced.matches?0:elapsed,lean,force,reduced.matches?0:lift,gather,wave,px,py,turn);
    if(!doll && !root.dataset.three) {
      const canvas=root.querySelector<HTMLCanvasElement>(".bun-body canvas");
      if(canvas) brush(canvas,now,lean,turn*.11,Math.max(0,force),px,py,reduced.matches?0:lift,gather,wave);
    }
    const settling=Math.abs(velocity)+Math.abs(force-target)+Math.abs(turn)+Math.abs(goal-lean);
    if(!reduced.matches && (active || settling>.008)) frame=requestAnimationFrame(update);
  }
  function wake() {
    if(frame || disposed || document.hidden || !onScreen) return;
    last=performance.now()-16;
    frame=requestAnimationFrame(update);
  }
  let idleTimer:number|undefined;
  let onScreen=false;
  function syncIdle(){
    window.clearInterval(idleTimer);
    if(!onScreen || document.hidden) {
      cancelAnimationFrame(frame);
      frame=0;
      return;
    }
    wake();
    if(!reduced.matches) idleTimer=window.setInterval(()=>{if(rabbit && !frame) wake()},80);
  }
  const visibility=new IntersectionObserver(([entry])=>{
    onScreen=entry.isIntersecting;
    syncIdle();
  });
  visibility.observe(root);
  document.addEventListener("visibilitychange",syncIdle);
  reduced.addEventListener("change",syncIdle);
  return {
    redraw:wake,
    contact(x:number,y:number,pressure:number) {
      px=Math.max(15,Math.min(185,(x-.1)*250));
      py=Math.max(15,Math.min(185,(y-.23)*282));
      goal=Math.max(-1,Math.min(1,(x-.5)*2.6));
      target=.5+pressure*.58;
      if (!force) velocity=7;
      wake();
    },
    release() {
      if(target) velocity-=3;
      target=goal=0;
      wake();
    },
    play(next:string) {
      start=performance.now();
      action=next;
      if (next && !target) velocity+=next==="sleep"?2:6;
      wake();
    },
    destroy() {
      disposed=true;
      visibility.disconnect();
      document.removeEventListener("visibilitychange",syncIdle);
      reduced.removeEventListener("change",syncIdle);
      window.clearInterval(idleTimer);
      rabbit?.destroy();
      cancelAnimationFrame(frame);
    },
  };
}
