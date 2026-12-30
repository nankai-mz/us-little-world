// Local, disposable trial server. No member credentials or deployment config are loaded.
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, cp } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import { buildWebServer } from "./web-server-build.mjs";

const parent = resolve("artifacts", "coast-preview");
await mkdir(parent, { recursive: true });
const scratch = await mkdtemp(join(parent, "session-"));
const server = join(scratch, "server.mjs");
process.env.TMP = process.env.TEMP = scratch;
if (process.argv.includes("--built")) await cp("dist", join(scratch, "dist"), { recursive: true });
else await build({ build: { outDir: join(scratch, "dist") }, logLevel: "warn" });
await buildWebServer(server);
const port = Number(process.argv[2] || 5297);
process.env.US_WEB_PORT = String(port);
process.env.US_WEB_ORIGIN = "http://127.0.0.1:" + port;
process.env.US_WEB_DB = join(scratch, "preview.sqlite");
process.env.US_WEB_TRUST_LOOPBACK_PROXY = "0";
process.env.US_WEB_PLAYGROUND = "playground,async_games,shared_canvas,realtime_games,creative_worlds";
process.env.US_WEB_ACCOUNTS = JSON.stringify({
  kitten: randomBytes(32).toString("hex"), puppy: randomBytes(32).toString("hex"),
});
process.chdir(scratch);
console.log("临时预览，选择访客体验进入。", process.env.US_WEB_ORIGIN + "/?trial");
await import(pathToFileURL(server).href);
