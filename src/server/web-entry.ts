import { createHash, randomBytes, scrypt, scryptSync, timingSafeEqual } from "node:crypto";
import { readFile, mkdir, statfs } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { isIP } from "node:net";
import { dirname, extname, resolve } from "node:path";
import { promisify } from "node:util";
import { createApi } from "./api";
import { runMaintenance } from "./lifecycle";
import { openWebRepository } from "./web-repository";
import { parseWebRoute } from "../../web/routes";
import { AppError } from "../core/types";
import { createPlayApi } from "./activities/api";
import { collections as playCollections } from "./activities/store";
import { attachPlayGateway } from "./realtime/gateway";
import { playActions, playIdPattern } from "../features/play-core/protocol";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const derive = promisify(scrypt);
const sessionAge = 7 * 86400;
const accountName = /^[a-z0-9_-]{3,32}$/;
const salt = randomBytes(32);
let accounts: [string, unknown][];
try {
  accounts = Object.entries(JSON.parse(process.env.US_WEB_ACCOUNTS || "{}"));
} catch {
  throw new Error("US_WEB_ACCOUNTS must be a JSON object.");
}
if (accounts.length !== 2 || accounts.some(([name, password]) =>
  !accountName.test(name) || typeof password !== "string" || password.length < 16 || Buffer.byteLength(password) > 256
) || accounts[0][1] === accounts[1][1]) {
  throw new Error("US_WEB_ACCOUNTS must contain two distinct deployment-specific passwords, at least 16 characters each.");
}
const owner = accounts[0][0];
const credentials = new Map(accounts.map(([name, password]) => [name, scryptSync(String(password), salt, 32)]));
accounts.length = 0;
delete process.env.US_WEB_ACCOUNTS;
const unknownAccountHash = randomBytes(32);
const port = Number(process.env.US_WEB_PORT ?? 5180);
if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error("Invalid US_WEB_PORT.");
const origin = new URL(process.env.US_WEB_ORIGIN || `http://127.0.0.1:${port}`);
if (origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash)
  throw new Error("US_WEB_ORIGIN must be an origin without credentials, path, query or fragment.");
if (origin.protocol !== "https:" && !(origin.protocol === "http:" && origin.hostname === "127.0.0.1" && Number(origin.port) === port))
  throw new Error("Use HTTPS for the website origin outside localhost.");
const database = resolve(process.env.US_WEB_DB || "artifacts/private-web/us.sqlite");
const dataDirectory = dirname(database);
await mkdir(dataDirectory, { recursive: true, mode: 0o700 });
const files = openWebRepository(database);
async function checkPhotoCapacity() {
  const { bavail, blocks, bsize } = await statfs(dataDirectory, { bigint: true }).catch(() => {
    throw new AppError("PHOTO_STORAGE_LOW", "暂时无法核对服务器存储空间，请稍后重试上传照片");
  });
  const reserveCap = 1024n ** 3n;
  if (blocks <= 0n || bsize <= 0n || (bavail * 10n < blocks && bavail * bsize < reserveCap))
    throw new AppError("PHOTO_STORAGE_LOW", "服务器剩余存储空间不足。可以先保存文字，空间恢复后再添加照片");
}
function logFailure(operation: string, error: unknown, requestId?: string) {
  const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
  const location = error instanceof Error && error.stack?.split("\n").slice(1)
    .map((frame) => /^\s*at (?:async )?([A-Za-z][A-Za-z0-9_.]{1,60})\s+\(/.exec(frame)?.[1])
    .find((name) => name);
  console.error(JSON.stringify({
    operation, requestId, location: location || undefined,
    error: error instanceof TypeError ? "TypeError" : error instanceof RangeError ? "RangeError" : "Error",
    code: typeof code === "string" && /^[A-Z][A-Z0-9_]{1,50}$/.test(code) ? code : undefined,
  }));
}
const deps = { ...files, runtime: { mode: "cloud" } as const, recordReceipts: true, managedPhotos: true, webDeviceChallenges: true,
  playCollections: Object.values(playCollections),
  playMediaEnabled: ["playground", "shared_canvas"].every((stage) =>
    (process.env.US_WEB_PLAYGROUND ?? "").split(",").some((item) => item.trim() === stage)),
  now: Date.now, hash, id: () => randomBytes(16).toString("hex"), checkPhotoCapacity,
  onInternalError: (error: unknown) => logFailure("space-api", error) };
const api = createApi(deps);
const play = createPlayApi(files.playRepository, process.env.US_WEB_PLAYGROUND ?? "", Date.now, hash,
  (error) => logFailure("play-api", error));
let maintenanceRun: Promise<unknown> | undefined;
function maintain() {
  if (maintenanceRun) return;
  maintenanceRun = runMaintenance(deps).then(() => play.prune()).catch((error) => logFailure("maintenance", error)).finally(() => {
    maintenanceRun = undefined;
  });
}
const maintenance = setInterval(() => {
  maintain();
}, 3600000);
maintenance.unref();
const html = (await readFile("dist/index.html", "utf8")).replace("<head>",
  '<head><meta name="us-web-hosted" content="1"><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/assets/icon-192.png">');
type DeviceBinding = { spaceId: string; deviceId: string };
type WebSession = {
  trialPassword?: string;
  account: string;
  expiresAt: number;
  challenges: Map<string, DeviceBinding & { expiresAt: number }>;
  binding?: DeviceBinding;
  authorization?: DeviceBinding & { action: string; expiresAt: number };
};
const sessions = new Map<string, WebSession>();
const unboundActions = new Set(["health", "bootstrap", "createSpace", "joinSpace", "inspectInvitation"]);
const sensitiveActions = new Set(["putTransfer", "revokeDevice", "rotateSpaceKey", "closeSpace", "cancelClose"]);
const deviceIdentifier = /^[a-zA-Z0-9_-]{1,80}$/;
const cookieName = origin.protocol === "https:" ? "__Host-us_session" : "us_session";
const cookieAttributes = `Path=/; HttpOnly; SameSite=Strict${origin.protocol === "https:" ? "; Secure" : ""}`;
const attemptWindow = 60000;
let passwordChecks = 0;
let loginAttempts = new Map<string, number>();
let windowEnds = Date.now() + attemptWindow;
const trustProxy = process.env.US_WEB_TRUST_LOOPBACK_PROXY === "1";
const reauthAttempts = new Map<string, { count: number; expiresAt: number }>();
function loginLimit(request: IncomingMessage, account?: string) {
  const now = Date.now();
  if (now >= windowEnds) {
    loginAttempts = new Map();
    windowEnds = now + attemptWindow;
  }
  const peer = request.socket.remoteAddress || "unknown";
  const forwarded = request.headers["x-us-client-ip"];
  const ip = trustProxy && ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(peer) &&
    typeof forwarded === "string" && isIP(forwarded) ? forwarded : peer;
  const key = account ? `${ip}/${credentials.has(account) ? account : "?"}` : ip;
  const count = loginAttempts.get(key) ?? 0;
  if (count >= (account ? 10 : 40) || (!count && loginAttempts.size >= 4096))
    return Math.max(1, Math.ceil((windowEnds - now) / 1000));
  loginAttempts.set(key, count + 1);
}
const mime: Record<string, string> = {
  ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp",
  ".ico": "image/x-icon", ".woff2": "font/woff2",
};
const offlineShell = html.replace("<head>", '<head><meta name="us-web-offline" content="1">');
const workerSource = await readFile("dist/sw.js", "utf8").catch(() => null);
const manifest = await readFile("dist/manifest.webmanifest").catch(() => null);
let serviceWorker: string | null = null;
const publicAssets = new Set<string>();
const immutableAssets = new Set<string>();
if (workerSource && manifest) {
  const build = JSON.parse(await readFile("dist/.vite/manifest.json", "utf8")) as
    Record<string, { file: string; css?: string[]; assets?: string[] }>;
  for (const chunk of Object.values(build)) {
    for (const path of [chunk.file, ...(chunk.css ?? []), ...(chunk.assets ?? [])]) {
      if (!/^assets\/[a-zA-Z0-9._-]+$/.test(path) || !mime[extname(path)]) continue;
      immutableAssets.add("/" + path);
    }
  }
  const illustrations = ["coffee", "favicon", "flower", "pet-room", "sea", "sunset"].map((name) => `/assets/${name}.svg`);
  for (const path of [...illustrations, "/assets/journal-flower.jpg", "/assets/journal-lake.jpg", "/assets/icon-192.png", "/assets/icon-512.png", ...immutableAssets]) publicAssets.add(path);
  publicAssets.add("/assets/mochi.png");
  publicAssets.add("/assets/mochi-parts.png");
  publicAssets.add("/assets/mochi-vases.png");
  publicAssets.add("/assets/mochi-icons.png");
  publicAssets.add("/assets/mochi-room.png");
  const assets = [...publicAssets].sort();
  const digest = createHash("sha256").update(offlineShell).update(workerSource).update(manifest);
  for (const file of assets) digest.update(file).update(await readFile(resolve("dist", "." + file)));
  serviceWorker = `self.US_PUBLIC_BUILD = ${JSON.stringify({
    cacheName: "us-public-shell-" + digest.digest("hex").slice(0, 24),
    assets: ["/manifest.webmanifest", ...assets],
  })};\n${workerSource}`;
}

function json(response: ServerResponse, status: number, value: unknown) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(value));
}
function fail(response: ServerResponse, status: number, code: string, message: string) {
  json(response, status, { success: false, error: { code, message } });
}
function sessionToken(request: IncomingMessage) {
  const raw = request.headers.cookie?.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(cookieName + "="))?.slice(cookieName.length + 1);
  return raw && /^[a-f0-9]{64}$/.test(raw) ? hash(raw) : "";
}
async function readJson(request: IncomingMessage, limit: number) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new Error("BODY_LIMIT");
    chunks.push(chunk);
  }
  const input: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("INVALID_JSON");
  return input as Record<string, unknown>;
}
async function passwordMatches(account: string, password: string) {
  const expected = credentials.get(account);
  passwordChecks++;
  try {
    const actual = await derive(password, salt, 32) as Buffer;
    return timingSafeEqual(actual, expected ?? unknownAccountHash) && !!expected;
  } finally {
    passwordChecks--;
  }
}
const server = createServer({ requestTimeout: 30000, headersTimeout: 10000 }, async (request, response) => {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  const socketSource = " " + origin.origin.replace(/^http/, "ws");
  response.setHeader("Content-Security-Policy", `default-src 'self'; connect-src 'self' blob:${socketSource}; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`);
  if (origin.protocol === "https:") response.setHeader("Strict-Transport-Security", "max-age=15552000");
  const path = (request.url || "").split("?")[0];
  try {
    if (request.method === "GET" && serviceWorker && path === "/sw.js") {
      response.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
      response.end(serviceWorker);
      return;
    }
    if (request.method === "GET" && manifest && path === "/manifest.webmanifest") {
      response.writeHead(200, { "Content-Type": "application/manifest+json; charset=utf-8" });
      response.end(manifest);
      return;
    }
    if (request.method === "GET" && serviceWorker && path === "/offline-shell.html" && request.headers["sec-fetch-mode"] !== "navigate") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(offlineShell);
      return;
    }
    if (request.method === "GET" && path === "/healthz") {
      await files.checkReady();
      json(response, 200, { status: "ok" });
      return;
    }
    if ((request.method === "GET" || request.method === "HEAD") && parseWebRoute(path)) {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(request.method === "HEAD" ? undefined : html);
      return;
    }
    if ((request.method === "GET" || request.method === "HEAD") && publicAssets.has(path)) {
      const asset = await readFile(resolve("dist", "." + path)).catch(() => null);
      if (asset) {
        response.setHeader("Cache-Control", immutableAssets.has(path) ? "public, max-age=31536000, immutable" : "public, max-age=3600");
        response.writeHead(200, { "Content-Type": mime[extname(path)] });
        response.end(request.method === "HEAD" ? undefined : asset);
        return;
      }
    }
    const token = sessionToken(request);
    const session = sessions.get(token);
    const account = session && session.expiresAt > Date.now() ? session.account : null;
    if (path === "/api/session" && request.method === "GET") {
      json(response, 200, { account, owner: account === owner });
      return;
    }
    if (request.method !== "POST" || !["/api/login", "/api/logout", "/api/space", "/api/trial/start", "/api/trial/join", "/api/trial/end", "/api/trial/space"].includes(path)) {
      fail(response, 404, "NOT_FOUND", "页面不存在");
      return;
    }
    if (request.headers.origin !== origin.origin || !/^application\/json(?:;|$)/i.test(request.headers["content-type"] || "")) {
      fail(response, 403, "ORIGIN_REQUIRED", "请从网站页面发起请求");
      return;
    }
    if (path.startsWith("/api/trial/")) {
      await handleTrial(path, request, response);
      return;
    }
    if (request.headers["x-us-trial"] !== undefined) {
      fail(response, 401, "INVALID_SESSION", "体验凭证仅限体验空间使用");
      return;
    }
    if (path === "/api/login") {
      const now = Date.now();
      const ipLimit = loginLimit(request);
      if (ipLimit) {
        response.setHeader("Retry-After", String(ipLimit));
        fail(response, 429, "RATE_LIMITED", "登录尝试过多，请稍后再试");
        return;
      }
      const { name, password } = await readJson(request, 1024);
      if (typeof name !== "string" || !accountName.test(name) || typeof password !== "string" || Buffer.byteLength(password) > 256) {
        fail(response, 401, "INVALID_LOGIN", "账号或网站密码不正确");
        return;
      }
      const accountLimit = loginLimit(request, name);
      if (accountLimit) {
        response.setHeader("Retry-After", String(accountLimit));
        fail(response, 429, "RATE_LIMITED", "登录尝试过多，请稍后再试");
        return;
      }
      if (passwordChecks >= 2) {
        fail(response, 429, "RATE_LIMITED", "当前验证请求较多，请稍后再试");
        return;
      }
      if (!await passwordMatches(name, password)) {
        fail(response, 401, "INVALID_LOGIN", "账号或网站密码不正确");
        return;
      }
      sessions.delete(token);
      for (const [key, value] of sessions) if (value.expiresAt <= now) sessions.delete(key);
      if (sessions.size >= 32) sessions.delete(sessions.keys().next().value!);
      const newToken = randomBytes(32).toString("hex");
      sessions.set(hash(newToken), { account: name, expiresAt: now + sessionAge * 1000, challenges: new Map() });
      response.setHeader("Set-Cookie", `${cookieName}=${newToken}; Max-Age=${sessionAge}; ${cookieAttributes}`);
      json(response, 200, { account: name, owner: name === owner });
      return;
    }
    if (path === "/api/logout") {
      sessions.delete(token);
      response.setHeader("Set-Cookie", `${cookieName}=; Max-Age=0; ${cookieAttributes}`);
      json(response, 200, { account: null, owner: false });
      return;
    }
    await handleSpace(request, response, token, { sessions, owner, api, play, gateway });
  } catch (error) {
    if (error instanceof SyntaxError || (error instanceof Error && ["BODY_LIMIT", "INVALID_JSON"].includes(error.message))) {
      if (!response.destroyed) fail(response, 400, "INVALID_REQUEST", "请求格式或大小不正确");
      return;
    }
    const requestId = randomBytes(8).toString("hex");
    logFailure("website-request", error, requestId);
    if (!response.headersSent) {
      response.setHeader("X-Request-ID", requestId);
      fail(response, 500, "INTERNAL_ERROR", "服务暂时不可用");
    }
    else response.end();
  }
});
const memberSockets = createServer();
const gateway = play.realtime ? attachPlayGateway(memberSockets, origin.origin, play, (request) => {
  const token = sessionToken(request);
  const session = sessions.get(token);
  const binding = session?.binding;
  if (!session || !binding) return null;
  return {
    actor: { ...binding, accountId: hash(`Us/web/account/${session.account}`) },
    valid: () => sessions.get(token) === session && session.expiresAt > Date.now() && session.binding === binding,
  };
}) : null;

type Scope = { sessions: Map<string, WebSession>; owner: string; api: typeof api; play: typeof play; gateway: typeof gateway };
async function handleSpace(request: IncomingMessage, response: ServerResponse, token: string, scope: Scope) {
    const { sessions, owner, api, play, gateway } = scope;
    const session = sessions.get(token);
    const account = session?.account;
    if (!session || !account || request.headers["x-us-account"] !== account) {
      fail(response, 401, "AUTH_REQUIRED", "请先登录网站");
      return;
    }
    const { action, data = {} } = await readJson(request, 2 * 1024 * 1024);
    if (typeof action !== "string" || !data || typeof data !== "object" || Array.isArray(data)) {
      fail(response, 400, "INVALID_REQUEST", "操作格式不正确");
      return;
    }
    if (sessions.get(token) !== session || session.expiresAt <= Date.now()) {
      fail(response, 401, "AUTH_REQUIRED", "请先登录网站");
      return;
    }
    const input = data as Record<string, unknown>;
    if ((action === "createSpace" && account !== owner) ||
      (["joinSpace", "inspectInvitation"].includes(action) && account === owner)) {
      fail(response, 403, "FORBIDDEN", "请由第一个账号创建空间，另一个账号凭邀请码加入");
      return;
    }
    if (action === "deviceChallenge") {
      const { spaceId, id } = input;
      if (typeof spaceId !== "string" || typeof id !== "string" ||
        !deviceIdentifier.test(spaceId) || !deviceIdentifier.test(id)) {
        fail(response, 400, "INVALID_REQUEST", "设备标识格式不正确");
        return;
      }
      const now = Date.now();
      for (const [key, challenge] of session.challenges)
        if (challenge.expiresAt <= now) session.challenges.delete(key);
      if (session.challenges.size >= 8) session.challenges.delete(session.challenges.keys().next().value!);
      const nonce = randomBytes(32).toString("hex");
      session.challenges.set(nonce, { spaceId, deviceId: id, expiresAt: now + 60000 });
      json(response, 200, { success: true, data: { nonce } });
      return;
    }
    const userId = hash(`Us/web/account/${account}`);
    if (action === "registerDevice" || (["createSpace", "joinSpace"].includes(action) && input.initialDevice === true)) {
      const nonce = (input.proof as { nonce?: unknown } | undefined)?.nonce;
      const challenge = typeof nonce === "string" ? session.challenges.get(nonce) : undefined;
      if (challenge) session.challenges.delete(nonce as string);
      if (!challenge || challenge.expiresAt <= Date.now() ||
        challenge.spaceId !== input.spaceId || challenge.deviceId !== input.id) {
        fail(response, 403, "DEVICE_CHALLENGE_REQUIRED", "设备验证已失效，请重新解锁");
        return;
      }
      const result = await api(userId, action, input);
      if (result.success) {
        if (session.binding?.spaceId !== challenge.spaceId || session.binding.deviceId !== challenge.deviceId)
          delete session.authorization;
        session.binding = { spaceId: challenge.spaceId, deviceId: challenge.deviceId };
      }
      json(response, 200, result);
      return;
    }
    const binding = session.binding;
    if (!unboundActions.has(action) &&
      (!binding || binding.spaceId !== input.spaceId || binding.deviceId !== input.deviceId)) {
      fail(response, 403, "DEVICE_UNBOUND", "此会话尚未验证当前设备，请重新解锁");
      return;
    }
    if (action === "authorizeSensitiveAction") {
      const { password, forAction } = input;
      if (!binding || typeof forAction !== "string" || !sensitiveActions.has(forAction) ||
        typeof password !== "string" || Buffer.byteLength(password) > 256) {
        fail(response, 400, "INVALID_REQUEST", "确认请求格式不正确");
        return;
      }
      const now = Date.now();
      const previous = reauthAttempts.get(account);
      const window = previous && previous.expiresAt > now ? previous : { count: 0, expiresAt: now + attemptWindow };
      reauthAttempts.set(account, window);
      if (passwordChecks >= 2 || window.count >= 8) {
        fail(response, 429, "RATE_LIMITED", "验证请求过多，请稍后再试");
        return;
      }
      window.count++;
      if (session.trialPassword ? password !== session.trialPassword : !await passwordMatches(account, password)) {
        fail(response, 403, "INVALID_PASSWORD", "网站密码不正确");
        return;
      }
      if (sessions.get(token) !== session || session.expiresAt <= Date.now()) {
        fail(response, 401, "AUTH_REQUIRED", "请先登录网站");
        return;
      }
      if (session.binding?.spaceId !== binding.spaceId || session.binding.deviceId !== binding.deviceId) {
        fail(response, 403, "DEVICE_UNBOUND", "当前验证设备已改变，请重新解锁");
        return;
      }
      const device = await api(userId, "getSpace", input);
      if (!device.success) {
        json(response, 200, device);
        return;
      }
      session.authorization = { ...binding, action: forAction, expiresAt: Date.now() + 120000 };
      json(response, 200, { success: true, data: null });
      return;
    }
    if (sensitiveActions.has(action)) {
      const authorization = session.authorization;
      if (!authorization || authorization.action !== action || authorization.expiresAt <= Date.now() ||
        authorization.spaceId !== input.spaceId || authorization.deviceId !== input.deviceId) {
        fail(response, 403, "REAUTH_REQUIRED", "请重新验证网站密码后继续");
        return;
      }
      delete session.authorization;
    }
    if (action.startsWith("play.") || action.startsWith("works.")) {
      const reply = await play.call({ accountId: userId, spaceId: binding!.spaceId, deviceId: binding!.deviceId },
        action, input, () => sessions.get(token) === session && session.expiresAt > Date.now() && session.binding === binding);
      json(response, 200, reply);
      if (gateway && reply.success && (action === playActions.invite || action === playActions.respond))
        void gateway.inbox(binding!.spaceId);
      if (gateway && reply.success && action.startsWith("play.") &&
        typeof input.roomId === "string" && playIdPattern.test(input.roomId) && action !== "play.getRoom")
        void gateway.changed(input.roomId);
      return;
    }
    json(response, 200, await api(userId, action, input));
}

// Each trial owns its storage, device bindings and realtime peers. No cookie fallback.
type Trial = Scope & {
  sockets: ReturnType<typeof createServer>;
  expiresAt: number;
  inviteHash?: string;
  joinUntil: number;
  lastSeen: number;
  close: () => void;
};
const trials = new Set<Trial>();
const trialSecret = () => randomBytes(32).toString("hex");
function trialKey(value: unknown) {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value) ? hash(value) : "";
}
function findTrial(key: string) {
  return [...trials].find(t => t.sessions.has(key) && Date.now() < t.expiresAt);
}
function addSeat(t: Trial, account = "try_" + deps.id().slice(0, 20)) {
  const token = trialSecret();
  const password = trialSecret().slice(0, 16) + "Z9!";
  t.sessions.set(hash(token), { account, expiresAt: t.expiresAt, challenges: new Map(), trialPassword: password });
  return { account, token, password, owner: account === t.owner, expiresAt: t.expiresAt };
}
function newTrial() {
  const store = openWebRepository(":memory:");
  const sockets = createServer();
  const sessions = new Map<string, WebSession>();
  const play = createPlayApi(store.playRepository, "playground,async_games,shared_canvas,realtime_games,creative_worlds",
    Date.now, hash, error => logFailure("trial-play", error));
  const ttl = 86400000;
  const trial: Trial = {
    sockets, sessions, play, lastSeen: Date.now(), owner: "try_" + deps.id().slice(0, 20),
    expiresAt: Date.now() + ttl, joinUntil: Date.now() + 600000,
    api: createApi({ ...deps, ...store, playMediaEnabled: true }),
    gateway: attachPlayGateway(sockets, origin.origin, play, request => {
      const key = trialKey(request.headers["sec-websocket-protocol"]?.slice(6));
      const session = sessions.get(key);
      const binding = session?.binding;
      if (!session || !binding) return null;
      return { actor: { ...binding, accountId: hash(`Us/web/account/${session.account}`) },
        valid: () => sessions.get(key) === session && session.binding === binding && Date.now() < session.expiresAt };
    }),
    close() {
      if (!trials.delete(trial)) return;
      clearTimeout(timer);
      for (const seat of sessions.values()) reauthAttempts.delete(seat.account);
      sessions.clear();
      trial.gateway?.close();
      store.close();
    },
  };
  const timer = setTimeout(trial.close, ttl);
  timer.unref();
  trials.add(trial);
  return trial;
}
let starts: number[] = [];
async function handleTrial(path: string, request: IncomingMessage, response: ServerResponse) {
  if (path === "/api/trial/start") {
    const { mode } = await readJson(request, 256);
    if (mode !== "solo" && mode !== "duo") return fail(response, 400, "INVALID_REQUEST", "请选择体验方式");
    starts = starts.filter(time => time > Date.now() - 60000);
    // Reclaim abandoned sessions under pressure, never evict a recently active pair.
    for (const t of trials) {
      if (Date.now() > t.expiresAt || (t.inviteHash && Date.now() > t.joinUntil) ||
        (trials.size >= 12 && Date.now() - t.lastSeen > 3600000)) t.close();
    }
    if (trials.size >= 12 || starts.length >= 10) return fail(response, 429, "BUSY", "体验空间繁忙，请稍后再试");
    starts.push(Date.now());
    const t = newTrial();
    const seats = [addSeat(t, t.owner)];
    const invite = mode === "duo" ? trialSecret() : undefined;
    if (invite) t.inviteHash = hash(invite);
    else seats.push(addSeat(t));
    return json(response, 200, { seats, invite });
  }
  if (path === "/api/trial/join") {
    const key = trialKey((await readJson(request, 256)).invite);
    const t = [...trials].find(t => t.inviteHash === key && Date.now() < t.joinUntil);
    if (!t) return fail(response, 403, "INVALID_INVITE", "体验邀请已使用或过期");
    delete t.inviteHash;
    return json(response, 200, { seats: [addSeat(t)] });
  }
  const key = trialKey(request.headers["x-us-trial"]);
  const t = findTrial(key);
  if (!t) return fail(response, 401, "EXPIRED", "体验已结束");
  if (path === "/api/trial/end") {
    t.close();
    return json(response, 200, {});
  }
  t.lastSeen = Date.now();
  await handleSpace(request, response, key, t);
}
server.on("upgrade", (request, socket, head) => {
  const protocol = request.headers["sec-websocket-protocol"];
  const target = protocol?.startsWith("trial.") ? findTrial(trialKey(protocol.slice(6)))?.sockets : memberSockets;
  if (!target?.emit("upgrade", request, socket, head)) socket.destroy();
});
server.listen(port, "127.0.0.1", () => {
  console.log(`网站已启动 http://127.0.0.1:${port}/`);
  maintain();
});
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    clearInterval(maintenance);
    for (const t of trials) t.close();
    gateway?.close();
    server.close(() => void Promise.resolve(maintenanceRun).finally(files.close));
    server.closeIdleConnections();
  });
}
