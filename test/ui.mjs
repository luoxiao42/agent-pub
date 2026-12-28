import { createServer } from "node:http";
import { chromium } from "playwright";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";

// No developer credentials or live vendor requests in CI.
test(
  "desktop and mobile: chat, persona, memory, guest, pairing and revocation",
  { timeout: 45000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "pub-test-"));
    const cli = join(dir, "mock");
    writeFileSync(
      cli,
      `#!/usr/bin/env node
 const args=process.argv.slice(2)
 if(process.env.SHOULD_BE_PRIVATE||process.env.PUB_TLS_KEY||process.env.AGENT_PUB_SEARCH_URL)process.exit(2);
 if(args.includes('--version')){console.log('mock');process.exit()}
 const body=require("node:fs").readFileSync(args.includes("--prompt-file")?args.at(-1):0,"utf8")
 if(!body.includes("群主")||args.some(arg=>arg.includes("群主")))process.exit(3)
 if(args.includes('--model')){
 if(!args.includes('--input-format')||JSON.parse(body).event!=="user") process.exit(4)
 console.log(JSON.stringify({event:'result',result:{status:'SUCCESS',conversation_id:'mock-gemini',response:'star reply'}}))}
 else if(args.includes('exec')){
 console.log(JSON.stringify({type:'thread.started',thread_id:'mock-id'}))
 console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'first reply'}}))
 console.log(JSON.stringify({type:'turn.completed'}))
 }else if(args.includes('--session-id'))console.log('second reply')
 else process.exit(1)
 `,
      { mode: 0o700 },
    );
    const port = String(24000 + Math.floor(Math.random() * 16000));
    const url = "http://127.0.0.1:" + port;
    const cert = join(dir, "cert.pem"),
      key = join(dir, "key.pem");
    execFileSync(
      "openssl",
      [
        "req",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-x509",
        "-days",
        "1",
        "-subj",
        "/CN=127.0.0.1",
        "-keyout",
        key,
        "-out",
        cert,
      ],
      { stdio: "ignore" },
    );
    const remote = "https://127.0.0.1:" + (Number(port) + 1);
    const server = spawn(process.execPath, ["src/server.ts"], {
      env: {
        ...process.env,
        DEEPSEEK_API_KEY: "",
        SHOULD_BE_PRIVATE: "private-test-value",
        AGENT_PUB_SEARCH_URL: "",
        PORT: port,
        PUB_MOBILE_PORT: String(Number(port) + 1),
        PUB_MOBILE_IP: "127.0.0.1",
        PUB_TLS_KEY: key,
        PUB_TLS_CERT: cert,
        PUB_MOBILE_ORIGIN: remote,
        AGENT_PUB_HOME: dir,
        CODEX_BIN: cli,
        GROK_BIN: cli,
        AGY_BIN: cli,
      },
    });
    t.after(async () => {
      server.kill();
      if (server.exitCode === null && server.signalCode === null)
        await once(server, "exit");
      rmSync(dir, { recursive: true, force: true });
    });
    server.stderr.pipe(process.stderr);
    await once(server.stdout, "data");
    for (const path of ["/action", "/mobile", "/providers"]) {
      const res = await fetch(url + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      assert.equal(res.status, 403);
    }
    assert.equal(
      (
        await fetch(url + "/events", {
          headers: { Origin: "https://example.org" },
        })
      ).status,
      403,
    );
    const browser = await chromium.launch({
      executablePath: process.env.CHROME,
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url);
    await page.waitForSelector("#ideas");
    assert.equal(await page.inputValue("#budget"), "free");
    await page.fill("form textarea", "claude");
    await page.evaluate(() => {
      const field = document.querySelector("form textarea");
      field.dispatchEvent(new CompositionEvent("compositionstart"));
      field.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          isComposing: true,
          keyCode: 229,
          bubbles: true,
        }),
      );
      field.dispatchEvent(
        new CompositionEvent("compositionend", { data: "claude" }),
      );
      field.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      );
      field.dispatchEvent(
        new KeyboardEvent("keyup", { key: "Enter", bubbles: true }),
      );
    });
    assert.equal(await page.inputValue("form textarea"), "claude");
    assert.equal(await page.locator(".msg").count(), 0);
    await page.selectOption("#budget", "0");
    await page.keyboard.press("Enter");
    await page
      .locator(".text")
      .getByText("claude")
      .or(page.locator(".text").filter({ hasText: "claude" }))
      .first()
      .waitFor();
    await page.click("#shortcut");
    await page.selectOption("#budget", "0");
    await page.fill("form textarea", "second");
    await page.keyboard.press("Enter");
    assert.equal(await page.inputValue("form textarea"), "second\n");
    await page.keyboard.press("Control+Enter");
    await page.getByText("second", { exact: true }).waitFor();
    await page.click("#shortcut");
    await page.click("#new");
    await page.waitForSelector("#ideas");
    await page.selectOption("#budget", "2");
    await page.fill("form textarea", "<b>hello</b>");
    await page.click("#send");
    await page.getByText("first reply").waitFor();
    assert.equal(await page.locator(".text b").count(), 0);
    await page.fill("form textarea", "插话");
    await page.getByText("正在输入", { exact: false }).waitFor();
    await page.fill("form textarea", "");
    await page.getByText("继续", { exact: true }).click();
    await page.getByText("second reply").waitFor();
    await page.reload();
    await page.getByText("本轮结束").waitFor();
    await page.click("#new");
    await page.waitForSelector("#ideas");
    await page.selectOption("#budget", "2");
    await page.click("[data-name=Grok]");
    await page.keyboard.type("test");
    await page.click("#send");
    await page.getByText("second reply").waitFor();
    await page.getByText("暂停", { exact: true }).click();
    await page.getByText("已暂停", { exact: true }).waitFor();
    page.once("dialog", (d) => d.accept());
    await page.click("#more");
    await page.click("#delete");
    await page.getByText("first reply").waitFor();
    await page.click("#settings");
    await page.click("[data-member=Gemini] summary b");
    const length = page.locator(
      "[data-member=Gemini] select[aria-label=建议字数]",
    );
    assert.equal(await length.inputValue(), "0");
    await length.selectOption("220");
    const talk = page.locator("[data-member=Gemini] .talk input");
    await talk.fill("23");
    await page.fill("[data-member=Gemini] .fields input", "小星");
    await page.selectOption(
      "[data-member=Gemini] .fields select:first-of-type",
      "大肥鱼",
    );
    await page.fill("[data-member=Gemini] textarea", "只说方言");
    await page.fill("#memory", "记得掌柜");
    await page.check("#asDefault");
    await page.click("#apply");
    await page.getByText("@小星", { exact: true }).first().waitFor();
    await page.click("#new");
    await page.waitForSelector("#ideas");
    await page.click("#settings");
    assert.equal(await page.inputValue("#memory"), "");
    assert.equal(await length.inputValue(), "220");
    assert.equal(await talk.inputValue(), "23");
    assert.equal(
      await page.inputValue("[data-member=Gemini] textarea"),
      "只说方言",
    );
    await page.click("#panel .close");
    await page.selectOption("#budget", "1");
    await page.click("[data-name=Gemini]");
    await page.keyboard.type("hey");
    await page.click("#send");
    await page.getByText("star reply").waitFor();
    await page.locator(".messageTools button").first().click();
    await page.fill("form textarea", "reply here");
    await page.selectOption("#budget", "0");
    await page.click("#send");
    await page.waitForSelector(".excerpt");
    page.once("dialog", (d) => d.accept());
    await page.getByText("记住", { exact: true }).last().click();
    await page.getByText("群设置已保存").waitFor();
    await page.click("#settings");
    assert.match(await page.inputValue("#memory"), /reply here/);
    await page.click("#panel .close");
    await page.click("#more");
    await page.selectOption("#guest", "Muse");
    await page.click("#handoff");
    assert.match(await page.inputValue("#invitation"), /star reply/);
    await page.fill("#answer", "hello from guest");
    await page.click("#import");
    await page.getByText("手动转入", { exact: false }).first().waitFor();
    const desktop = await page.request.post(url + "/action", {
      headers: { Origin: url },
      data: {
        id: await page.evaluate(() => current().id),
        action: "work",
        work: {
          mode: "round",
          title: "private-workspace",
          goal: "review",
          source: "desktop-only-document",
          lead: "Codex",
          seats: [
            { who: "Grok", role: "review" },
            { who: "Codex", role: "edit" },
          ],
        },
      },
    });
    assert.equal(desktop.status(), 200);
    await page.waitForFunction(() =>
      snapshot.rooms.some((r) => r.work?.source === "desktop-only-document"),
    );
    const phone = await browser.newPage({
      ignoreHTTPSErrors: true,
      viewport: { width: 375, height: 760 },
      hasTouch: true,
    });
    phone.setDefaultTimeout(6000);
    assert.equal((await phone.request.get(remote + "/events")).status(), 401);
    await phone.goto(remote);
    await phone.waitForSelector("input[name=code]");
    await page.click("#mobile");
    await page.click("#pair");
    await page.waitForFunction(() =>
      document.querySelector("#phone pre").textContent.includes("https"),
    );
    const code = (await page.innerText("#phone pre")).trim().split("\n").at(-1);
    await phone.fill("[name=code]", code);
    await phone.click("button");
    await phone.getByText("hello from guest").waitFor();
    assert.equal(
      await phone.evaluate(() => snapshot.rooms.some((r) => !!r.work)),
      false,
    );
    assert.equal(
      await phone.evaluate(() =>
        JSON.stringify(snapshot).includes("desktop-only-document"),
      ),
      false,
    );
    assert.equal(
      await phone.evaluate(() =>
        JSON.stringify(snapshot).includes("mock-gemini"),
      ),
      false,
    );
    assert.equal(await phone.evaluate(() => snapshot.versions.Grok), "已检测");
    assert.equal(
      (
        await phone.request.post(remote + "/action", {
          data: { action: "work" },
          headers: { Origin: remote },
        })
      ).status(),
      403,
    );
    assert.equal(
      (
        await phone.request.post(remote + "/pair", {
          form: { code },
          headers: { Origin: remote },
        })
      ).status(),
      403,
    );
    assert.equal(
      (
        await phone.request.post(remote + "/mobile", {
          data: {},
          headers: { Origin: remote },
        })
      ).status(),
      403,
    );
    await phone.selectOption("#budget", "0");
    await phone.fill("form textarea", "from phone");
    await phone.click("#send");
    await page.getByText("from phone", { exact: true }).waitFor();
    await page.click("#pair");
    await page.waitForFunction(
      (previous) =>
        !document.querySelector("#phone pre").textContent.includes(previous),
      code,
    );
    const secondCode = (await page.innerText("#phone pre"))
      .trim()
      .split("\n")
      .at(-1);
    const other = await browser.newContext({ ignoreHTTPSErrors: true });
    const pair = await other.request.post(remote + "/pair", {
      form: { code: secondCode },
      headers: { Origin: remote },
      maxRedirects: 0,
    });
    assert.equal(pair.status(), 303);
    await page.click("#pair");
    await page.getByText("已配对两个浏览器", { exact: false }).waitFor();
    assert.equal(
      (
        await phone.request.post(remote + "/providers", {
          data: {},
          headers: { Origin: remote },
        })
      ).status(),
      404,
    );
    await page.click("#revoke");
    await page.getByText("已断开所有手机").waitFor();
    assert.equal((await other.request.get(remote + "/events")).status(), 401);
    await other.close();
    assert.equal((await phone.request.get(remote + "/events")).status(), 401);
    await page.click("#phone .close");
    await page.click("#api");
    await page.fill("#apiForm [name=name]", "Kimi");
    await page.fill("#apiForm [name=key]", "test-credential");
    const api = createServer(async (req, res) => {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      assert.equal(req.headers.authorization, "Bearer test-credential");
      assert.ok(raw.includes("@Kimi"));
      assert.equal(req.url, "/v1/chat/completions");
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content: "[REPLY:1] API says hi ||| part two ||| discard this",
              },
            },
          ],
          usage: { total_tokens: 55 },
        }),
      );
    });
    api.listen(0, "127.0.0.1");
    await once(api, "listening");
    t.after(() => api.close());
    await page.fill(
      "#apiForm [name=base]",
      "http://127.0.0.1:" + api.address().port + "/v1",
    );
    await page.fill("#apiForm [name=model]", "kimi-test");
    await page.click("#addApi");
    await page.waitForSelector("[data-member=Kimi]");
    await page.click("#apply");
    await page.waitForSelector("[data-name=Kimi]");
    assert.equal(await page.inputValue("#apiForm [name=key]"), "");
    await page.reload();
    await page.click("[data-name=Kimi]");
    await page.selectOption("#budget", "free");
    await page.keyboard.type("hey");
    await page.click("#send");
    await page.getByText("API says hi", { exact: true }).waitFor();
    assert.equal(
      await page.evaluate(() =>
        JSON.stringify(snapshot).includes("test-credential"),
      ),
      false,
    );
    assert.equal(await page.evaluate(() => snapshot.api.Kimi.tokens), 55);
    await page.fill("form textarea", "插话");
    await page.getByText("正在输入，已暂停").waitFor();
    await page.fill("form textarea", "");
    await page.getByText("继续", { exact: true }).click();
    await page.getByText("part two", { exact: true }).waitFor();
    await page.getByText("结束", { exact: true }).click();
    await page.getByText("已结束讨论").waitFor();
    assert.equal(await page.getByText("discard this").count(), 0);
    await page.reload();
    await page.getByText("part two", { exact: true }).waitFor();
    assert.equal(await page.inputValue("#budget"), "free");
    await page.locator(".excerpt").last().click();
    await page.click("#api");
    page.once("dialog", (d) => d.accept());
    await page.getByText("移除", { exact: true }).click();
    await page.waitForSelector("[data-name=Kimi]", { state: "detached" });
    await page.click("#providers .close");
    await page.setViewportSize({ width: 375, height: 760 });
    assert.ok(
      await page.evaluate(() => document.body.scrollWidth <= innerWidth),
    );
    assert.deepEqual(errors, []);
  },
);

test(
  "Mac launcher pipe and first launch without CLI accounts",
  { timeout: 20000 },
  async (t) => {
    const home = mkdtempSync(join(tmpdir(), "pub-first-"));
    const port = String(50000 + Math.floor(Math.random() * 5000));
    const missing = join(home, "missing");
    const server = spawn(process.execPath, ["src/server.ts"], {
      env: {
        PATH: process.env.PATH,
        HOME: home,
        AGENT_PUB_HOME: home,
        PORT: port,
        AGENT_PUB_DESKTOP: "app",
        CODEX_BIN: missing,
        GROK_BIN: missing,
        AGY_BIN: missing,
      },
    });
    t.after(() => {
      if (server.exitCode === null) server.kill();
      rmSync(home, { recursive: true, force: true });
    });
    const closed = once(server, "exit");
    await once(server.stdout, "data");
    const browser = await chromium.launch({
      executablePath: process.env.CHROME,
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(4000);
    await page.goto("http://127.0.0.1:" + port);
    await page.getByText("先请一位 AI 入座吧").waitFor();
    await page.click("#ideas button");
    await page.fill("#apiForm [name=name]", "Demo");
    await page.fill("#apiForm [name=base]", "http://127.0.0.1:11434/v1");
    await page.fill("#apiForm [name=model]", "test");
    await page.click("#addApi");
    await page.waitForSelector("[data-member=Demo]");
    await page.click("#apply");
    await page.waitForSelector("[data-name=Demo]");
    await page.getByText("来，开桌聊聊").waitFor();
    server.stdin.end();
    assert.equal((await closed)[0], 0);
  },
);
