import { Signature } from "./Coast";
import { useState } from "react";
import { BookOpen, ListChecks, Dices } from "lucide-react";

const plans = ["沿河散步，拍一张晚霞", "挑一部周末电影", "一起做番茄意面"];
const entries = [
  ["周六 · 傍晚", "沿着河堤走了两站路，正好赶上路灯一盏盏亮起来。"],
  ["周日 · 午后", "第一次一起做意面。酱汁有点酸，最后加了一小勺糖。"],
];
const sections = [
  { label: "日记", icon: BookOpen },
  { label: "清单", icon: ListChecks },
  { label: "一起做", icon: Dices },
];

export function GuestHome({ onLogin, startTrial }: { onLogin: () => void; startTrial: (mode: string) => void }) {
  const [section, setSection] = useState(0);
  const [entry, setEntry] = useState(0);
  const [done, setDone] = useState([true, false, false]);
  const [choice, setChoice] = useState<number | null>(null);
  function draw() {
    const offset = 1 + Math.floor(Math.random() * (plans.length - 1));
    setChoice(choice === null ? Math.floor(Math.random() * plans.length) : (choice + offset) % plans.length);
  }
  return <main className="hosted-login guest-home">
    <header>
      <Signature/>
      <button onClick={onLogin}>成员登录</button>
    </header>
    <div className="hosted-login__content">
      <h1>一起试试看</h1>
      <section className="hosted-login__card" aria-label="访客体验">
        <p>无需注册。一个人可以切换角色，也可以邀请搭档一起写日记、画画和玩游戏。</p>
        <div className="trial-actions">
          <button onClick={() => startTrial("solo")}>单人体验</button>
          <button onClick={() => startTrial("duo")}>邀请真人体验</button>
        </div>
        <p>体验空间独立，最长保留 24 小时。闲置一小时、服务重启或任一方结束体验可能提前清空。请勿上传隐私内容。</p>
        <nav aria-label="体验栏目">{sections.map(({ label, icon: Icon }, index) =>
          <button key={label} aria-pressed={section === index} onClick={() => setSection(index)}>
            <Icon size={17} aria-hidden="true" />{label}
          </button>)}</nav>
        <div className="guest-sample">
          {section === 0 && <>
            <article aria-live="polite"><strong>{entries[entry][0]}</strong><p>{entries[entry][1]}</p></article>
            <button onClick={() => setEntry((entry + 1) % entries.length)}>翻到下一篇 →</button>
          </>}
          {section === 1 && plans.map((plan, index) =>
            <label key={plan}><input type="checkbox" checked={done[index]} onChange={() =>
              setDone(done.map((checked, i) => i === index ? !checked : checked))} />
              <span>{plan}</span></label>)}
          {section === 2 && <>
            <strong aria-live="polite">{choice === null ? "周末一起做什么？" : plans[choice]}</strong>
            <button onClick={draw}>{choice === null ? "抽一个灵感" : "换一个"}</button>
          </>}
        </div>
        <small>示例内容仅供体验，刷新后重置。</small>

      </section>
    </div>
  </main>;
}
