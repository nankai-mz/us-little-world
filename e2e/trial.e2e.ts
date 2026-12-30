import { chromium, test, expect } from "@playwright/test";
import { startReleaseFixture } from "./release-fixture";

test("体验空间独立配对、切换和邀请", async () => {
  test.setTimeout(120000);
  const fixture = await startReleaseFixture();
  const browser = await chromium.launch({ channel: process.env.US_WEB_BROWSER_CHANNEL,
    args: [`--ignore-certificate-errors-spki-list=${fixture.certificatePin}`] });
  try {
    const a = await browser.newPage({ viewport: { width: 375, height: 812 } });
    await a.goto(fixture.origin);
    await a.getByText("访客体验").click();
    await a.getByText("单人体验").click();
    await expect(a.getByText("体验 · 发起人")).toBeVisible({ timeout: 15000 });
    await a.goto(fixture.origin + "/app/play");
    await a.getByRole("link", { name:"开始双角色练习" }).click();
    await expect(a.getByText(/我备菜/)).toBeVisible();
    await a.getByRole("button", { name:"切换练习角色" }).click();
    await expect(a.getByText(/我掌勺/)).toBeVisible();
    await a.goto(fixture.origin + "/app/home");
    await a.getByText("切换到搭档").click();
    await expect(a.getByText("体验 · 搭档")).toBeVisible();
    await a.reload();
    await expect(a.getByText("体验 · 搭档")).toBeVisible();
    await expect(a.getByText("周末一起散步").first()).toBeVisible();
    const old = await a.evaluate(() => JSON.parse(sessionStorage.getItem("us.trial")!).seats[0]);
    const probe = (token: string, account: string, path = "/api/trial/space") => a.evaluate(async args => {
      const response = await fetch(args.path, { method: "POST", headers: {
        "Content-Type": "application/json", "X-Us-Account": args.account, "X-Us-Trial": args.token,
      }, body: JSON.stringify({ action: "bootstrap" }) });
      return response.status;
    }, { token, account, path });
    expect(await probe(old.token, old.account)).toBe(200);
    expect(await probe(old.token, "first")).toBe(401);
    expect(await probe(old.token, old.account, "/api/space")).toBe(401);
    a.once("dialog", d => d.accept());
    await a.getByText("结束体验", { exact: true }).click();
    await a.getByText("访客体验").click();
    await a.getByText("邀请真人体验").click();
    expect(await probe(old.token, old.account)).toBe(401);
    const url = await a.getByLabel("体验邀请链接").inputValue();
    const b = await browser.newPage();
    // A valid member cookie must never select member storage on a trial route.
    const login = await b.context().request.post(fixture.origin + "/api/login", {
      ignoreHTTPSErrors: true, headers: { Origin: fixture.origin },
      data: { name: "first", password: fixture.accounts.first },
    });
    expect(login.status()).toBe(200);
    await b.goto(url);
    await expect(b.getByText("体验 · 搭档")).toBeVisible({ timeout: 15000 });
    await expect(a.getByText("体验 · 发起人")).toBeVisible();
    expect(b.url()).not.toContain("#trial");
    expect(await b.evaluate(async () => {
      const who = await (await fetch("/api/session")).json();
      const request = { method: "POST", headers: { "Content-Type": "application/json", "X-Us-Account": "first" },
        body: JSON.stringify({ action: "bootstrap" }) };
      const trial = await fetch("/api/trial/space", request);
      const member = await (await fetch("/api/space", request)).json();
      return [who.account, trial.status, member.success, member.data.space ?? null];
    })).toEqual(["first", 401, true, null]);
    const c = await browser.newPage();
    await c.goto(url);
    await expect(c.getByText("体验邀请已使用或过期")).toBeVisible();
    await a.getByRole("button", { name: /写一篇日记/ }).click();
    await a.getByLabel("这一页的小标题").fill("体验共同图文");
    await a.getByLabel("添加照片").setInputFiles("dist/assets/icon-192.png");
    await a.getByRole("button", { name: "收藏到我们的小世界" }).click();
    await expect(a.getByRole("dialog")).toHaveCount(0);
    await b.goto(fixture.origin + "/app/memories");
    await expect(b.getByText("体验共同图文").first()).toBeVisible();
    await a.goto(fixture.origin + "/app/play/games/g05");
    await a.locator(".play-custom summary").click();
    await a.getByLabel("房间名称").fill("体验棋局");
    await a.getByRole("button", { name: "创建双人房间" }).click();
    await expect(a).toHaveURL(/\/app\/play\/rooms\/[a-f0-9]{32}$/);
    await b.goto(a.url());
    await a.getByRole("button", { name: "H8 空位" }).click();
    await expect(b.getByRole("button", { name: "H8 黑棋" })).toBeVisible();
    await b.getByRole("button", { name: "H9 空位" }).click();
    await expect(a.getByRole("button", { name: "H9 白棋" })).toBeVisible();
    await a.goto(fixture.origin + "/app/play/create/c15");
    await a.locator(".play-custom summary").click();
    await a.getByLabel("房间名称").fill("体验画布");
    await a.getByRole("button", { name: "创建双人房间" }).click();
    await expect(a).toHaveURL(/\/app\/play\/rooms\/[a-f0-9]{32}$/);
    await b.goto(a.url());
    await b.getByRole("button", { name: "我准备好了" }).click();
    await expect(a.getByText("实时连接已就绪")).toBeVisible();
    await expect(b.getByText("实时连接已就绪")).toBeVisible();
  } finally {
    await browser.close();
    await fixture.close();
  }
});
