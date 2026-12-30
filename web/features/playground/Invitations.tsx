import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Send, X } from "lucide-react";
import type { UsService } from "../../../src/core/service";
import { activities, type ActivityId } from "../../../src/features/play-core/catalog";
import type { ActivityMode, PlayInvitation } from "../../../src/features/play-core/protocol";
import { petFor } from "../../Coast";
import type { PlayClient } from "./client";

type Request = { id: ActivityId; mode: ActivityMode; title?: string; choice?: string; roomId?: string };
type Invite = { offer: PlayInvitation; game: ActivityId; mine: boolean };
type Props = { service: UsService; enabled: boolean; room?: string; blocked: boolean; editing: boolean; dirty: () => boolean; children: ReactNode;
  enter: (room: string) => void; notify: (message: string) => void };
type Box = { send: (input: Request) => void; busy: boolean; offer?: Invite; banner: ReactNode };
const Invitations = createContext<Box | null>(null);

export function InviteButton({ request, label = "邀请对方", className = "primary" }: {
  request: Request; label?: string; className?: string;
}) {
  const box = useContext(Invitations);
  if (!box) return null;
  const waiting = box.offer?.offer.state === "pending";
  return <button className={className + " direct-invite"} type="button" disabled={box.busy}
    onClick={() => box.send(request)}><Send size={19} aria-hidden="true"/>
    {waiting ? (box.offer?.mine ? "查看已发邀请" : "查看搭档邀请") : label}</button>;
}

// Render inside the modal's focus trap when editing a diary.
export function EditorInvite() { return useContext(Invitations)?.banner ?? null; }

export function InviteProvider({ service, enabled, room, blocked, editing, dirty, enter, notify, children }: Props) {
  const [offer, setOffer] = useState<Invite>();
  const [busy, setBusy] = useState(false);
  const [folded, fold] = useState("");
  const [visible, setVisible] = useState(typeof document !== "undefined" && !document.hidden);
  const client = useMemo(() => enabled && typeof window !== "undefined" ? import("./client").then(({ PlayClient }) => new PlayClient(service)) : null, [service, enabled]);
  const serial = useRef(0);
  const current = useRef("");
  const inFlight = useRef(false);
  const readAgain = useRef<() => void>(() => {});
  const key = "us.invitation." + service.space?.id;
  function mark(id: string) {
    current.current = id;
    try { if (id) sessionStorage.setItem(key, id); else sessionStorage.removeItem(key); } catch { /* in-memory only */ }
  }
  function apply(c: PlayClient, value: PlayInvitation | null) {
    if (!value) { setOffer(undefined); mark(""); return; }
    const mine = value.sender === service.userId;
    if (value.state === "declined" || value.state === "cancelled") {
      if (current.current === value.id && mine && value.state === "declined") notify("搭档想晚点再玩");
      setOffer(undefined); mark(""); return;
    }
    if (value.state === "accepted" && current.current !== value.id) { setOffer(undefined); return; }
    setOffer({ offer: value, game: c.seed(value.room).activityId, mine });
  }
  const onData = useRef(apply);
  onData.current = apply;
  useEffect(() => {
    if (!client) { setOffer(undefined); return; }
    let done = false, connected = false, reading = false, repeat = false;
    let socket: ReturnType<PlayClient["socket"]> | undefined;
    let timer: number | undefined;
    try { current.current = sessionStorage.getItem(key) ?? ""; } catch { current.current = ""; }
    const refresh = async () => {
      if (done || document.hidden) return;
      if (reading || inFlight.current) { repeat = true; return; }
      reading = true;
      const seq = ++serial.current;
      try {
        const c = await client;
        const value = await c.inbox();
        if (!done && seq === serial.current) onData.current(c, value);
      } catch { /* the foreground fallback will retry */ }
      finally {
        reading = false;
        window.clearTimeout(timer);
        if (!done) timer = window.setTimeout(refresh, repeat ? 50 : connected ? 15000 : 1400);
        repeat = false;
      }
    };
    readAgain.current = refresh;
    const foreground = () => { setVisible(!document.hidden); void refresh(); };
    void client.then(async c => {
      const { stages } = await c.config();
      if (!stages.length || done) return;
      void refresh();
      if (!stages.includes("shared_canvas") || typeof WebSocket !== "function") return;
      socket = c.socket("inbox", {
        changed: refresh, ready: value => { connected = value; if (!value) void refresh(); },
        presence: () => {}, preview: () => {}, error: () => {},
      });
    }).catch(() => { /* unconfigured spaces retain ordinary activities */ });
    document.addEventListener("visibilitychange", foreground);
    window.addEventListener("online", foreground);
    return () => {
      done = true; serial.current++; socket?.close(); window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", foreground);
      window.removeEventListener("online", foreground);
    };
  }, [client, key]);

  useEffect(() => {
    if (!visible || !offer || offer.offer.state !== "accepted" || current.current !== offer.offer.id) return;
    // The sender may have started writing in the meantime. Never discard an editor or another live game.
    if (room !== offer.offer.room.id && (blocked && (!editing || dirty() || offer.mine) || (room && offer.mine))) return;
    mark(""); setOffer(undefined);
    if (room !== offer.offer.room.id) enter(offer.offer.room.id);
  }, [offer, blocked, room, visible, enter]);

  async function perform(fn: (c: PlayClient) => Promise<PlayInvitation>) {
    if (!client || inFlight.current) return;
    inFlight.current = true; setBusy(true);
    const seq = ++serial.current;
    try {
      const c = await client;
      const result = await fn(c);
      if (seq !== serial.current) return;
      if (result.state === "pending" && result.sender === service.userId) mark(result.id);
      apply(c, result); fold("");
    } catch (failure) {
      if (seq === serial.current) notify(failure instanceof Error ? failure.message : "暂时没能发出邀请，请重试");
    } finally {
      inFlight.current = false; setBusy(false); readAgain.current();
    }
  }
  const send = (request: Request) => {
    if (offer?.offer.state === "pending") { fold(""); return; }
    void perform(c => c.invite(request.id, request.mode, request.title, request.choice, request.roomId));
  };
  function respond(state: "accepted" | "declined" | "cancelled") {
    if (!offer) return;
    if (state === "accepted") {
      if (editing && dirty()) { notify("等草稿保存好再出发，照片上传完也能继续"); return; }
      mark(offer.offer.id);
    }
    void perform(c => c.respond(offer.offer, state));
  }
  const item = offer?.offer;
  const game = offer && activities[offer.game];
  const mine = offer?.mine;
  const accepted = item?.state === "accepted";
  const banner = item && game && (folded === item.id
    ? <button className="invite-peek" onClick={() => fold("")}><Send size={17} />{mine ? "已发邀请" : "游戏邀请"}</button>
    : <aside className="coast-invitation" aria-label="游戏邀请" aria-live="polite">
      <img alt="" src={petFor(service, item.sender)}/>
      <div><strong>{accepted ? "搭档已接受" : mine ? "邀请已发出" : offer?.game === "g04" ? "一起做晚饭？" : "一起玩一局？"}</strong>
        <span>{game.title.replace("大作战","")} · {item.existing ? "继续这一局" : offer?.game === "g04" ? "清炒蘑菇" : "约 " + game.minutes + " 分钟"}</span></div>
      {accepted ? <button className="primary" disabled={busy} onClick={() => {
        if (editing && dirty()) { notify("请等待草稿保存完成"); return; }
        mark(""); setOffer(undefined); enter(item.room.id);
      }}>进入</button> : mine ?
        <button disabled={busy} onClick={() => respond("cancelled")}>取消邀请</button> : <>
          <button disabled={busy} onClick={() => respond("declined")}>婉拒</button>
          <button className="primary" disabled={busy} onClick={() => respond("accepted")}>接受</button>
        </>}
      <button aria-label="稍后处理" onClick={() => fold(item.id)}><X size={17}/></button>
    </aside>);
  return <Invitations.Provider value={enabled ? { send, busy, offer, banner } : null}>
    {children}{!blocked && banner}
  </Invitations.Provider>;
}
