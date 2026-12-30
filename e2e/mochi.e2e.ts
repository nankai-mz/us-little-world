import { expect, test } from "@playwright/test";
import { createServer } from "vite";

test.use({ hasTouch: true, viewport: {width: 375, height: 812},
  ...(process.env.MOCHI_PHONE ? {isMobile:true,deviceScaleFactor:3} : {}) });

test("糯米的局部触摸不扣次数，四种养成动作单独计数", async ({page}, info) => {
  // Allow for slow WebGL screenshots on CI without relaxing individual assertions.
  test.setTimeout(120_000);
  const server = await createServer({server:{host:"127.0.0.1",port:0,strictPort:false}});
  try {
    await server.listen();
    if(process.env.MOCHI_BENCH) await page.addInitScript(()=>{
      const gl=WebGL2RenderingContext.prototype;
      gl.clear=new Proxy(gl.clear,{apply(fn,self,args){
        if(self.canvas.className==="mochi-gl" && !self.getParameter(self.FRAMEBUFFER_BINDING)){
          performance.mark("mochi-frame");
        }
        return Reflect.apply(fn,self,args);
      }});
    });
    if(process.env.MOCHI_2D) await page.addInitScript(()=>{
      const original=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = new Proxy(original,{
        apply(target,self,args){return args[0]==="webgl2" ? null : Reflect.apply(target,self,args)}
      });
    });
    await page.goto(server.resolvedUrls!.local[0],{waitUntil:"domcontentloaded",timeout:30000});
    await page.getByText("逛逛示例小世界").click();
    const preview=page.locator(".mochi-preview");
    await expect(preview).toHaveAttribute("src",/mochi-doll.*\.webp/);
    const src=await preview.getAttribute("src");
    let release!:()=>void;
    const gate=new Promise<void>(resolve=>{release=resolve});
    await page.route("**/doll3d.ts*",async route=>{await gate;await route.continue()});
    await page.locator(".pet-illustration").click();
    const room = page.locator(".mochi");
    const pet = room.locator(".mochi-pet");
    const poster=pet.locator(".mochi-poster");
    try {
      await expect(poster).toHaveAttribute("src",src!);
      await expect(poster).toBeVisible();
      await expect.poll(()=>poster.evaluate(el=>(el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      await expect(pet.locator(".bun")).toHaveCount(0);
      await room.screenshot({path:info.outputPath("preview.png")});
    } finally { release() }
    if(process.env.MOCHI_2D) {
      await page.waitForLoadState("networkidle");
      await expect(poster).toBeVisible();
    }
    if(process.env.MOCHI_3D){
      await expect(pet).toHaveAttribute("data-three","ready",{timeout:15000});
      await expect(poster).toBeHidden();
      await expect(pet.locator(".mochi-gl")).toBeVisible();
      await expect(pet.locator(".bun")).toHaveCount(0);
      if(process.env.MOCHI_PHONE) expect(await pet.locator(".mochi-gl").evaluate(el=>(el as HTMLCanvasElement).width)).toBeLessThanOrEqual(640);
      await room.screenshot({path:info.outputPath("doll.png")});
      await page.emulateMedia({reducedMotion:"reduce"});
      await page.setViewportSize({width:320,height:740});
      await expect(pet.locator(".mochi-gl")).toBeVisible();
      await expect(pet.locator(".bun")).toHaveCount(0);
      await page.setViewportSize({width:375,height:812});
      await page.emulateMedia({reducedMotion:"no-preference"});
      for(const view of ["正面","右侧","背面","左侧"]){
        const control=room.getByRole("button",{name:view,exact:true});
        await control.click();
        await expect(control).toHaveAttribute("aria-pressed","true");
      }
      const rect=(await pet.boundingBox())!;
      const start=await pet.getAttribute("data-yaw");
      await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);
      await page.mouse.down();
      await page.mouse.move(rect.x+rect.width*.75,rect.y+rect.height/2,{steps:5});
      await page.mouse.up();
      await expect(pet).not.toHaveAttribute("data-yaw",start!);
    }
    await room.getByRole("button",{name:"换回小兔"}).click();
    if(process.env.MOCHI_3D) await expect(pet).toHaveAttribute("data-three","ready",{timeout:15000});
    await room.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
    await room.screenshot({path:info.outputPath("idle.png")});
    if(process.env.MOCHI_BENCH) {
      const metrics=await pet.evaluate(async el=>{
        const canvas=el.querySelector<HTMLCanvasElement>(".mochi-gl")!;
        const samples:number[]=[];
        performance.clearMarks("mochi-frame");
        for(let i=0;i<3;i++){
          (el as HTMLElement).click();
          let prev=performance.now();
          const end=prev+1200;
          while(prev<end){
            await new Promise(requestAnimationFrame);
            const now=performance.now();
            samples.push(now-prev);
            prev=now;
          }
        }
        samples.sort((a,b)=>a-b);
        const renders=performance.getEntriesByName("mochi-frame");
        const span=renders.at(-1)!.startTime-renders[0].startTime;
        const fps=(renders.length-1)*1000/span;
        return {pixels:canvas.width,tier:el.getAttribute("data-quality"),fps,renders:renders.length,frames:samples.length,median:samples[Math.floor(samples.length*.5)],p95:samples[Math.floor(samples.length*.95)]};
      });
      console.log(metrics);
      await expect(pet).toHaveAttribute("data-action","");
    }
    const box = (await pet.boundingBox())!;
    for (const [action,x,y] of [
      ["ear",.32,.15],["cheek",.65,.45],["paw",.28,.68],
      ["belly",.5,.7],["foot",.65,.92],
    ] as const) {
      await page.touchscreen.tap(box.x+box.width*x,box.y+box.height*y);
      await expect(pet).toHaveAttribute("data-action",action);
    }
    const x = box.x + box.width/2, y = box.y + box.height/2;
    await page.mouse.move(x,y);
    await page.mouse.down();
    await expect(pet).toHaveAttribute("data-action","hug");
    const level = (name:string) => pet.evaluate((el,key)=>Number(el.style.getPropertyValue(key)),name);
    await expect.poll(()=>level("--press")).toBeGreaterThan(.4);
    await room.screenshot({path:info.outputPath("press.png")});
    await page.mouse.up();
    await page.mouse.down();
    await page.mouse.move(x+50,y);
    await expect.poll(()=>level("--lean")).toBeGreaterThan(.22);
    await room.screenshot({path:info.outputPath("stroke.png")});
    await expect(pet).toHaveAttribute("data-action","stroke");
    await page.mouse.up();
    await expect(pet).toHaveAttribute("data-action","");
    await expect.poll(()=>level("--press")).toBeCloseTo(0,2);
    await page.mouse.down();
    await page.mouse.move(x+50,y+42);
    await page.mouse.up();
    await expect(pet).toHaveAttribute("data-action","");
    await expect(room).toContainText("累计陪伴 0 次");
    for (const action of ["feed","pat","play","sleep"]) {
      // Record the actual peak in the page. A slow CI renderer can miss it between driver calls.
      const jump = action === "play" ? await pet.evaluateHandle(el => {
        let peak = 0;
        const observer = new MutationObserver(() => {
          if (el.dataset.action === "play")
            peak = Math.max(peak, Number(el.style.getPropertyValue("--lift")));
        });
        observer.observe(el, { attributes: true, attributeFilter: ["style"] });
        return { read: () => peak, stop: () => observer.disconnect() };
      }) : null;
      await room.locator(".mochi-icon."+action).last().click();
      await expect(pet).toHaveAttribute("data-action",action);
      if (jump) {
        await expect.poll(() => jump.evaluate(sample => sample.read())).toBeGreaterThan(.6);
        await jump.evaluate(sample => sample.stop());
        await jump.dispose();
      }
      await room.screenshot({path:info.outputPath(action+".png")});
    }
    await expect(room).toContainText("累计陪伴 4 次");
    if(process.env.MOCHI_2D) await expect(pet.locator(".bun-body")).toBeVisible();
    await expect(room.locator("progress")).toHaveAttribute("value","40");
    for (const width of [320,390,1280]) {
      await page.setViewportSize({width,height:840});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  } finally {
    await server.close();
  }
});
