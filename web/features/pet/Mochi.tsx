import { useEffect, useRef, useState, type PointerEvent } from "react";
import "./mochi.css";
import { plushMotion } from "./plush";
import { dollPreview } from "./dollPreview";

const replies = {
  ear: "耳朵有点痒！", cheek: "偷偷眨个眼～", paw: "和你击掌！",
  foot: "一起跳跳！", belly: "哈哈，好痒！", head: "再摸摸嘛～",
  stroke: "好舒服呀～", hug: "抱紧你啦！",
};
type Touch = keyof typeof replies;
type Press = {id:number; x:number; y:number; part:Touch; side:string; held:boolean};
type Props = {name:string; lit:number; effect:string; message:string; doll:boolean; yaw:number; rotate:(a:number)=>void};

export function Mochi({name, lit, effect, message,doll,yaw,rotate}: Props) {
  const initialAngle=useRef(0);
  useEffect(()=>motion.current?.redraw(),[yaw]);
  const press = useRef<Press | null>(null);
  const hold = useRef<number | undefined>(undefined);
  const reset = useRef<number | undefined>(undefined);
  const [reaction,setReaction] = useState<{part:Touch; side:string; seq:number}>();
  const seq = useRef(0);
  const root = useRef<HTMLButtonElement>(null);
  const motion = useRef<ReturnType<typeof plushMotion> | null>(null);
  useEffect(()=>{
    const controller = plushMotion(root.current!);
    motion.current = controller;
    return ()=>{controller.destroy(); motion.current=null};
  },[]);

  function cancel() {
    if (press.current?.held) {
      window.clearTimeout(reset.current);
      reset.current=window.setTimeout(()=>setReaction(undefined),700);
    }
    motion.current?.release();
    window.clearTimeout(hold.current);
    press.current = null;
  }
  useEffect(() => {
    setReaction(undefined);
    return () => {
      press.current=null;
      cancel();
      window.clearTimeout(reset.current);
    };
  }, [effect]);

  function respond(part:Touch, side="left") {
    window.clearTimeout(reset.current);
    setReaction({part, side, seq: ++seq.current});
    if (!press.current?.held) reset.current = window.setTimeout(()=>setReaction(undefined), 1400);
  }

  function begin(e: PointerEvent<HTMLButtonElement>) {
    if (!e.isPrimary || e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX-rect.left)/rect.width;
    const y = (e.clientY-rect.top)/rect.height;
    const fallback = y < .28 ? "ear" : y > .86 ? "foot" :
      y > .56 ? (Math.abs(x-.5) > .14 ? "paw" : "belly") :
      y > .39 ? "cheek" : "head";
    // Hit the moving limbs first. The larger fallback zones accommodate fingertips.
    let part: Touch = fallback;
    let side = x < .5 ? "left" : "right";
    for (const node of e.currentTarget.querySelectorAll<HTMLElement>("[data-part]")) {
      const box = node.getBoundingClientRect();
      if (e.clientX < box.left || e.clientX > box.right ||
          e.clientY < box.top || e.clientY > box.bottom) continue;
      part = node.dataset.part as Touch;
      side = node.parentElement!.classList.contains("left") ? "left" : "right";
      break;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    initialAngle.current=yaw;
    motion.current?.contact(x,y,e.pressure);
    press.current = {id:e.pointerId, x:e.clientX, y:e.clientY, part, side, held:false};
    hold.current = window.setTimeout(()=>{
      if (!press.current) return;
      press.current.held = true;
      respond("hug");
    }, 500);
  }

  function move(e: PointerEvent<HTMLButtonElement>) {
    const start = press.current;
    if (!start || start.id !== e.pointerId) return;
    const dx = e.clientX-start.x;
    if (Math.abs(e.clientY-start.y)>20) return cancel();
    const rect=e.currentTarget.getBoundingClientRect();
    if(doll && Math.abs(dx)>10){
      window.clearTimeout(hold.current);
      start.held=true;
      rotate(initialAngle.current+dx*2*Math.PI/rect.width);
      return;
    }
    motion.current?.contact((e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height,e.pressure);
    if (!start.held && Math.abs(dx)>22) {
      window.clearTimeout(hold.current);
      start.held=true;
      respond("stroke", dx>0 ? "right" : "left");
    }
  }

  const action = reaction?.part ?? effect;
  useEffect(()=>motion.current?.play(action),[action,reaction?.seq]);
  return <>
    <button ref={root} type="button" className="mochi-pet" aria-label={name+"，轻触摸摸，长按抱抱"}
      data-look={doll?"doll":"rabbit"} data-yaw={yaw}
      data-action={action} data-side={reaction?.side} onPointerDown={begin} onPointerMove={move}
      onPointerCancel={cancel} onLostPointerCapture={cancel}
      onPointerUp={e=>{
        const start = press.current;
        if (start?.id !== e.pointerId) return;
        cancel();
        if (!start.held) respond(start.part,start.side);
      }}
      onClick={e=>{if (e.detail===0) respond("head")}}
      onContextMenu={e=>e.preventDefault()}>
      {doll ? <img className="mochi-poster" src={dollPreview} alt="" draggable={false} /> :
      <span className="bun" aria-hidden key={reaction?.seq ?? effect}>
        {["left","right"].map(side=><span key={side} className={"bun-side "+side}>
          <i className="bun-ear" data-part="ear"/><i className="bun-foot" data-part="foot"/>
          <i className="bun-blush" data-part="cheek"/><i className="bun-eye" data-part="cheek"/>
          <i className="bun-paw" data-part="paw"/>
        </span>)}
        <i className="bun-body"><canvas width={500} height={500}/></i><i className="bun-mouth"/>
        {action==="feed" && <span className="bun-treat mochi-icon feed" />}
        {action==="sleep" && <span className="bun-dream">z Z</span>}
      </span>}
      <canvas className="mochi-gl" aria-hidden />
      <b aria-hidden data-lit={lit}>♥</b>
    </button>
    <span className="mochi-talk" role="status">{reaction ? replies[reaction.part] : message}</span>
  </>;
}
