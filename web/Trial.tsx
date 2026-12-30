import { useEffect, useRef, useState } from "react";
import { fingerprint } from "../src/core/crypto";
import { spaceDay } from "../src/core/date";
import { AppError } from "../src/core/types";
import { App } from "./App";
import { createHostedService } from "./platform";

type Seat = { token: string; password: string; account: string; owner: boolean; expiresAt: number };
type Player = Seat & { service: ReturnType<typeof createHostedService> };
type Session = { seats: Seat[]; invite?: string; index?: number };
const storageKey = "us.trial";

async function request(action: string, data: object, token?: string): Promise<Session> {
  const res = await fetch("/api/trial/" + action, {
    method: "POST", credentials: "omit", keepalive: action === "end",
    headers: { "Content-Type": "application/json", ...(token ? { "X-Us-Trial": token } : {}) },
    body: JSON.stringify(data),
  });
  const result = await res.json();
  if (!res.ok) throw new Error(result.error?.message || "体验连接失败");
  return result;
}

async function pair(player: Player) {
  const { service, owner, password } = player;
  const deadline = Date.now() + 600000;
  do {
    const other = (await service.devices()).find(d => d.id !== service.secrets!.deviceId);
    if (other && owner) {
      await service.call("authorizeSensitiveAction", { password, forAction: "putTransfer" });
      await service.transfer(other, fingerprint(other));
      await service.refresh();
      return;
    }
    if (other) {
      try { await service.receive(fingerprint(other)); return; }
      catch (error) { if (!(error instanceof AppError && error.code === "KEY_NOT_FOUND")) throw error; }
    }
    await new Promise(resolve => setTimeout(resolve, 1200));
  } while (Date.now() < deadline);
  throw new Error("配对超时，请结束体验后重新邀请");
}

export function Trial({ mode }: { mode: string }) {
  const session = useRef<Session | null>(null);
  const started = useRef(false);
  const [players, setPlayers] = useState<Player[]>([]);
  const [index, select] = useState(0);
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  function clear() {
    if (!session.current) return;
    sessionStorage.removeItem(storageKey);
    for (const key of Object.keys(sessionStorage))
      if (key.startsWith("us.trial.us.play.")) sessionStorage.removeItem(key);
    for (const seat of session.current?.seats ?? []) {
      if (!/^try_[a-f0-9]{20}$/.test(seat.account)) continue;
      for (const key of Object.keys(sessionStorage))
        if (key.startsWith("us.web." + seat.account + ".")) sessionStorage.removeItem(key);
    }
  }
  async function exit() {
    const token = session.current?.seats[0].token;
    if (token) {
      try { await request("end", {}, token); }
      catch { /* Unreachable or already expired. Local cleanup still runs. */ }
    }
    clear();
    location.replace("/");
  }
  function expired() {
    clear();
    setError("体验已结束，请返回首页重新开始。");
  }
  async function init() {
    let saved: string | null;
    try {
      saved = sessionStorage.getItem(storageKey);
      sessionStorage.setItem("us.trial.storageCheck", "1");
      sessionStorage.removeItem("us.trial.storageCheck");
    } catch { throw new Error("浏览器本机存储不可用，请允许会话存储后再体验。"); }
    const [invite, code] = mode.split(".");
    if (mode !== "resume" && saved) {
      history.replaceState(null, "", "/");
      location.reload();
      return;
    }
    if (mode !== "resume") history.replaceState(null, "", "/");
    const state: Session = mode === "resume" ? JSON.parse(saved!) :
      mode === "solo" || mode === "duo" ? await request("start", { mode }) : await request("join", { invite });
    session.current = state;
    if (state.seats[0].expiresAt <= Date.now()) return expired();
    const seats = state.seats.map(seat => ({
      ...seat, service: createHostedService(seat.account, expired, seat.token),
    }));
    const [a,b] = seats;
    if (mode === "resume") {
      await Promise.all(seats.map(p => p.service.unlock(p.password)));
      select(state.index ?? 0);
    } else if (a.owner) {
      await a.service.create(a.password, "双人体验空间", spaceDay());
      await a.service.saveDisplayName("小禾");
      await a.service.save({ kind: "memory", title: "周末一起散步", body: "这是一篇示例日记，试试写下你的第一篇吧。", date: spaceDay() });
      const { token } = await a.service.call<{ token: string }>("createInvitation");
      if (b) {
        await b.service.join(b.password, token);
        await pair(a);
        await pair(b);
        await b.service.saveDisplayName("小满");
        await b.service.sendThought(spaceDay());
        await a.service.refresh();
      } else {
        setLink(location.origin + "/#trial=" + state.invite + "." + encodeURIComponent(token));
        await pair(a);
      }
    } else {
      await a.service.join(a.password, decodeURIComponent(code));
      await pair(a);
      await a.service.saveDisplayName("小满");
    }
    sessionStorage.setItem(storageKey, JSON.stringify({ seats: state.seats, index: state.index }));
    setPlayers(seats);
  }
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void init().catch(e => setError(e.message || "无法建立体验空间"));
  }, []);
  const current = players[index];
  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(expired, Math.max(0, current.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [current]);
  async function swap() {
    setBusy(true);
    try {
      const next = 1 - index;
      const p = players[next];
      if (!p.service.secrets) await p.service.unlock(p.password);
      else await p.service.refresh();
      sessionStorage.setItem(storageKey, JSON.stringify({ seats: session.current!.seats, index: next }));
      select(next);
    } catch (e) { setError(e instanceof Error ? e.message : "切换失败"); }
    finally { setBusy(false); }
  }
  if (!current || error) return <main className="hosted-login">
    <section className="hosted-login__card trial-wait">
      <h2>{error || (link ? "邀请一位搭档" : "正在建立双人体验空间…")}</h2>
      {link && !error && <>
        <p>请保持此页打开，将一次性链接发给可信的搭档，在另一台设备打开。10 分钟内有效。</p>
        <input readOnly aria-label="体验邀请链接" value={link} onFocus={e => e.target.select()} />
        <button className="hosted-login__submit" onClick={async () => {
          try { await navigator.clipboard.writeText(link); setCopied(true); }
          catch { document.querySelector<HTMLInputElement>("input")?.select(); }
        }}>{copied ? "已复制" : "复制邀请链接"}</button>
      </>}
      <button className="guest-return" onClick={() => { if (!link || error || confirm("结束体验并清空临时数据？")) void exit(); }}>结束体验并返回首页</button>
    </section>
  </main>;
  return <>
    <aside className="trial-actions trial-toolbar">
      <span>体验 · {current.owner ? "发起人" : "搭档"}</span>
      {players.length === 2 && <button disabled={busy} onClick={swap}>切换到{index ? "发起人" : "搭档"}</button>}
      <button onClick={() => alert("当前体验账号的解锁与确认口令为 " + current.password + "\n临时空间最长保留 24 小时，可能提前清空。请勿输入正式口令或上传隐私内容。")}>体验口令</button>
      <button onClick={() => { if (confirm("结束双方体验并清空体验空间？")) void exit(); }}>结束体验</button>
    </aside>
    <App key={current.account} hosted={{ trial: true, solo: players.length === 2, account: current.account, service: current.service, owner: current.owner, signOut: exit }} />
  </>;
}
