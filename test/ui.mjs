import { createServer } from "node:http";
import { chromium } from "playwright";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { once } from "node:events";

async function mockChatServer(
  t,
  windowKey = "",
  missing = [],
  apartmentDir,
  deepSeekKey = "",
) {
  const dir = mkdtempSync(join(tmpdir(), "pub-test-"));
  if (apartmentDir) {
    mkdirSync(join(dir, "apartment-five"));
    for (const file of [
      "gpt.glb",
      "gem.glb",
      "fish.glb",
      "claude.glb",
      "grok.glb",
      "three.js",
    ])
      copyFileSync(join(apartmentDir, file), join(dir, "apartment-five", file));
  }
  const cli = join(dir, "mock");
  writeFileSync(
    cli,
    `#!/usr/bin/env node
 const args=process.argv.slice(2)
 if(process.env.SHOULD_BE_PRIVATE||process.env.PUB_TLS_KEY||process.env.AGENT_PUB_SEARCH_URL)process.exit(2);
 if(args.includes('--version')){console.log('mock');process.exit()}
 if(args[0]==="usage"){console.log(JSON.stringify({sessionId:args[1],turns:[{totalTokens:900},{endedAt:new Date().toISOString(),inputTokens:12,outputTokens:6,totalTokens:18,primaryModelId:"mock-grok"}]}));process.exit()}
 if(args.includes("--prompt-file")&&args[args.indexOf("--model")+1]!=="grok-4.6")process.exit(12);
 if(args.includes("acp")||args.includes("stdio")){
 const lines=require("node:readline").createInterface({input:process.stdin});
 const send=msg=>console.log(JSON.stringify({jsonrpc:"2.0",...msg}));
 lines.on("line",line=>{
 const {id,method,params}=JSON.parse(line);
 if(method==="initialize")send({id,result:{agentCapabilities:{promptCapabilities:{image:true}}}});
 else if(method==="session/new")send({id,result:{sessionId:"isolated",configOptions:[{id:"thought_level",currentValue:"low"}],models:{currentModelId:args.includes("stdio")?"grok-4.6":"gemini-helium-low"}}});
 else if(method==="session/prompt"){
 const block=params.prompt[1];
 if(block.type!=="image"||!block.data.startsWith("/9j/")||block.mimeType!=="image/jpeg")process.exit(11);
 send({method:"session/update",params:{sessionId:"isolated",update:{sessionUpdate:"agent_message_chunk",content:{type:"text",text:args.includes("acp")?"Gemini saw image":"Grok saw image"}}}});
 send({id,result:{stopReason:"end_turn"}});
 }
 });
 return;
 }
 if(args.includes("exec")&&!args.includes("--effort")){
 const body=require("node:fs").readFileSync(0,"utf8")
 if(!body.includes("私人书房")&&!body.includes("群主的写作请求"))process.exit(9)
 require("node:fs").appendFileSync(__dirname+"/requests",JSON.stringify(body)+"\\n")
 console.log(JSON.stringify({type:"thread.started",thread_id:"book"}))
 console.log(JSON.stringify({type:"item.completed",item:{type:"agent_message",text:"晚风拂面"}}))
 console.log(JSON.stringify({type:"turn.completed",usage:{input_tokens:11,output_tokens:5}}))
 process.exit()
 }
 const effort=args.includes("--prompt-file")?"--reasoning-effort":"--effort";
 if(!args.includes("--input-format")&&(!args.includes(effort)||args[args.indexOf(effort)+1]!=="low"))process.exit(9);
 const body=require("node:fs").readFileSync(args.includes("--prompt-file")?args.at(-1):0,"utf8")
 require("node:fs").appendFileSync(__dirname+"/requests",JSON.stringify(body)+"\\n")
 if(args.includes("--input-format")&&!body.includes("群主的写作请求")&&args[args.indexOf(effort)+1]!=="low")process.exit(9);
 if(!body.includes("群主")||args.some(arg=>arg.includes("群主")))process.exit(3)
 if(args.includes('--input-format')){
 if(!args.includes('--input-format')||JSON.parse(body).event!=="user") process.exit(4)
 console.log(JSON.stringify({event:'result',result:{status:'SUCCESS',conversation_id:'mock-gemini',response:'star reply'}}))}
 else if(args.includes('exec')){
 console.log(JSON.stringify({type:'thread.started',thread_id:'mock-id'}))
 console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'first reply'}}))
 console.log(JSON.stringify({type:'turn.completed',model:'mock-codex',usage:{input_tokens:100,cached_input_tokens:30,output_tokens:21}}))
 }else if(args.includes('streaming-json')){
 if(!args.includes('web_search')||!body.includes('自行判断是否需要搜索'))process.exit(7)
 for(const e of [...(body.includes('check this')?[{type:'tool_call',toolCallId:'lookup',rawInput:{variant:'WebSearch'}},{type:'tool_call_update',toolCallId:'lookup',status:'completed',rawOutput:{action:{query:'site:x.com example'}}}]:[]),{type:'text',data:'second reply'},{type:'end',stopReason:'end_turn'}])console.log(JSON.stringify(e))
 }else if(args.includes('--session-id'))console.log('second reply')
 else process.exit(1)
 `,
    { mode: 0o700 },
  );
  const port = String(24000 + Math.floor(Math.random() * 16000));
  const url = "http://127.0.0.1:" + port;
  const server = spawn(process.execPath, ["src/server.ts"], {
    stdio: windowKey ? ["pipe", "pipe", "pipe", "ipc"] : "pipe",
    env: {
      ...process.env,
      AGENT_PUB_WINDOW_KEY: windowKey,
      DEEPSEEK_API_KEY: deepSeekKey,
      SHOULD_BE_PRIVATE: "private-test-value",
      AGENT_PUB_SEARCH_URL: "",
      PORT: port,
      AGENT_PUB_HOME: dir,
      CODEX_BIN: missing.includes("Codex") ? join(dir, "missing-codex") : cli,
      GROK_BIN: missing.includes("Grok") ? join(dir, "missing-grok") : cli,
      AGY_BIN: missing.includes("Gemini") ? join(dir, "missing-agy") : cli,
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
  return {
    url,
    prompts: () =>
      readFileSync(join(dir, "requests"), "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line)),
  };
}

test(
  "first launch detects installed CLIs and lets users choose members",
  { timeout: 20000 },
  async (t) => {
    const { url } = await mockChatServer(t, "", ["Gemini"]);
    const browser = await chromium.launch({
      executablePath: process.env.CHROME,
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.goto(url);
    const setup = page.locator(".welcomeSetup");
    assert.equal(await page.locator("#apartmentDock iframe").count(), 0);
    await setup.waitFor();
    assert.equal(await setup.locator('input[value="Codex"]').isChecked(), true);
    assert.equal(await setup.locator('input[value="Grok"]').isChecked(), true);
    await setup.locator('input[value="Grok"]').uncheck();
    assert.equal(
      await setup.locator('input[value="Gemini"]').isDisabled(),
      true,
    );
    await setup.getByText("确认成员").click();
    await setup.waitFor({ state: "detached" });
    assert.deepEqual(await page.evaluate(() => current().members), ["Codex"]);
    await page.reload();
    await page.waitForSelector("#ideas");
    assert.equal(await page.locator(".welcomeSetup").count(), 0);
  },
);

test(
  "first launch without CLIs offers API setup",
  { timeout: 20000 },
  async (t) => {
    const { url } = await mockChatServer(t, "", ["Codex", "Grok", "Gemini"]);
    const browser = await chromium.launch({
      executablePath: process.env.CHROME,
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.goto(url);
    const setup = page.locator(".welcomeSetup");
    await setup.waitFor();
    assert.equal(await setup.locator("input:disabled").count(), 3);
    await setup.getByText("＋ 添加 API 成员").click();
    assert.equal(
      await page.locator("#providers").evaluate((d) => d.open),
      true,
    );
  },
);

test(
  "new topics restore environment DeepSeek once without changing the source",
  { timeout: 20000 },
  async (t) => {
    const { url } = await mockChatServer(t, "", [], undefined, "mock-key");
    const browser = await chromium.launch({
      executablePath: process.env.CHROME,
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.goto(url);
    await page.waitForFunction(() => current()?.members.includes("DeepSeek"));
    assert.equal(await page.evaluate(() => snapshot.api.DeepSeek.daily), 0);
    await page.evaluate(() =>
      act("configure", {
        members: ["Grok"],
        profiles: current().profiles,
        memory: "only here",
        asDefault: false,
      }),
    );
    await page.waitForFunction(() => current().members.length === 1);
    const source = await page.evaluate(() => current().id);
    for (let i = 0; i < 2; i++) {
      const previous = await page.evaluate(() => current().id);
      await page.click("#new");
      await page.waitForFunction((old) => current().id !== old, previous);
      assert.deepEqual(await page.evaluate(() => current().members), [
        "Grok",
        "DeepSeek",
      ]);
      assert.equal(await page.evaluate(() => current().memory), "");
    }
    assert.deepEqual(
      await page.evaluate(
        (id) => rooms.find((r) => r.id === id).members,
        source,
      ),
      ["Grok"],
    );
    await page.click("#api");
    assert.equal(await page.locator("#apiForm [name=daily]").inputValue(), "0");
  },
);
test(
  "new topics inherit selected API members without adding unselected or removed providers",
  { timeout: 20000 },
  async (t) => {
    const { url } = await mockChatServer(t, "", ["Codex", "Grok", "Gemini"]);
    const browser = await chromium.launch({
      executablePath: process.env.CHROME,
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.goto(url);
    await page.waitForSelector(".welcomeSetup");
    await page.evaluate(async () => {
      for (const name of ["LocalA", "LocalB"])
        await manageApi({
          action: "add",
          name,
          base: "http://127.0.0.1:11434/v1",
          model: "demo",
          key: "",
          role: "普通",
          daily: 30,
          context: 6000,
        });
    });
    await page.waitForFunction(
      () => snapshot.api?.LocalA && snapshot.api?.LocalB,
    );
    await page.evaluate(() =>
      act("configure", {
        members: ["LocalA"],
        profiles: current().profiles,
        memory: "私密记忆",
        asDefault: false,
      }),
    );
    await page.waitForFunction(() => current().members.includes("LocalA"));
    await page.click("#api");
    await page.getByLabel("LocalA 每日上限").fill("100");
    await page
      .locator(".account")
      .filter({ hasText: "LocalA" })
      .getByText("保存上限")
      .click();
    await page.waitForFunction(() => snapshot.api.LocalA.daily === 100);
    assert.equal(await page.evaluate(() => snapshot.api.LocalB.daily), 30);
    await page.click("#providers .close");
    const original = await page.evaluate(() => current().id);
    await page.click("#new");
    await page.waitForFunction(
      (old) => current()?.id && current().id !== old,
      original,
    );
    assert.deepEqual(await page.evaluate(() => current().members), ["LocalA"]);
    assert.equal(await page.evaluate(() => current().memory), "");
    await page.reload();
    await page.waitForFunction(() => current()?.members.includes("LocalA"));
    await page.evaluate(() => manageApi({ action: "remove", name: "LocalA" }));
    await page.waitForFunction(
      () => !snapshot.api?.LocalA && !current().members.length,
    );
    const second = await page.evaluate(() => current().id);
    await page.click("#new");
    await page.waitForFunction(
      (old) => current()?.id && current().id !== old,
      second,
    );
    assert.deepEqual(await page.evaluate(() => current().members), []);
    assert.ok(await page.evaluate(() => !!snapshot.api?.LocalB));
  },
);

test(
  "parallel CLI image delivery, reattach and mention filter",
  { timeout: 20000 },
  async (t) => {
    const { url } = await mockChatServer(t);
    const browser = await chromium.launch({
      executablePath: process.env.CHROME,
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(6000);
    await page.goto(url);
    await page.waitForSelector("#ideas");
    await page.evaluate(() => {
      window.seenStages = [];
      events.addEventListener("stages", (e) =>
        window.seenStages.push(...Object.values(JSON.parse(e.data).stages)),
      );
    });
    await page.setInputFiles("#photoFile", "web/fish.jpg");
    await page.waitForSelector("#photoMode:enabled");
    await page.selectOption("#budget", "group");
    assert.match(await page.innerText("#photoHint"), /并发收图/);
    await page.click("#send");
    await page.getByText("Gemini saw image").waitFor();
    await page.getByText("Grok saw image").waitFor();
    await page.getByText("first reply").waitFor();
    const seen = await page.evaluate(() => window.seenStages);
    for (const stage of ["连接中", "正在看图", "正在输入"])
      assert.ok(seen.includes(stage), stage);
    await page.getByText("重新附图").click();
    await page.waitForSelector("#photoMode:enabled");
    await page.fill("form textarea", "@Grok 看看");
    assert.deepEqual(
      await page.evaluate(() => readersFor(photoDrafts.get(id))),
      ["Grok"],
    );
    await page.click("#removePhoto");
  },
);
// No developer credentials or live vendor requests in CI.
test(
  "desktop chat, persona, memory, guest, token usage and local-only access",
  { timeout: 45000 },
  async (t) => {
    const { url } = await mockChatServer(t);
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
    assert.ok(await page.isChecked("#chatWeb"));
    const preparing = page.waitForResponse(
      (res) =>
        res.url().endsWith("/action") &&
        res.request().postDataJSON()?.action === "prepareText",
    );
    await page.fill("form textarea", "claude");
    const prepared = await preparing;
    assert.ok(prepared.ok());
    const prepareData = prepared.request().postDataJSON();
    assert.deepEqual(Object.keys(prepareData).sort(), [
      "action",
      "id",
      "members",
      "observed",
    ]);
    assert.ok(
      prepareData.members.length &&
        !JSON.stringify(prepareData).includes("claude"),
    );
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
    await page.click("#preferences");
    await page.selectOption("#sendShortcut", "modifier");
    await page.click("#preferencesPanel .close");
    await page.selectOption("#budget", "0");
    await page.fill("form textarea", "second");
    await page.keyboard.press("Enter");
    assert.equal(await page.inputValue("form textarea"), "second\n");
    await page.keyboard.press("Control+Enter");
    await page.getByText("second", { exact: true }).waitFor();
    await page.click("#preferences");
    await page.selectOption("#sendShortcut", "enter");
    await page.click("#preferencesPanel .close");
    await page.click("#new");
    await page.waitForSelector("#ideas");
    await page.selectOption("#budget", "2");
    await page.fill("form textarea", "<b>hello</b>");
    await page.click("#send");
    await page.getByText("first reply").waitFor();
    assert.equal(await page.locator(".text b").count(), 0);
    const original = await page.locator(".msg").first().elementHandle();
    await page.fill("form textarea", "插话");
    await page.getByText("正在输入", { exact: false }).waitFor();
    await page.fill("form textarea", "");
    await page.getByText("继续", { exact: true }).click();
    await page.getByText("second reply").waitFor();
    assert.ok(await original.evaluate((node) => node.isConnected));
    assert.ok(await page.isChecked("#chatWeb"));
    assert.equal(
      await page.evaluate(() => current().posts.at(-1).evidence.used),
      false,
    );
    await page.click("#usage");
    await page.click('[data-range="room"]');
    await page.waitForFunction(
      () =>
        document.querySelector(".usageSummary strong")?.textContent === "139",
    );
    assert.match(await page.innerText("#usageBody"), /mock-grok/);
    assert.match(await page.innerText("#usageBody"), /mock-codex/);
    assert.match(await page.innerText("#usageBody"), /缓存读取 30/);
    await page.click("#usagePanel .close");
    await page.click("#preferences");
    await page.uncheck("#chatWeb");
    await page.click("#preferencesPanel .close");
    await page.reload();
    await page.getByText("本轮结束").waitFor();
    await page.click("#new");
    await page.waitForSelector("#ideas");
    await page.selectOption("#budget", "2");
    assert.equal(await page.isChecked("#chatWeb"), false);
    await page.click("[data-name=Grok]");
    await page.keyboard.type("test");
    await page.click("#send");
    await page.getByText("second reply").waitFor();
    assert.equal(
      await page.evaluate(() => current().posts.at(-1).evidence),
      undefined,
    );
    await page.getByText("暂停", { exact: true }).click();
    await page.getByText("已暂停", { exact: true }).waitFor();
    await page.click("#manage");
    await page.fill("#historySearch", "second reply");
    assert.ok(await page.locator(".historyRow input:disabled").count());
    await page.click("#historyManager .close");
    page.once("dialog", (d) => d.accept());
    await page.click("#more");
    await page.click("#delete");
    await page.getByText("first reply").waitFor();
    await page.click("#preferences");
    await page.click("#settings");
    await page.click("[data-member=Gemini] summary b");
    const sample = page.locator("[data-member=Gemini] .voiceSample");
    assert.match(await sample.innerText(), /八个人/);
    await sample.locator("button").click();
    assert.match(await sample.innerText(), /放大/);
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
    assert.match(await sample.innerText(), /吃啥/);
    await page.fill("[data-member=Gemini] textarea", "只说方言");
    await page.fill("#memory", "记得掌柜");
    await page.check("#asDefault");
    await page.click("#apply");
    await page.getByText("@小星", { exact: true }).first().waitFor();
    await page.click("#new");
    await page.waitForSelector("#ideas");
    await page.click("#preferences");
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
    await page.getByText("记住", { exact: true }).last().click();
    await page.click("#rememberHere");
    await page.getByText("群设置已保存").waitFor();
    await page.click("#preferences");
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
    assert.equal(await page.locator("#mobile, #phone").count(), 0);
    for (const path of ["/pair", "/mobile"]) {
      assert.equal(
        (
          await page.request.post(url + path, {
            headers: { Origin: url },
            data: {},
          })
        ).status(),
        404,
      );
    }
    await page.click("#new");
    await page.waitForSelector("#ideas");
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
    await page.click("#usage");
    await page.click('[data-range="room"]');
    await page.waitForFunction(() =>
      document.querySelector("#usageBody")?.textContent.includes("kimi-test"),
    );
    assert.match(await page.innerText("#usageBody"), /55/);
    await page.click("#usagePanel .close");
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
    for (const name of ["临时一", "临时二", "保留"]) {
      await page.click("#more");
      await page.click("#rename");
      await page.fill("#roomName", name);
      await page.click("#saveName");
      await page.locator("nav .active", { hasText: name }).waitFor();
      if (name !== "保留") await page.click("#new");
    }
    for (const event of ["paste", "drop"]) {
      await page.evaluate((type) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 32;
        canvas.getContext("2d").fillRect(0, 0, 16, 16);
        const png = Uint8Array.from(
          atob(canvas.toDataURL().split(",")[1]),
          (c) => c.charCodeAt(0),
        );
        const data = new DataTransfer();
        data.items.add(new File([png], "example.png", { type: "image/png" }));
        input.dispatchEvent(
          type === "paste"
            ? new ClipboardEvent(type, {
                clipboardData: data,
                bubbles: true,
                cancelable: true,
              })
            : new DragEvent(type, {
                dataTransfer: data,
                bubbles: true,
                cancelable: true,
              }),
        );
      }, event);
      await page.waitForSelector("#photoMode:enabled");
      assert.match(
        await page.getAttribute("#photoThumb", "src"),
        /^data:image\/jpeg/,
      );
      await page.click("#removePhoto");
    }
    assert.equal(await page.inputValue("form textarea"), "");
    await page.evaluate(() => document.querySelector("form").requestSubmit());
    assert.equal(await page.evaluate(() => current().posts.length), 0);
    await page.locator("nav button", { hasText: "临时一" }).click();
    await page.click("#more");
    await page.click("#pinRoom");
    await page
      .locator("nav button:first-child.pinned", { hasText: "临时一" })
      .waitFor();
    await page.locator("nav button", { hasText: "保留" }).click();
    await page.click("#manage");
    await page.fill("#historySearch", "临时");
    await page.check("#historyAll");
    await page.click("#historyArchive");
    await page.waitForSelector("nav button:nth-child(2)", {
      state: "detached",
    });
    await page.reload();
    await page.click("#archives");
    assert.equal(await page.locator(".historyRow").count(), 2);
    await page.check("#historyAll");
    await page.click("#historyArchive");
    await page
      .locator("nav button:first-child.pinned", { hasText: "临时一" })
      .waitFor();
    await page.click("nav button:first-child");
    await page.click("#more");
    await page.click("#archiveRoom");
    await page.waitForSelector("#archives");
    await page.click("#archives");
    await page.click(".historyRow button");
    await page.locator("#title", { hasText: "已归档" }).waitFor();
    await page.click("#more");
    await page.click("#archiveRoom");
    await page.waitForSelector("nav button.pinned");
    await page.locator("nav button", { hasText: "保留" }).click();
    await page.setInputFiles("#photoFile", "web/fish.jpg");
    await page.waitForSelector("#photoMode:enabled");
    await page.selectOption("#budget", "0");
    await page.click("#send");
    await page.waitForSelector(".postPhoto");
    const photoUrl = await page.getAttribute(".postPhoto", "src");
    await page.waitForFunction(
      () => document.querySelector(".postPhoto")?.naturalWidth === 1024,
    );
    await page.click(".postPhoto");
    await page.click("#photoViewer .close");
    const conflict = await page.evaluate(async () => {
      const items = rooms.map(({ id, updated }) => ({ id, updated }));
      items[2].updated--;
      return (
        await fetch("/action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "deleteMany", items }),
        })
      ).status;
    });
    assert.equal(conflict, 409);
    await page.reload();
    await page.waitForSelector("nav button:nth-child(3)");
    await page.fill("form textarea", "保留草稿");
    await page.click("#manage");
    await page.check("#historyAll");
    await page.fill("#historySearch", "临时");
    assert.ok(await page.isDisabled("#historyDelete"));
    await page.check("#historyAll");
    assert.equal(await page.innerText("#historySelected"), "已选 2 项");
    page.once("dialog", (d) => d.dismiss());
    await page.click("#historyDelete");
    assert.equal(await page.locator("nav button").count(), 3);
    page.once("dialog", (d) => d.accept());
    await page.click("#historyDelete");
    await page.waitForSelector("nav button:nth-child(2)", {
      state: "detached",
    });
    assert.equal(await page.inputValue("form textarea"), "保留草稿");
    await page.click("#manage");
    await page.check("#historyAll");
    let warning = "";
    page.once("dialog", (d) => {
      warning = d.message();
      return d.accept();
    });
    await page.click("#historyDelete");
    await page.locator("nav .active", { hasText: "新话题" }).waitFor();
    assert.match(warning, /草稿/);
    assert.equal(
      await page.evaluate(async (url) => (await fetch(url)).status, photoUrl),
      404,
    );
    await page.reload();
    await page.getByText("先请一位 AI 入座吧").waitFor();
    assert.equal(await page.locator("nav button").count(), 1);
    await page.click("#ideas button");
    await page.fill("#apiForm [name=name]", "Demo");
    await page.fill("#apiForm [name=base]", "http://127.0.0.1:11434/v1");
    await page.fill("#apiForm [name=model]", "test");
    await page.click("#addApi");
    await page.waitForSelector("[data-member=Demo]");
    await page.click("#apply");
    await page.waitForSelector("[data-name=Demo]");
    await page.getByText("来，开桌聊聊").waitFor();
    await page.evaluate(() => {
      const room = {
        ...current(),
        id: "history",
        posts: Array.from({ length: 250 }, (_, i) => ({
          who: "你",
          text: String(i),
          time: Date.now(),
        })),
      };
      room.posts[0].text = "第一句。第二句不在引用里。";
      room.posts[249].quote = 0;
      rooms.push(room);
      select(room.id);
    });
    assert.equal(await page.locator(".msg").count(), 100);
    await page.getByText("加载更早的消息").click();
    assert.equal(await page.locator(".msg").count(), 200);
    assert.equal(await page.innerText(".excerpt"), "你 · 第一句。…");
    await page.click(".excerpt");
    assert.equal(
      await page.locator(".msg .text").first().textContent(),
      "第一句。第二句不在引用里。",
    );
    await page.evaluate(() => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(["draft"], "demo.md"));
      document.dispatchEvent(new DragEvent("drop", { dataTransfer }));
    });
    await page.waitForSelector("#bookEditor .ProseMirror");
    assert.equal(await page.innerText("#bookEditor .ProseMirror"), "draft");
    await page.waitForFunction(
      () => document.querySelector("#saveBook").textContent === "已保存",
    );
    server.stdin.end();
    assert.equal((await closed)[0], 0);
  },
);
test(
  "HD image can go out before OCR, late text stays out of the composer",
  { timeout: 20000 },
  async (t) => {
    const { url } = await mockChatServer(t);
    const browser = await chromium.launch({
      executablePath: process.env.CHROME,
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(6000);
    await page.goto(url);
    await page.waitForSelector("#ideas");
    await page.selectOption("#budget", "group");
    const gate = Promise.withResolvers();
    await page.route("**/ocr", async (route) => {
      await gate.promise;
      await route.fulfill({ body: "old OCR" });
    });
    await page.evaluate(() => {
      snapshot.canOCR = true;
      const c = document.createElement("canvas");
      c.width = 2400;
      c.height = 900;
      c.toBlob((blob) =>
        attachPhoto(new File([blob], "test.png", { type: "image/png" })),
      );
    });
    await page.waitForFunction(
      () => document.querySelector("#photoThumb").naturalWidth === 1280,
    );
    assert.match(await page.innerText("#photoHint"), /正在识字/);
    await page.check("#highQuality");
    await page.waitForFunction(
      () => document.querySelector("#photoThumb").naturalWidth === 2048,
    );
    await page.selectOption("#photoMode", "text");
    await page.click("#send");
    assert.match(await page.innerText("#photoHint"), /识别完成后/);
    await page.selectOption("#photoMode", "auto");
    await page.click("#send");
    await page.getByText("Grok saw image").waitFor();
    const response = page.waitForResponse("**/ocr");
    gate.resolve();
    await (await response).finished();
    assert.ok(await page.isHidden("#photoTray"));
    assert.equal(await page.inputValue("#photoText"), "");
  },
);

test(
  "direct conversation locks the recipient, preserves its own settings and renders a search receipt",
  { timeout: 20000 },
  async (t) => {
    const { url } = await mockChatServer(t);
    const browser = await chromium.launch({
      executablePath: process.env.CHROME,
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(6000);
    await page.goto(url);
    await page.waitForSelector("#ideas");
    await page.fill("form textarea", "群聊草稿");
    const original = await page.evaluate(() => id);
    await page.click("#more");
    await page.click("#direct");
    await page.click('#directList [data-who="Grok"]');
    const side = await privateFrame(page);
    assert.equal(await page.evaluate(() => id), original);
    assert.ok(await page.isVisible("#modes"));
    await side.waitForFunction(() => current()?.direct === "Grok");
    assert.ok(await side.isHidden("#budget"));
    assert.ok(await side.isHidden("#modes"));
    await side.fill("form textarea", "@Gemini check this");
    await side.click("#send");
    await side.getByText("second reply", { exact: true }).waitFor();
    assert.deepEqual(
      await side.evaluate(() => current().posts.map((p) => p.who)),
      ["你", "Grok"],
    );
    await side.getByText(/网页搜 X · 完成 1 次/).waitFor();
    await side.click("#chatSettings");
    await side.uncheck("#chatWeb");
    await side.click("#preferencesPanel .close");
    await side.click("#chatSettings");
    await side.click("#settings");
    assert.equal(await side.locator("#cards details:visible").count(), 1);
    assert.ok(
      await side.isDisabled("#cards details:visible input[type=checkbox]"),
    );
    await side.click("#panel .close");
    await side.fill("form textarea", "私聊草稿");
    await side.click("#closeDirect");
    await page.waitForSelector("#privatePanel", { state: "hidden" });
    assert.equal(await page.inputValue("form textarea"), "群聊草稿");
    await page.click('#people [aria-label="和 Grok 私聊"]');
    await page.waitForSelector("#privatePanel");
    assert.equal(await side.inputValue("form textarea"), "私聊草稿");
    assert.ok(!(await side.isChecked("#chatWeb")));
    assert.equal(
      await page.evaluate(() => rooms.filter((r) => r.direct).length),
      1,
    );
    await page.click('#people [aria-label="和 Codex 私聊"]');
    await side.waitForFunction(() => current()?.direct === "Codex");
    assert.equal(await side.inputValue("form textarea"), "");
    await page.click('#people [aria-label="和 Grok 私聊"]');
    await side.waitForFunction(() => current()?.direct === "Grok");
    assert.equal(await side.inputValue("form textarea"), "私聊草稿");
    await page.keyboard.press("Escape");
    await page.waitForSelector("#privatePanel", { state: "hidden" });
    assert.ok(await page.isChecked("#chatWeb"));
  },
);

test(
  "avatar paste stays local, can be cropped, persisted and removed",
  { timeout: 20000 },
  async (t) => {
    const { url } = await mockChatServer(t);
    const browser = await chromium.launch({
      executablePath: process.env.CHROME,
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(6000);
    await page.goto(url);
    await page.waitForSelector("#ideas");
    const requests = [];
    page.on("request", (r) => {
      if (r.method() === "POST") requests.push(r.url());
    });
    assert.equal(await page.locator("aside #self").count(), 0);
    await page.click("#preferences");
    await page.selectOption("#sendShortcut", "modifier");
    assert.equal(
      await page.evaluate(() => localStorage.getItem("pub.shortcut")),
      "modifier",
    );
    await page.selectOption("#sendShortcut", "enter");
    await page.click("#self");
    assert.ok(await page.isHidden("#preferencesPanel"));
    await page.evaluate(async () => {
      const c = document.createElement("canvas");
      c.width = 400;
      c.height = 200;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#00ff00";
      ctx.fillRect(0, 0, 200, 200);
      const data = new DataTransfer();
      data.items.add(
        new File([await new Promise((r) => c.toBlob(r))], "test.png", {
          type: "image/png",
        }),
      );
      document.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await page.waitForSelector("#avatarCrop");
    await page.locator("#avatarX").press("Home");
    await page.click("#saveAvatar");
    await page.reload();
    await page.waitForSelector("#ideas");
    assert.deepEqual(requests, []);
    assert.equal(
      await page.evaluate(async () => {
        const img = new Image();
        img.src = localStorage.getItem("pub.myAvatar.1");
        await img.decode();
        return [
          img.width,
          img.height,
          document.querySelector("#self i").textContent,
        ].join();
      }),
      "256,256,",
    );
    await page.selectOption("#budget", "0");
    await page.fill("form textarea", "memo");
    await page.click("#send");
    await page.waitForSelector(".msg .myPortrait");
    assert.ok(await page.isHidden("#photoTray"));
    await page.click(".msg .myPortrait");
    await page.setInputFiles("#avatarFile", "web/fish.jpg");
    await page.waitForSelector("#avatarCrop");
    await page.click("#clearAvatar");
    await page.click("#saveAvatar");
    assert.equal(await page.innerText(".msg .myPortrait"), "我");
    assert.equal(
      await page.evaluate(() => localStorage.getItem("pub.myAvatar.1")),
      null,
    );
    assert.equal(
      await page.evaluate(() => {
        const avatar = portrait("DeepSeek", "大肥鱼");
        document.body.append(avatar);
        return (
          getComputedStyle(avatar).backgroundImage.includes("fish.jpg") &&
          avatar.offsetWidth === avatar.offsetHeight
        );
      }),
      true,
    );
  },
);

test("three-day starters rotate without making requests or overwriting drafts", async (t) => {
  const { url } = await mockChatServer(t);
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(url);
  await page.waitForSelector("#ideas .lead");
  const lead = page.locator("#ideas .lead");
  const original = await lead.innerText();
  await page.evaluate(() => {
    const next = topicPeriod() + 1;
    window.topicPeriod = () => next;
    refreshIdeas();
  });
  assert.notEqual(await lead.innerText(), original);
  await lead.click();
  const draft = await page.inputValue("form textarea");
  assert.match(draft, /^@/);
  await page.click("#ideas .shuffle");
  await lead.click();
  assert.equal(await page.inputValue("form textarea"), draft);
  assert.equal(await page.evaluate(() => current().posts.length), 0);
  const request = page.waitForRequest(
    (q) => q.url().endsWith("/action") && q.postDataJSON().action === "send",
  );
  await page.click("#send");
  assert.equal((await request).postDataJSON().opening, true);
});

test("settings exposes member management, role presets and per-chat tools", async (t) => {
  const { url } = await mockChatServer(t);
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(url);
  await page.waitForSelector("#ideas");
  await page.click("#preferences");
  assert.ok(await page.isDisabled("#privateTools"));
  await page.click("#chooseGemini");
  assert.equal(
    await page.inputValue("#geminiRows [name=chat]"),
    "gemini-helium-low",
  );
  for (const key of ["edit", "round", "solutions", "blind", "tools"])
    assert.equal(
      await page.inputValue("#geminiRows [name=" + key + "]"),
      "gemini-4-neon-low",
    );
  await page.selectOption("#geminiRows [name=edit]", "gemini-4-neon-medium");
  await page.click("#saveGemini");
  await page.waitForFunction(
    () => snapshot.geminiModels.edit === "gemini-4-neon-medium",
  );
  await page.reload();
  await page.waitForSelector("#ideas");
  await page.click("#preferences");
  await page.click("#chooseGemini");
  assert.equal(
    await page.inputValue("#geminiRows [name=edit]"),
    "gemini-4-neon-medium",
  );
  assert.equal(
    await page.inputValue("#geminiRows [name=chat]"),
    "gemini-helium-low",
  );
  await page.click("#geminiPanel .close");
  await page.click("#preferences");
  await page.click('[data-open="api"]');
  const roles = await page
    .locator("#apiForm [name=role] option")
    .allTextContents();
  for (const name of ["Claude", "Kimi", "Qwen", "GLM", "豆姐"])
    assert.ok(roles.includes(name));
  await page.click("#providers .close");
  await page.click('#people [aria-label="和 Grok 私聊"]');
  const side = await privateFrame(page);
  await side.waitForFunction(() => current()?.direct === "Grok");
  assert.equal(await page.locator("#panel:visible").count(), 0);
  await page.click("#new");
  await page.waitForSelector("#budget");
  // Exercise the desktop-only paths with a simulated capability snapshot, no real grants.
  await page.evaluate(() => {
    const update = events.onmessage;
    events.onmessage = (e) => {
      const data = JSON.parse(e.data);
      data.local = true;
      for (const r of data.rooms)
        if (r.direct) r.permissions = { rules: {}, mcp: [] };
      update({ data: JSON.stringify(data) });
    };
    snapshot.local = true;
  });
  await page.click("#preferences");
  await page.click("#privateTools");
  await page.click('#directList [data-who="Codex"]');
  await side.waitForSelector("#permissions");
  assert.match(await side.innerText("#policyInfo"), /Codex/);
  assert.equal(await side.locator("#ruleList select").count(), 6);
  await side.click("#permissions .close");
  await side.click("#chatSettings");
  await side.click("#privateTools");
  await side.waitForSelector("#permissions");
  assert.equal(await side.evaluate(() => current().posts.length), 0);
});

test("adding an API from private chat leaves the recipient alone and removal retires its permissions", async (t) => {
  const key = "test-window";
  const { url } = await mockChatServer(t, key);
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  t.after(() => browser.close());
  const page = await browser.newPage({
    extraHTTPHeaders: { "X-Agent-Pub-Window": key },
  });
  page.setDefaultTimeout(5000);
  await page.goto(url);
  await page.waitForSelector("#ideas");
  await page.click('#people [aria-label="和 Grok 私聊"]');
  const side = await privateFrame(page);
  await side.waitForFunction(() => current()?.direct === "Grok");
  async function add() {
    await side.click("#chatSettings");
    await side.click('[data-open="api"]');
    await side.fill("#apiForm [name=name]", "LocalTest");
    await side.fill("#apiForm [name=base]", "http://127.0.0.1:11434/v1");
    await side.fill("#apiForm [name=model]", "demo");
    await side.click("#addApi");
    await side
      .locator("#accounts")
      .getByText(/LocalTest/)
      .waitFor();
    await side.click("#providers .close");
  }
  await add();
  assert.ok(await side.isHidden("#panel"));
  assert.deepEqual(await side.evaluate(() => current().members), ["Grok"]);
  await page.click("#more");
  await page.click("#direct");
  await page.click('[data-who="LocalTest"]');
  await side.waitForFunction(() => current()?.direct === "LocalTest");
  if (process.platform === "darwin") {
    await side.click("#chatSettings");
    await side.click("#privateTools");
    await side.selectOption('[data-rule="page"]', "ask");
    await side.click("#saveRules");
    await side.waitForFunction(
      () => current().permissions?.rules.page === "ask",
    );
  }
  await side.click("#chatSettings");
  await side.click('[data-open="api"]');
  page.once("dialog", (d) => d.accept());
  await side.getByText("移除", { exact: true }).click();
  await side.waitForFunction(() => !current().members.length);
  await side.click("#providers .close");
  await add();
  await page.reload();
  await page.waitForSelector("nav .active");
  await page
    .locator("nav button")
    .filter({ hasText: "私聊 · LocalTest" })
    .click();
  const restored = await privateFrame(page);
  assert.ok(await restored.isDisabled("#send"));
  await restored.click("#chatSettings");
  assert.ok(await restored.isDisabled("#privateTools"));
  assert.equal(await restored.evaluate(() => !!current().permissions), false);
});

async function privateFrame(page) {
  const frame = await (
    await page.waitForSelector("#privatePanel")
  ).contentFrame();
  await frame.waitForSelector("#closeDirect");
  return frame;
}
test("context menu targets an inactive room and leaves the current draft alone", async (t) => {
  const { url } = await mockChatServer(t);
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  await page.goto(url);
  await page.waitForSelector("#ideas");
  await page.click("#new");
  const other = page.locator("nav button:not(.active)").first();
  await other.waitFor();
  await page.fill("form textarea", "草稿");
  await other.click({ button: "right" });
  await page.locator("#roomMenu").getByText("重命名").click();
  await page.fill("#roomName", "另一个话题");
  await page.press("#roomName", "Enter");
  await page.getByText("另一个话题", { exact: true }).waitFor();
  await other.click({ button: "right" });
  await page.locator("#roomMenu").getByText("置顶").click();
  await page.waitForSelector("nav button.pinned");
  await other.click({ button: "right" });
  await page.locator("#roomMenu").getByText("归档").click();
  await page.waitForSelector("#archives");
  assert.equal(await page.inputValue("form textarea"), "草稿");
  assert.equal(await page.innerText("#title"), "新话题");
});

test(
  "Codex sees only the linked group's latest text, never shares private replies back",
  { timeout: 25000 },
  async (t) => {
    const { url, prompts } = await mockChatServer(t);
    const b = await chromium.launch({ executablePath: process.env.CHROME });
    t.after(() => b.close());
    const page = await b.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(url);
    await page.waitForSelector("#ideas");
    const send = async (view, text, budget) => {
      if (budget !== undefined) await view.selectOption("#budget", budget);
      await view.fill("form textarea", text);
      await view.click("#send");
      await view.waitForFunction(
        (s) =>
          current().posts.some((p) => p.text === s) &&
          current().phase === "idle",
        text,
      );
    };
    const open = async () => {
      await page.click('#people [aria-label="和 Codex 私聊"]');
      const side = await privateFrame(page);
      const source = await page.evaluate(() => id);
      await side.waitForFunction(
        (key) => current()?.sourceGroup === key,
        source,
      );
      return side;
    };
    await send(page, "group-orange", "0");
    const side = await open();
    const first = await side.evaluate(() => id);
    assert.match(await side.innerText("#hint"), /group-orange/);
    await send(side, "secret-mango");
    assert.match(prompts().at(-1), /group-orange/);
    await send(page, "@Codex group-lime", "1");
    assert.doesNotMatch(prompts().at(-1), /secret-mango/);
    await send(side, "what changed?");
    assert.match(prompts().at(-1), /group-lime/);
    assert.match(prompts().at(-1), /secret-mango/);
    await page.click("#new");
    await page.waitForSelector("#ideas");
    await send(page, "group-apple", "0");
    await open();
    assert.notEqual(await side.evaluate(() => id), first);
    await send(side, "question-two");
    assert.match(prompts().at(-1), /group-apple/);
    assert.doesNotMatch(
      prompts().at(-1),
      /secret-mango|group-lime|group-orange/,
    );
    await side.click("#closeDirect");
    await page.click("#more");
    await page.click("#direct");
    await page.uncheck("#linkGroup");
    await page.click('#directList [data-who="Codex"]');
    await side.waitForFunction(() => current()?.sourceGroup === "");
    await send(side, "independent-chat");
    assert.doesNotMatch(
      prompts().at(-1),
      /group-apple|question-two|secret-mango/,
    );
  },
);

test("my messages align right and navigation crosses history pages without losing drafts", async (t) => {
  const { url } = await mockChatServer(t);
  const b = await chromium.launch({ executablePath: process.env.CHROME });
  t.after(() => b.close());
  const page = await b.newPage({ viewport: { width: 1150, height: 735 } });
  page.setDefaultTimeout(5000);
  await page.goto(url);
  await page.waitForSelector("#ideas");
  assert.ok(await page.isHidden("#jumpMine"));
  await page.click('#people [aria-label="和 Codex 私聊"]');
  const side = await privateFrame(page);
  await side.waitForFunction(() => current()?.direct === "Codex");
  for (const view of [page, side]) {
    await view.evaluate(() => {
      current().posts = Array.from({ length: 250 }, (_, i) => ({
        who: i === 0 || i === 100 ? "你" : "Codex",
        text: "消息" + i,
        time: Date.now(),
      }));
      signature = "";
      firstPost = 150;
      render();
    });
    await view.fill("form > textarea", "没发的草稿");
    assert.equal(await view.locator(".msg").count(), 100);
    await view.click("#jumpMine");
    const geometry = await view.evaluate(() => {
      const mine = document.querySelector(".mine .text"),
        other = document.querySelector(".msg:not(.mine) .text");
      const s = document.querySelector("section");
      const a = mine.getBoundingClientRect(),
        b = other.getBoundingClientRect(),
        box = s.getBoundingClientRect();
      return [
        mine.textContent,
        a.left > b.right,
        a.top >= box.top && a.bottom <= box.bottom,
        getComputedStyle(mine).backgroundColor !==
          getComputedStyle(other).backgroundColor,
        s.scrollWidth <= s.clientWidth,
      ];
    });
    assert.deepEqual(geometry, ["消息100", true, true, true, true]);
    await view.locator("form > textarea").press("Control+j");
    assert.equal(
      await view.locator(".mine .text").first().textContent(),
      "消息0",
    );
    await view.evaluate(() => {
      current().posts.push({
        who: "Codex",
        text: "后续回复",
        time: Date.now(),
      });
      render();
    });
    assert.ok(
      await view.evaluate(
        () => document.querySelector("section").scrollTop < 100,
      ),
    );
    await view.click("#latest");
    assert.ok(
      await view.evaluate(() => {
        const s = document.querySelector("section");
        return s.scrollHeight - s.clientHeight - s.scrollTop < 2;
      }),
    );
    assert.equal(await view.inputValue("form > textarea"), "没发的草稿");
  }
  await side.click("#closeDirect");
  await page.click("#new");
  await page.waitForSelector("#ideas");
  assert.ok(await page.isHidden("#jumpMine"));
});
test(
  "apartment mirrors replies, preserves drafts and routes all five private chats without sending",
  {
    timeout: 90000,
  },
  async (t) => {
    const { url, prompts } = await mockChatServer(
      t,
      "",
      [],
      process.env.PUB_TEST_APARTMENT,
    );
    const browser = await chromium.launch({
      executablePath: process.env.CHROME,
      args:
        process.platform === "darwin"
          ? ["--enable-gpu", "--use-angle=metal"]
          : ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    });
    t.after(() => browser.close());
    const page = await browser.newPage({
      viewport: { width: 1240, height: 850 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") console.log(m.text().slice(0, 255));
    });
    await page.goto(url);
    await page.click("#apartmentButton");
    const room = await (
      await page.waitForSelector("#apartmentDock iframe")
    ).contentFrame();
    await page.waitForSelector("#apartmentLoad", {
      state: "hidden",
      timeout: 45000,
    });
    assert.equal(
      await room.evaluate(() => {
        try {
          return parent.document.title;
        } catch {
          return "isolated";
        }
      }),
      "isolated",
    );
    // The replay can interrupt a walk, but may not issue chat requests,
    // lose a stair reservation, advance while paused or replace the route.
    const replay = await room.evaluate(() => {
      const before = people.map((p) => [p.pos.clone(), p.route, p.dest]);
      const stairs = stairsOwner;
      playShow("plane");
      tick(3.85);
      const airborne = plane.visible;
      pause(true);
      const at = time;
      tick(2);
      const frozen = time === at;
      pause(false);
      tick(2.25);
      const landed = plane.visible && nose.distanceTo(rim) < 0.001;
      tick(5.25);
      const swimming = calf.visible;
      $("show").click();
      const restored =
        !show &&
        !flight &&
        stairsOwner === stairs &&
        people.every(
          (p, i) =>
            p.pos.equals(before[i][0]) &&
            p.route === before[i][1] &&
            p.dest === before[i][2],
        );
      return { airborne, frozen, landed, swimming, restored };
    });
    assert.deepEqual(replay, {
      airborne: true,
      frozen: true,
      landed: true,
      swimming: true,
      restored: true,
    });
    const scenes = await room.evaluate(() => {
      const seen = [];
      const before = people.map((p) => p.pos.clone());
      for (let i = 0; i < 5; i++) {
        $(i ? "nextPlay" : "show").click();
        seen.push(show.key);
        tick(2.34);
      }
      $("show").click();
      const restored = people.every(
        (p, i) => p.body.visible && p.pos.equals(before[i]),
      );
      playShow("cookie");
      tick(1.78);
      const awake = people[2].wideEyes.value === 1 && people[2].mood.y === 0;
      tick(0.56);
      const stars = people[2].mood.y;
      tick(4.42);
      const wink = people[2].mood.x;
      $("show").click();
      return {
        seen: seen.sort(),
        restored,
        awake,
        stars,
        wink,
        relaxed: people[2].wideEyes.value === 0,
      };
    });
    assert.deepEqual(scenes, {
      seen: ["bedtime", "cookie", "petals", "spark", "tea"],
      restored: true,
      awake: true,
      stars: 1,
      wink: 1,
      relaxed: true,
    });
    await page.selectOption("#budget", "1");
    await page.fill("form textarea", "@Codex hello from group");
    await page.click("#send");
    await page.waitForFunction(() =>
      current().posts.some((p) => p.who === "Codex"),
    );
    await room.waitForFunction(() => people[0].reaction?.talking);
    assert.equal(await room.evaluate(() => people[0].reaction.zone), "reply");
    assert.equal(prompts().length, 1);
    await page.fill("form textarea", "group draft");
    await room.evaluate(() => {
      if (!paused) $("pause").click();
    });
    const poke = async (index = 0) => {
      const xy = await room.evaluate((index) => {
        pause(true);
        choose(people[index], true);
        tick(0.01, true);
        const v = people[index].rig
          .localToWorld(V(0, 0.62, 0.14))
          .project(camera);
        return [((v.x + 1) * innerWidth) / 2, ((1 - v.y) * innerHeight) / 2];
      }, index);
      await room.locator("canvas").click({ position: { x: xy[0], y: xy[1] } });
    };
    await poke();
    const side = await privateFrame(page);
    await side.waitForFunction(() => current()?.direct === "Codex");
    assert.equal(
      await side.evaluate(() => current().sourceGroup),
      await page.evaluate(() => id),
    );
    assert.equal(prompts().length, 1);
    await side.fill("form textarea", "hi privately");
    await side.click("#send");
    await side.waitForFunction(() =>
      current().posts.some((p) => p.who === "Codex"),
    );
    await room.waitForFunction(() => people[0].reaction?.talking);
    await side.click("#closeDirect");
    assert.equal(await page.inputValue("form textarea"), "group draft");
    await poke();
    await page.waitForSelector("#privatePanel");
    assert.equal(
      await page.evaluate(
        () => rooms.filter((r) => r.direct === "Codex").length,
      ),
      1,
    );
    assert.equal(prompts().length, 2);
    await side.click("#closeDirect");
    await poke(1);
    await side.waitForFunction(() => current()?.direct === "Gemini");
    await side.click("#closeDirect");
    await poke(3);
    await side.waitForFunction(() => current()?.direct === "Grok");
    await side.click("#closeDirect");
    await poke(4);
    await room.waitForFunction(() => people[4].line?.includes("还没接入"));
    assert.equal(await page.locator("#privatePanel").isVisible(), false);
    assert.equal(prompts().length, 2);
    await page.evaluate(async () => {
      for (const name of ["DeepSeek", "Claude"])
        await manageApi({
          action: "add",
          name,
          base: "http://127.0.0.1:11434/v1",
          model: "demo",
          key: "",
          role: "普通",
          daily: 30,
          context: 6000,
        });
    });
    await page.waitForFunction(
      () => snapshot.api?.DeepSeek && snapshot.api?.Claude,
    );
    for (const [slot, name] of [
      [2, "DeepSeek"],
      [4, "Claude"],
    ]) {
      await poke(slot);
      await side.waitForFunction((who) => current()?.direct === who, name);
      assert.ok(!(await side.evaluate(() => current().sourceGroup)));
      await side.click("#closeDirect");
    }
    assert.equal(prompts().length, 2);
    assert.equal(await page.inputValue("form textarea"), "group draft");
    const movement = await room.evaluate(() => {
      pause(false);
      const start = people.map((p) => p.pos.clone());
      const moved = new Set();
      let onStairs = false;
      let closest = Infinity;
      for (let i = 0; i < 600; i++) {
        tick(0.1, false, false);
        for (const [n, p] of people.entries()) {
          if (p.pos.distanceTo(start[n]) > 0.6) moved.add(n);
          if (onSteps(p.pos)) onStairs = true;
          for (const q of people)
            if (q !== p) closest = Math.min(closest, p.pos.distanceTo(q.pos));
        }
      }
      return { count: moved.size, onStairs, closest };
    });
    assert.equal(movement.count, 5);
    assert.ok(movement.onStairs);
    assert.ok(movement.closest > 1);
    // Rehearse for ten minutes without drawing frames. Idle scenes must
    // respect walls, stairs and the two-scene exclusion window.
    const ambient = await room.evaluate(() => {
      const events = [];
      let last = null;
      for (let i = 0; i < 3000; i++) {
        tick(0.2, false, false);
        const scene = duet || (flight?.gag && flight);
        if (scene && scene !== last) {
          const key = scene.key ?? "plane";
          const [a, b] = actors(key);
          if (
            show ||
            onSteps(a.pos) ||
            a.pos.y !== b.pos.y ||
            !clear(a.pos, b.pos) ||
            events.slice(-2).includes(key)
          )
            return false;
          events.push(key);
        }
        last = scene;
      }
      return events.length >= 3;
    });
    assert.ok(ambient);
    await page.click("#closeApartment");
    assert.equal(await page.locator("#apartmentDock iframe").count(), 0);
    assert.deepEqual(errors, []);
  },
);

test("briefs open on content, keep private drafts separate and leave actions in view", async (t) => {
  const { url } = await mockChatServer(t);
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 1230, height: 760 },
  });
  page.setDefaultTimeout(5000);
  await page.goto(url);
  await page.getByText("稍后设置").click();
  await page.fill("form textarea", "还没发的草稿");
  for (const mode of ["round", "solutions"]) {
    await page.selectOption("#budget", mode);
    const field = mode === "edit" ? "source" : "goal";
    assert.equal(await page.evaluate(() => document.activeElement.id), field);
    assert.equal(await page.inputValue("#goal"), "");
    assert.ok(await page.isDisabled("#runWork"));
    assert.ok((await page.locator("#" + field).boundingBox()).height > 250);
    assert.equal(await page.isChecked("#researchWeb"), mode === "solutions");
    assert.ok(await page.isHidden(".seat > input"));
    await page.click("#assignRoles");
    assert.ok(await page.isVisible(".seat > input"));
    if (mode !== "edit") {
      await page.click("#useInput");
      assert.equal(await page.inputValue("#goal"), "还没发的草稿");
      await page.fill("#goal", "长".repeat(2001));
      assert.ok(await page.isDisabled("#runWork"));
      await page.click("#moveMaterial");
      assert.equal(await page.inputValue("#source"), "长".repeat(2001));
      assert.equal(await page.inputValue("#goal"), "");
      assert.ok(await page.isEnabled("#runWork"));
    }
    await page.fill("#source", "稿".repeat(30001));
    assert.ok(await page.isDisabled("#runWork"));
    await page.fill("#source", "只给正文");
    assert.ok(await page.isEnabled("#runWork"));
    await page.setViewportSize({ width: 760, height: 540 });
    assert.ok(
      await page.evaluate(() => {
        const box = document.querySelector("#runWork").getBoundingClientRect();
        return (
          box.bottom <= innerHeight && box.right <= innerWidth && box.top >= 0
        );
      }),
    );
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1230, height: 760 });
  }
  assert.equal(await page.inputValue("form textarea"), "还没发的草稿");
});

test("author draft survives reload, snapshots reach only selected readers, reminders require a click", async (t) => {
  const { url, prompts } = await mockChatServer(t);
  const b = await chromium.launch({ executablePath: process.env.CHROME });
  t.after(() => b.close());
  const page = await b.newPage({ viewport: { width: 1300, height: 820 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", async (d) => {
    errors.push(d.message());
    await d.dismiss();
  });
  await page.goto(url);
  await page.waitForSelector("#ideas");
  await page.getByText("稍后设置").click();
  const target = await page.evaluate(() => id);
  await page.click("#new");
  await page.waitForFunction((t) => current()?.id !== t, target);
  assert.equal(await page.locator("#write").count(), 0);
  await page.click("#studyOpen");
  await page.click("#addBook");
  const text = "# 海边\n\n亲笔稿 @Grok\n" + "海浪".repeat(1800) + "END";
  const editor = page.locator("#bookEditor .ProseMirror");
  await editor.waitFor();
  await editor.focus();
  for (const [i, line] of text.split("\n").entries()) {
    if (i) await page.keyboard.press("Enter");
    if (line) await page.keyboard.insertText(line);
  }
  await page.click("#beside");
  const writingPane = await editor.boundingBox();
  const chatPane = await page.locator("main").boundingBox();
  assert.ok(chatPane.width >= 380);
  assert.ok(writingPane.x + writingPane.width <= chatPane.x);
  await page.click("#beside");
  await page.click("#reviewArticle");
  await page.waitForSelector("#brief[open]");
  assert.equal(await page.inputValue("#source"), text);
  assert.equal(await page.inputValue("#goal"), "");
  assert.equal(await page.inputValue("#background"), "");
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => current().posts.length), 0);
  await page.reload();
  await page.waitForSelector("#ideas");
  await page.click("#studyOpen");
  await page.locator(".bookRow").filter({ hasText: "海边" }).click();
  await editor.waitFor();
  assert.match(await editor.textContent(), /亲笔稿/);
  await editor
    .locator("p")
    .last()
    .evaluate((n) => {
      n.parentElement.focus();
      getSelection().collapse(n, n.childNodes.length);
    });
  await page.waitForFunction(() =>
    getSelection().anchorNode?.textContent.endsWith("END"),
  );
  await page.keyboard.insertText("新结尾");
  await page.click("#beside");
  await page.selectOption("#budget", "round");
  assert.equal(await page.inputValue("#source"), "");
  await page.click("#useManuscript");
  await page.locator("#pickRows button").first().click();
  await page.waitForSelector("#bookPicker", { state: "hidden" });
  assert.equal(await page.inputValue("#source"), text + "新结尾");
  await page.keyboard.press("Escape");
  await page.click("#beside");
  await page.selectOption("#bookMenu", "group");
  await page.selectOption("#articleGroup", target);
  await page.selectOption("#articleReader", "Codex");
  await page.click("#sendArticle");
  await page.getByText("first reply", { exact: true }).waitFor();
  assert.equal(prompts().length, 1);
  assert.ok(prompts()[0].includes("END新结尾"));
  await page.click(".articleLink");
  assert.equal(
    await page.locator(".articlePreview .text").textContent(),
    text + "新结尾",
  );
  await page.locator(".messageTools").last().getByText("记住").click();
  await page.fill("#rememberText", "别替我改开头");
  await page.click("#toNotebook");
  await page.fill("#memoList input", "引言，开头、INTRO");
  await page.click("#saveMemos");
  await page.waitForFunction(() => snapshot.notebook.notes.length === 1);
  await page.reload();
  await page.waitForSelector(".articleLink");
  await page.selectOption("#budget", "light");
  await page.fill("form textarea", "@Codex 开头");
  await page.waitForSelector("#recall button");
  await page.click("#send");
  await page.waitForFunction(() => current().posts.length === 4);
  assert.equal(prompts().length, 2);
  assert.doesNotMatch(prompts()[1], /亲笔稿|新结尾|别替我改开头/);
  assert.equal(await page.inputValue("#budget"), "light");
  await page.fill("form textarea", "ｉｎｔｒｏ再看看");
  await page.click("#recall button");
  assert.match(await page.inputValue("form textarea"), /别替我改开头/);
  assert.equal(prompts().length, 2);
  await page.click("#preferences");
  await page.click("#notebook");
  await page.getByText("移除", { exact: true }).first().click();
  await page.click("#saveMemos");
  await page.waitForFunction(() => snapshot.notebook.notes.length === 0);
  assert.deepEqual(errors, []);
});
test(
  "study keeps private books across rooms, exports interleaved clipboard steps and restores rich text",
  { timeout: 35000 },
  async (t) => {
    const { url } = await mockChatServer(t);
    const browser = await chromium.launch({
      executablePath: process.env.CHROME,
    });
    t.after(() => browser.close());
    const page = await browser.newPage({
      permissions: ["clipboard-read", "clipboard-write"],
    });
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.log(e);
    });
    page.on("dialog", async (d) => {
      errors.push(d.message());
      console.log(d.message());
      await d.dismiss();
    });
    await page.goto(url);
    await page.getByText("稍后设置").click();
    await page.click("#studyOpen");
    await page.click("#addBook");
    await page.fill("#bookTitle", "潮水退去之后");
    const editor = page.locator("#bookEditor .ProseMirror");
    await editor.focus();
    await page.keyboard.insertText("海风");
    await page.click('[title="加粗"]');
    await page.keyboard.insertText("微凉");
    await page.setInputFiles("#insertFile", "web/brand.png");
    await page.waitForSelector("#bookEditor img");
    await editor.focus();
    await page.keyboard.insertText("渡船到岸");
    await page.click("#saveBook");
    await page.click("#toPub");
    assert.equal(
      await page.evaluate(() => JSON.stringify(snapshot).includes("渡船到岸")),
      false,
    );
    await page.click("#new");
    await page.click("#studyOpen");
    await page.waitForSelector("#bookEditor strong");
    await page.click("#toX");
    await page.waitForFunction(() =>
      document.querySelector("#copyStatus").innerText.includes("已复制"),
    );
    assert.equal(
      await page.evaluate(() => navigator.clipboard.readText()),
      "潮水退去之后",
    );
    assert.equal(await page.locator("#steps button").count(), 4);
    await page.click("#nextStep");
    await page.waitForFunction(() =>
      document.querySelector("#copyStatus").innerText.includes("正文 1"),
    );
    assert.match(
      await page.evaluate(async () =>
        (
          await (await navigator.clipboard.read())[0].getType("text/html")
        ).text(),
      ),
      /<strong>微凉<\/strong>/,
    );
    await page.click("#nextStep");
    await page.waitForFunction(() =>
      document.querySelector("#copyStatus").innerText.includes("插图"),
    );
    assert.ok(
      await page.evaluate(async () =>
        (await navigator.clipboard.read())[0].types.includes("image/png"),
      ),
    );
    await page.click("#nextStep");
    await page.waitForFunction(() =>
      document.querySelector("#copyStatus").innerText.includes("正文 2"),
    );
    assert.equal(
      await page.evaluate(() => navigator.clipboard.readText()),
      "渡船到岸",
    );
    await page.click("#quitQueue");
    await page.click("#starBook");
    await page.click("#shelf");
    await page.waitForSelector(".bookRow");
    await page.reload();
    await page.waitForSelector("#ideas");
    await page.click("#studyOpen");
    await page.fill("#findBook", "渡船");
    await page.click(".bookRow");
    await page.waitForSelector("#bookEditor img");
    assert.equal(await page.innerText("#bookEditor strong"), "微凉");
    assert.equal(await page.innerText("#starBook"), "★");
    await page.selectOption("#bookMenu", "versions");
    await page.waitForSelector("#marginBook > button");
    assert.deepEqual(errors, []);
  },
);
test(
  "study invites a reader for a selection, waits for author approval and keeps previous versions",
  { timeout: 25000 },
  async (t) => {
    const { url, prompts } = await mockChatServer(t);
    const browser = await chromium.launch({
      executablePath: process.env.CHROME,
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", async (d) => {
      errors.push(d.message());
      await d.dismiss();
    });
    await page.goto(url);
    await page.getByText("稍后设置").click();
    await page.click("#studyOpen");
    await page.click("#addBook");
    await page.fill("#bookTitle", "秘密标题");
    const ed = page.locator("#bookEditor .ProseMirror");
    await ed.focus();
    await page.keyboard.insertText("私密前言");
    await page.keyboard.press("Enter");
    await page.keyboard.insertText("微风拂面");
    await page.click("#saveBook");
    await page.waitForFunction(
      () => document.querySelector("#saveBook").textContent === "已保存",
    );
    await ed.evaluate((e) => {
      const range = document.createRange();
      range.selectNodeContents(e.lastChild);
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    });
    await page.getByText("聊聊选段", { exact: true }).waitFor();
    await page.getByText("润色", { exact: true }).click();
    assert.equal(await page.innerText("#send"), "提交");
    assert.equal(await page.isVisible("#shareSheet"), false);
    assert.equal(await page.isVisible("#marginBook"), false);
    assert.match(await page.inputValue("form textarea"), /只润色选段/);
    await page.fill("form textarea", "@Codex 请润色这句话");
    await page.click("#send");
    await page.getByText("采纳修改", { exact: true }).waitFor();

    await page.click("#pins button");
    await page.getByText("段落批注", { exact: true }).waitFor();
    assert.match(prompts()[0], /微风拂面/);
    assert.doesNotMatch(prompts()[0], /私密前言|秘密标题/);
    assert.equal(await ed.textContent(), "私密前言微风拂面");
    await page.getByText("替换选段", { exact: true }).click();
    assert.equal(await ed.textContent(), "私密前言晚风拂面");
    await page.selectOption("#bookMenu", "versions");
    await page.locator("#marginBook > button").first().click();
    await page.getByText("恢复此版").click();
    await page.waitForFunction(() =>
      document.querySelector("#bookEditor").textContent.endsWith("微风拂面"),
    );
    await page.click("#studyPhone");
    assert.equal(await ed.getAttribute("contenteditable"), "false");
    await page.click("#studyPhone");
    await page.click("#beside");
    await page.fill("form textarea", "先去聊聊");
    await page.click("#toPub");
    await page.click("#studyOpen");
    assert.equal(await ed.textContent(), "私密前言微风拂面");
    assert.equal(await page.inputValue("form textarea"), "先去聊聊");
    assert.deepEqual(errors, []);
  },
);

test(
  "study moves chat material into a manuscript and queues individual paragraphs",
  { timeout: 25000 },
  async (t) => {
    const { url } = await mockChatServer(t);
    const browser = await chromium.launch({
      executablePath: process.env.CHROME,
    });
    t.after(() => browser.close());
    const page = await browser.newPage({
      permissions: ["clipboard-read", "clipboard-write"],
    });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", async (d) => {
      errors.push(d.message());
      await d.dismiss();
    });
    await page.goto(url);
    await page.getByText("稍后设置").click();
    await page.click("#studyOpen");
    await page.click("#addBook");
    await page.locator("#bookEditor .ProseMirror").focus();
    await page.keyboard.insertText("树下");
    await page.keyboard.press("Enter");
    await page.keyboard.insertText("月光");
    const ed = page.locator("#bookEditor .ProseMirror");
    await page.waitForSelector("#bookEditor .ProseMirror");
    assert.equal(await ed.textContent(), "树下月光");
    await page.click("#toX");
    await page.waitForFunction(() =>
      document.querySelector("#copyStatus").textContent.includes("已复制"),
    );
    assert.equal(await page.locator("#steps button").count(), 1);
    await page.check("#onePara");
    assert.equal(await page.locator("#steps button").count(), 2);
    await page.click("#copyStep");
    await page.waitForFunction(() =>
      document.querySelector("#copyStatus").textContent.includes("正文 1"),
    );
    assert.equal(
      await page.evaluate(() => navigator.clipboard.readText()),
      "树下",
    );
    await page.click("#nextStep");
    await page.waitForFunction(() =>
      document.querySelector("#copyStatus").textContent.includes("正文 2"),
    );
    assert.equal(
      await page.evaluate(() => navigator.clipboard.readText()),
      "月光",
    );
    await page.click("#quitQueue");
    await page.click("#toPub");
    assert.equal(await page.locator("#writer").count(), 0);
    await page.selectOption("#budget", "0");
    await page.fill("form textarea", "旧街巷");
    await page.click("#send");
    await page.locator(".msg").first().hover();
    await page.getByText("带回书房", { exact: true }).first().click();
    await page.getByText("存素材", { exact: true }).click();
    await page.click("#shelf");
    await page.fill("#findBook", "旧街巷");
    await page.click(".bookRow");
    await page.selectOption("#bookMenu", "notes");
    await page.locator(".bookCard button").first().click();
    assert.match(await ed.textContent(), /旧街巷/);
    assert.deepEqual(errors, []);
  },
);

test("study skips empty drafts, remembers side drafts, finds notes and restores trash", async (t) => {
  const { url } = await mockChatServer(t);
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  t.after(() => browser.close());
  const p = await browser.newPage();
  p.setDefaultTimeout(4000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(url);
  await p.getByText("稍后设置").click();
  const click = (s) => p.click("#" + s);
  await click("studyOpen");
  await click("addBook");
  await click("shelf");
  await p.locator(".bookEmpty").waitFor();
  await p.getByText("收藏", { exact: true }).first().click();
  await click("addBook");
  const ed = p.locator("#bookEditor .ProseMirror");
  await ed.focus();
  await p.keyboard.insertText("今天下雨。");
  await click("selAction");
  await p.fill("form textarea", "你觉得哪里啰嗦？");
  const notes = () => p.selectOption("#bookMenu", "notes");
  await notes();
  await p.fill("#marginBook textarea", "素材甲");
  await click("selAction");
  assert.equal(await p.inputValue("form textarea"), "你觉得哪里啰嗦？");
  await notes();
  assert.equal(await p.inputValue("#marginBook textarea"), "素材甲");
  await p.getByText("收藏素材", { exact: true }).click();
  await click("shelf");
  await p.locator(".bookRow").waitFor();
  assert.match(await p.innerText(".bookRow"), /5 字符/);
  await p.fill("#findBook", "素材甲");
  await p.locator(".bookRow").filter({ hasText: "素材甲" }).click();
  await p.locator(".matched").waitFor();
  await p.selectOption("#bookMenu", "trash");
  await p.locator("#bookNotice button").click();
  await p.locator(".bookRow").click({ button: "right" });
  await p.locator(".bookContext button").click();
  await p.locator(".bookEmpty").waitFor();
  await p.locator("#bookTabs").getByText("回收站").click();
  await p.locator(".shelfAction").click();
  await p.locator("#bookNotice").getByText("打开文章").click();
  assert.equal(await ed.textContent(), "今天下雨。");
  await click("shelf");
  await p.fill("#findBook", "下雨");
  await p.locator(".bookRow").filter({ hasText: "正文 ·" }).click();
  await p.waitForFunction(() => String(getSelection()) === "下雨");
  await p.locator("#bookTools").getByText("稍后再想").click();
  await p.locator("#pins button").click();
  await p.getByText("标为已解决").click();
  await p.getByText("显示已解决").click();
  await p.getByText("删除批注", { exact: true }).click();
  await p.getByText("撤销删除批注").click();
  await p.getByText("重新打开", { exact: true }).click();
  await p.locator("#pins button").waitFor();
  await click("beside");
  await p.selectOption("#bookMenu", "group");
  await p.selectOption("#articleReader", "Codex");
  await click("sendArticle");
  await p.getByText("first reply", { exact: true }).waitFor();
  assert.ok(await p.isVisible("#study.split #bookEditor"));
  assert.equal(await ed.textContent(), "今天下雨。");
  assert.deepEqual(errors, []);
});
test("study preserves mixed clipboard order and tracks pending images and reader selections", async (t) => {
  const { url } = await mockChatServer(t);
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  t.after(() => browser.close());
  const p = await browser.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(4500);
  await p.goto(url);
  await p.getByText("稍后设置").click();
  await p.click("#studyOpen");
  await p.click("#addBook");
  const ed = p.locator("#bookEditor .ProseMirror");
  await ed.focus();
  await ed.evaluate((node, b64) => {
    const dt = new DataTransfer();
    dt.setData(
      "text/html",
      "<p><strong>前言</strong></p><img src='sample.png'><p>微风拂面</p>",
    );
    dt.items.add(
      new File(
        [Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))],
        "sample.png",
        { type: "image/png" },
      ),
    );
    node.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: dt,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, readFileSync("web/brand.png").toString("base64"));
  await ed.locator("img").waitFor();
  assert.match(await ed.innerHTML(), /<strong>前言<\/strong>.*<img.*微风拂面/);
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  await p.route("**/study", async (r) => {
    if (["image", "ask"].includes(r.request().postDataJSON().op)) await gate;
    await r.continue();
  });
  await ed.evaluate((node) => {
    const sel = getSelection();
    const last = [...node.querySelectorAll("p")].find(
      (n) => n.textContent === "微风拂面",
    );
    last.scrollIntoView({ block: "center" });
    sel.selectAllChildren(last);
  });
  await p.locator(".quickStudy").getByText("润色选段").click();
  await p.fill("form textarea", "@Codex 请润色");
  await p.click("#send");
  await ed.locator("strong").click({ position: { x: 1, y: 8 } });
  await p.keyboard.press("Home");
  await p.keyboard.insertText("序章");
  await p.setInputFiles("#insertFile", "web/brand.png");
  await ed.getByText("微风拂面", { exact: true }).click();
  await p.keyboard.press("End");
  await p.keyboard.insertText("。");
  release();
  await ed.locator("img").nth(1).waitFor();
  assert.match(await ed.innerHTML(), /序章.*<img.*前言.*<img.*微风拂面。/);
  await p.getByText("采纳修改", { exact: true }).click();
  assert.equal(await ed.textContent(), "序章前言晚风拂面。");
  assert.deepEqual(errors, []);
});

test("study retargets an open discussion, group share and annotation when the author reselects", async (t) => {
  const { url, prompts } = await mockChatServer(t);
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  t.after(() => browser.close());
  const p = await browser.newPage();
  p.setDefaultTimeout(3500);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(url);
  await p.getByText("稍后设置").click();
  await p.click("#studyOpen");
  await p.click("#addBook");
  const ed = p.locator("#bookEditor .ProseMirror");
  await ed.focus();
  for (const text of ["甲段夜雨", "乙段晨风", "丙段晴天"]) {
    await p.keyboard.insertText(text);
    await p.keyboard.press("Enter");
  }
  const select = async (i) => {
    const line = ed.locator("p").nth(i);
    await line.click();
    await line.evaluate((n) => getSelection().selectAllChildren(n));
    await p.locator("#selAction").filter({ hasText: "聊聊选段" }).waitFor();
  };
  await select(0);
  await p.click("#selAction");
  await p.fill("form textarea", "@Codex 这句自然吗？");
  await p.click("#bookPlus");
  await p.check("#includeBook");
  await p.click("#bookExtras .close");
  assert.match(await p.innerText("#bookMaterial"), /附全文/);
  await select(1);
  await p.locator("#bookMaterial").filter({ hasText: "乙段晨风" }).waitFor();
  assert.equal(await p.inputValue("form textarea"), "@Codex 这句自然吗？");
  assert.doesNotMatch(await p.innerText("#bookMaterial"), /附全文/);
  await p.click("#send");
  await p.getByText("晚风拂面", { exact: true }).first().waitFor();
  assert.match(prompts()[0], /乙段晨风/);
  assert.doesNotMatch(prompts()[0], /甲段夜雨|丙段晴天/);
  await select(2);
  assert.match(await p.innerText("#bookQuote"), /丙段晴天/);
  await p.click("#bookQuote");
  await p.fill("form textarea", "@Codex 这句自然吗？");
  await p.click("#send");
  await p.waitForFunction(() => current().posts.length === 4);
  assert.match(prompts()[1], /丙段晴天/);
  assert.doesNotMatch(prompts()[1], /甲段夜雨|乙段晨风/);
  await p.click("#selAction");
  await ed.locator("p").first().click();
  await p.locator("#bookMaterial").filter({ hasText: "选段已取消" }).waitFor();
  assert.ok(await p.isDisabled("#send"));
  assert.equal(await p.isVisible("#bookQuote"), false);
  await select(0);
  await p.selectOption("#bookMenu", "notes");
  await p.fill("#marginBook textarea", "新的批注");
  await select(1);
  await p.getByText("批注选段", { exact: true }).click();
  assert.match(
    await p.locator(".bookCard").filter({ hasText: "新的批注" }).innerText(),
    /乙段晨风/,
  );
  assert.deepEqual(errors, []);
});

test("study focus restores chat, an unsent question and the writing position", async (t) => {
  const { url } = await mockChatServer(t);
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  t.after(() => browser.close());
  const p = await browser.newPage();
  p.setDefaultTimeout(4000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(url);
  await p.getByText("稍后设置").click();
  await p.click("#studyOpen");
  await p.click("#addBook");
  const ed = p.locator("#bookEditor .ProseMirror");
  await ed.focus();
  await p.keyboard.insertText("窗外");
  await p.click("#beside");
  await p.click("#selAction");
  await p.fill("form textarea", "这段合适吗？");
  await p.click("#focusBook");
  for (const s of [
    "#marginBook",
    "#bookTools",
    "#beside",
    "#pins",
    "#bookMenu",
    "#study.split",
  ])
    assert.equal(await p.isVisible(s), false);
  // The editor restores focus on the next animation frame.
  await p.waitForSelector("#bookEditor .ProseMirror:focus");
  await p.keyboard.insertText("下雨了");
  assert.equal(await ed.textContent(), "窗外下雨了");
  await p.keyboard.press("Escape");
  await p.waitForSelector("#studyContext");
  assert.equal(await p.inputValue("form textarea"), "这段合适吗？");
  await p.click("#focusBook");
  await p.setViewportSize({ width: 800, height: 640 });
  await p.click("#focusBook");
  assert.equal(await p.isVisible("#study.split"), false);
  await p.click("#shelf");
  await p.locator(".bookRow").first().click();
  await ed.waitFor();
  assert.equal(await ed.textContent(), "窗外下雨了");
  assert.deepEqual(errors, []);
});

test("study switches between group and private drafts and only attaches the chosen excerpt", async (t) => {
  const { url, prompts } = await mockChatServer(t);
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  t.after(() => browser.close());
  const p = await browser.newPage();
  p.setDefaultTimeout(4500);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(url);
  await p.getByText("稍后设置").click();
  await p.fill("form textarea", "群里的草稿");
  await p.click("#studyOpen");
  await p.click("#addBook");
  const ed = p.locator("#bookEditor .ProseMirror");
  await ed.focus();
  await p.keyboard.insertText("秘密开场");
  await p.keyboard.press("Enter");
  await p.keyboard.insertText("最终选段");
  const select = async (i) => {
    await ed.locator("p").nth(i).click();
    await ed
      .locator("p")
      .nth(i)
      .evaluate((n) => getSelection().selectAllChildren(n));
    await p.waitForFunction(
      () => document.querySelector("#selAction").textContent === "聊聊选段",
    );
  };
  await select(0);
  await p.click("#beside");
  assert.equal(await p.inputValue("form textarea"), "群里的草稿");
  await p.click("#bookQuote");
  await p.selectOption("#bookDirect", "Codex");
  const f = await (await p.waitForSelector("#privatePanel")).contentFrame();
  await f.waitForSelector("#bookQuote");
  assert.equal(await f.getAttribute("#bookQuote", "aria-pressed"), "false");
  await f.fill("form textarea", "说说看");
  await select(1);
  await f.locator("#bookQuote").filter({ hasText: "最终选段" }).click();
  assert.equal(await f.evaluate(() => current().posts.length), 0);
  await f.click("#send");
  await f.getByText("晚风拂面", { exact: true }).waitFor();
  assert.match(prompts()[0], /最终选段/);
  assert.doesNotMatch(prompts()[0], /秘密开场|群里的草稿/);
  await p.click("#closeBookChat");
  await p.waitForSelector("#study:not(.split)");
  await p.click("#beside");
  assert.equal(await p.inputValue("form textarea"), "群里的草稿");
  assert.equal(await p.getAttribute("#bookQuote", "aria-pressed"), "false");
  await p.click("#closeBookChat");
  assert.deepEqual(errors, []);
});

test("study attaches prior writing to one private rewrite and refuses to overwrite a changed passage", async (t) => {
  const { url, prompts } = await mockChatServer(t);
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  t.after(() => browser.close());
  const p = await browser.newPage();
  p.setDefaultTimeout(5000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(url);
  await p.getByText("稍后设置").click();
  await p.click("#studyOpen");
  await p.click("#addBook");
  const ed = p.locator("#bookEditor .ProseMirror");
  await p.fill("#bookTitle", "旧作标题");
  await ed.fill("旧作正文");
  await p.click("#shelf");
  await p.click("#addBook");
  await p.fill("#bookTitle", "当前标题");
  await ed.fill("开头写什么");
  await ed.evaluate((n) => getSelection().selectAllChildren(n.firstChild));
  await p.getByText("聊聊选段", { exact: true }).waitFor();
  await p.locator("#bookTools").getByText("改写", { exact: true }).click();
  await p.selectOption("#bookDirect", "Codex");
  const f = await (await p.waitForSelector("#privatePanel")).contentFrame();
  await f.waitForSelector("#studyContext");
  assert.match(await f.inputValue("form textarea"), /换一种自然/);
  await f.click("#bookPlus");
  await p.check("#includeBook");
  await p
    .locator("#oldBooks label")
    .filter({ hasText: "旧作标题" })
    .locator("input")
    .check();
  await p.click("#bookExtras .close");
  assert.match(await f.innerText("#bookMaterial"), /附全文.*1 篇旧作/);
  await f.click("#send");
  await f.getByText("采纳修改", { exact: true }).waitFor();
  assert.match(prompts()[0], /开头写什么.*当前标题.*旧作标题.*旧作正文/s);
  await ed.fill("我自己改了");
  const dialog = p.waitForEvent("dialog").then(async (d) => {
    assert.match(d.message(), /原文已变化/);
    await d.dismiss();
  });
  await f.click(".adoptWriting");
  await dialog;
  assert.equal(await ed.textContent(), "我自己改了");
  assert.equal(await p.evaluate(() => current().posts.length), 0);
  assert.deepEqual(errors, []);
});
test("research room: a selected card reaches a mock CLI once and sleeps", async (t) => {
  const { url, prompts } = await mockChatServer(t, "", ["Gemini"]);
  const b = await chromium.launch({ executablePath: process.env.CHROME });
  t.after(() => b.close());
  const p = await b.newPage();
  p.setDefaultTimeout(6500);
  await p.goto(url);
  await p.locator(".welcomeSetup").getByText("确认成员").click();
  await p.click("#preferences");
  if (await p.isVisible("#chatWeb")) await p.uncheck("#chatWeb");
  await p.click("#labOpen");
  await p.selectOption("#labWho", "Codex");
  await p.fill("#labKey", "样本");
  await p.fill("#labBody", "ledger-apple");
  await p.check("#labOn");
  await p.click("#labForm button");
  await p.waitForFunction(() => current().ledger[0]?.state === "on");
  const send = async (n) => {
    await p.evaluate(
      (n) =>
        act("send", { text: "@Codex 讨论样本 " + n, web: false, budget: 1 }),
      n,
    );
    await p.waitForFunction(
      (n) => current().phase === "idle" && current().posts.length >= 2 * n,
      n,
    );
  };
  await send(1);
  assert.match(prompts().at(-1), /ledger-apple/);
  await p.click("#preferences");
  await p.click("#labOpen");
  assert.match(await p.innerText("#labCards"), /成功请求发送 1 次/);
  await p.locator("#labCards").getByText("休眠", { exact: true }).click();
  await p.waitForFunction(() => current().ledger[0].state === "sleep");
  await send(2);
  assert.doesNotMatch(prompts().at(-1), /ledger-apple/);
});
