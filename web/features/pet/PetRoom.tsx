import { Mochi } from "./Mochi";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Pet } from "../../../src/core/types";
import "./room.css";
import "./studio.css";

const actions = [
  ["feed","喂食","甜甜的，真好吃！"],
  ["pat","摸摸","再摸摸耳朵嘛～"],
  ["play","玩耍","接住啦！"],
  ["sleep","哄睡","晚安，梦里见～"],
];

type Props = {
  pet: Pet;
  day: string;
  members: {id?: string; name: string}[];
  disabled: boolean;
  effect: string;
  interact: (action: string) => void;
  status: ReactNode;
  room: ReactNode;
  history: ReactNode;
};

export function PetRoom({pet, day, members, disabled, effect, interact, status, room, history}: Props) {
  const [panel,setPanel] = useState("");
  const [doll,setDoll]=useState(true);
  const [yaw,setYaw]=useState(-.16);
  const roomRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (window.matchMedia("(max-width: 700px)").matches) {
      roomRef.current?.scrollIntoView({block: "start"});
    }
  }, []);
  const visitors = new Set(pet.history.filter(h => h.day === day).map(h => h.userId));
  const present = members.map(m => !!m.id && visitors.has(m.id));
  const together = present.every(Boolean);
  const progress = Math.floor((pet.exp % 80) * 100 / 80);
  const greeting = together ? "你们都来啦！" : present.some(Boolean) ? "今天也要贴贴～" : "摸摸我的头吧";
  const panels = new Map([["状态",status],["小屋",room],["回忆",history]]);
  return <div className={doll?"mochi studio":"mochi"} ref={roomRef}>
    <div className="mochi-scene">
      <h2>{pet.name} <small>Lv.{Math.floor(pet.exp / 80)+1}</small></h2>
      <span>累计陪伴 {pet.totalActions ?? pet.history.length} 次</span>
      {pet.decorations.includes("blanket") && <i className="mochi-mat" />}
      {pet.decorations.includes("plant") && <span className="mochi-plant" aria-hidden />}
      {pet.decorations.includes("flower") && <span className="mochi-flower" aria-hidden />}
      <Mochi key={String(doll)} doll={doll} yaw={yaw} rotate={setYaw} name={pet.name} lit={present.filter(Boolean).length} effect={effect}
        message={actions.find(a=>a[0]===effect)?.[2] ?? greeting} />
      <div className="mochi-pair">
        {members.map((m,i)=><span key={i} data-present={present[i]}
          aria-label={m.name+(present[i]?"今天已陪伴":"今天还没来")}>{m.name}{present[i]?" ✓":""}</span>)}
        <strong aria-label={together?"今日共同陪伴已点亮":"等待共同陪伴"}>{together?"♥":"♡"}</strong>
      </div>
    </div>
    <div className="look-controls">
      {doll && ["正面","右侧","背面","左侧"].map((label,i)=>
        <button key={label} aria-pressed={Math.cos(yaw-i*Math.PI/2)>.96} onClick={()=>setYaw(i*Math.PI/2)}>{label}</button>)}
      <button onClick={()=>setDoll(!doll)}>{doll?"换回小兔":"换上奶黄帽"}</button>
    </div>
    <div className="mochi-meter">成长进度 <progress value={progress} max="100" /> {progress}%</div>
    <div className="mochi-actions">
      {actions.map(([id,label])=><button key={id} disabled={disabled} onClick={()=>interact(id)}>
        <span aria-hidden className={"mochi-icon "+id} />{label}
      </button>)}
    </div>
    <div className="mochi-tabs">
      {[...panels.keys()].map(name=><button key={name} aria-expanded={name===panel}
        onClick={()=>setPanel(panel===name?"":name)}>{name}</button>)}
    </div>
    {panels.get(panel)}
  </div>
}
