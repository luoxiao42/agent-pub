import { createServer } from "node:http";
import { chromium } from "playwright";
import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

test(
  "desktop: round → edit → export → restore → restart → blind review → solution search",
  { timeout: 50000 },
  async (t) => {
    const home = mkdtempSync(join(tmpdir(), "pub-editor-"));
    const cli = join(home, "mock");
    writeFileSync(
      cli,
      `#!/usr/bin/env node
const args=process.argv.slice(2);
if(args.includes("--version")){console.log("mock");process.exit()}
const codex=args.includes("exec");
if(codex&&args.includes("--effort"))process.exit(9);
if(!codex&&args[args.indexOf("--model")+1]!=="grok-4.6")process.exit(12);
if(!codex&&args[args.indexOf("--reasoning-effort")+1]!=="low")process.exit(9);
const p=require("node:fs").readFileSync(codex?0:args.at(-1),"utf8");
if(args.some(a=>a.includes("当前阶段"))||(!codex&&!args.includes("--prompt-file")))process.exit(8);
const stage=p.match(/当前阶段【(.+?)】/)[1];
let text=stage+"原始意见";
if(stage==="圆桌纪要")text="讨论结论和少数意见";
if(stage==="独立审稿"&&!p.includes("书房回写")&&!p.includes("讨论结论和少数意见"))process.exit(1);
if(stage==="主编合稿")text=JSON.stringify({note:"读者意见",edits:[{line:1,text:"开头更好了",why:"具体"},{line:3,text:"改过的结尾",why:"简洁"}]});
if(stage==="独立终审")text=["全文 = 相当","L1 A 更具体","L3 B 更简短"].join(String.fromCharCode(10));
if(stage==="交叉验收")text="[PASS] 已比对";
if(args.includes("streaming-json")){
if(!args.includes("web_search")||args.includes("--disable-web-search"))process.exit(7);
for(const e of [{type:"tool_call",toolCallId:"w",rawInput:{variant:"WebSearch"}},{type:"tool_call_update",toolCallId:"w",status:"completed",rawOutput:{action:{query:"site:x.com 示例"}}},{type:"text",data:text+" https://x.com/demo/status/101"},{type:"end",stopReason:"end_turn"}])console.log(JSON.stringify(e))
}
else if(!codex)setTimeout(()=>console.log(text),stage==="独立审稿"?1500:250);
else for(const event of [{type:"thread.started",thread_id:"temp"},{type:"item.completed",item:{type:"agent_message",text}},{type:"turn.completed"}])console.log(JSON.stringify(event));
`,
      { mode: 0o700 },
    );
    const lookup = createServer((req, res) => {
      const q = new URL(req.url, "http://localhost");
      res.end(
        JSON.stringify({
          results: [
            {
              title: "案例",
              content: q.searchParams.get("q"),
              url: "https://example.org/ref",
            },
          ],
        }),
      );
    });
    lookup.listen(0, "127.0.0.1");
    await once(lookup, "listening");
    t.after(() => lookup.close());
    const port = String(41000 + Math.floor(Math.random() * 8000));
    const launch = () =>
      spawn(process.execPath, ["src/server.ts"], {
        env: {
          ...process.env,
          PORT: port,
          AGENT_PUB_SEARCH_URL:
            "http://127.0.0.1:" + lookup.address().port + "/search",
          AGENT_PUB_HOME: home,
          DEEPSEEK_API_KEY: "",
          CODEX_BIN: cli,
          GROK_BIN: cli,
          AGY_BIN: join(home, "missing"),
        },
      });
    let server = launch();
    server.stderr.pipe(process.stderr);
    async function stop() {
      if (server.exitCode !== null || server.signalCode !== null) return;
      const exited = once(server, "exit");
      server.kill();
      const timer = setTimeout(() => server.kill("SIGKILL"), 4000);
      try {
        const [code] = await exited;
        assert.equal(code, 0, "server should exit gracefully");
      } finally {
        clearTimeout(timer);
      }
    }
    t.after(async () => {
      await stop();
      rmSync(home, { recursive: true, force: true });
    });
    await once(server.stdout, "data");
    const browser = await chromium.launch({
      executablePath: process.env.CHROME,
    });
    t.after(() => browser.close());
    const page = await browser.newPage({
      viewport: { width: 1320, height: 840 },
    });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", async (d) => {
      if (d.message().startsWith("把所选修改保存为书房新版本"))
        return d.accept();
      errors.push(d.message());
      await d.dismiss();
    });
    await page.goto("http://127.0.0.1:" + port);
    await page.waitForSelector("#ideas");
    await page.selectOption("#budget", "round");
    assert.equal(await page.locator("#workTitle").count(), 0);
    await page.fill("#goal", "哪一段有问题？");
    const original = "原文 <b>测试</b>\n\n原结尾";
    const picker = page.waitForEvent("filechooser");
    await page.click("#loadFile");
    await (
      await picker
    ).setFiles({
      name: "大文章.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(original),
    });
    await page.click("#runWork");
    await page.waitForSelector("#desk");
    await page.waitForFunction(() => current().work?.status === "done");
    assert.equal(await page.innerText("#docTitle"), "哪一段有问题？");
    assert.equal(await page.inputValue("#viewDoc"), "summary");
    assert.match(await page.innerText("#paper"), /少数意见/);
    await page.getByText("带入协作改稿", { exact: true }).click();
    assert.equal(await page.inputValue("#source"), original);
    assert.equal(await page.isChecked("#include"), true);
    assert.equal(await page.inputValue("#goal"), "");
    await page.selectOption("#passes", "1");
    await page.click("#runWork");
    await page.waitForFunction(() => current()?.work?.mode === "edit");
    assert.match(await page.evaluate(() => current().work.goal), /保留作者/);
    await page.click("#addRequest");
    assert.ok(await page.locator("footer form").isHidden());
    await page.click("#cancelRequest");
    await page.click("#readDraft");
    assert.equal(await page.inputValue("#viewDoc"), "0");
    await page.waitForFunction(
      () => current().work?.mode === "edit" && current().work.status === "done",
    );
    assert.equal(await page.innerText("#docTitle"), "原文 <b>测试</b>");
    await page.click("#docTitle", { button: "right" });
    await page.locator("#roomMenu").getByText("重命名").click();
    await page.fill("#roomName", "修改稿");
    await page.click("#saveName");
    await page.locator("#docTitle", { hasText: "修改稿" }).waitFor();
    assert.equal(await page.locator(".change").count(), 2);
    assert.equal(await page.locator("#paper b").count(), 0);
    assert.ok(await page.locator("#paper mark").count());
    await page.locator(".change input").last().uncheck();
    assert.match(await page.innerText("#assignments"), /已交 .*秒/);
    await page.click("#editDoc");
    const editor = page.locator("#bookEditor .ProseMirror");
    await editor.waitFor();
    assert.equal(await editor.textContent(), "开头更好了原结尾");
    await editor
      .locator("p")
      .first()
      .click({ position: { x: 1, y: 8 } });
    await page.keyboard.insertText("自己另加一段");
    await page.click("#saveBook");
    await page.click("#toPub");
    const selectedDownload = page.waitForEvent("download");
    await page.click("#getDraft");
    assert.equal(
      readFileSync(await (await selectedDownload).path(), "utf8"),
      "开头更好了\n\n原结尾",
    );
    await page.locator(".change .jump").last().click();
    assert.equal(
      await page
        .getByRole("button", { name: "全文对比" })
        .getAttribute("aria-pressed"),
      "true",
    );
    assert.equal(await page.locator(".change input").last().isChecked(), false);
    const htmlDownload = page.waitForEvent("download");
    await page.click("#saveDoc");
    assert.match((await htmlDownload).suggestedFilename(), /^修改稿/);
    const html = readFileSync(await (await htmlDownload).path(), "utf8");
    assert.match(html, /<mark>/);
    assert.doesNotMatch(html, /<script|<b>测试/);
    await page.getByRole("button", { name: "预览定稿" }).click();
    assert.match(await page.innerText("#paper"), /开头更好了[^]*原结尾/);
    await page
      .getByRole("button", { name: "只看修改", exact: true })
      .first()
      .click();
    await page.getByText("保存取舍", { exact: true }).click();
    await page.waitForFunction(() => current().work.versions.length === 2);
    await page.reload();
    await page.selectOption("#viewDoc", "2");
    const file = page.waitForEvent("download");
    await page.click("#saveDoc");
    assert.equal(
      readFileSync(await (await file).path(), "utf8"),
      "开头更好了\n\n原结尾",
    );
    await page.selectOption("#viewDoc", "0");
    await page.getByText("恢复此版为新版", { exact: true }).click();
    await page.waitForFunction(() => current().work.versions.length === 3);
    await page.selectOption("#viewDoc", "3");
    assert.match(await page.innerText("#paper"), /原文 <b>测试<\/b>/);
    // Exercise recovery from disk before the next batch of mock calls.
    async function restart() {
      const url = page.url();
      await page.goto("about:blank");
      await stop();
      server = launch();
      server.stderr.pipe(process.stderr);
      await once(server.stdout, "data");
      await page.goto(url);
    }
    await restart();
    await page.click("#studyOpen");
    await page.locator(".bookRow").first().click();
    await editor.waitFor();
    assert.equal(await editor.textContent(), "自己另加一段开头更好了原结尾");
    await page.click("#toPub");
    await page.getByRole("button", { name: "独立终审" }).click();
    assert.equal(await page.isDisabled("#runBlind"), true);
    await page.selectOption("#candidate", "1");
    await page.click("#runBlind");
    await page.waitForFunction(
      () =>
        current().work?.mode === "blind" && current().work.status === "done",
    );
    assert.equal(await page.inputValue("#viewDoc"), "verdict");
    assert.match(await page.innerText("#paper"), /全文 · 持平[^]*L3 · 分歧/);
    await page.reload();
    await page.selectOption("#viewDoc", "reads");
    assert.match(await page.innerText("#paper"), /第 2 次/);
    await page.getByText("回到协作改稿", { exact: true }).click();
    assert.equal(await page.locator(".change").count(), 0);
    await page.selectOption("#viewDoc", "1");
    await page.getByText("恢复此版为新版", { exact: true }).click();
    await page.waitForFunction(() => current().work.versions.length === 4);
    await page.locator(".change input").first().uncheck();
    await page.getByRole("button", { name: "预览定稿" }).click();
    await page.getByText("确认定稿", { exact: true }).click();
    await page.waitForFunction(() => current().work.finalVersion === 5);
    await restart();
    await page.waitForSelector("#paper p");
    assert.equal(await page.inputValue("#viewDoc"), "final");
    const download = page.waitForEvent("download");
    await page.click("#saveDoc");
    assert.equal(
      readFileSync(await (await download).path(), "utf8"),
      "原文 <b>测试</b>\n\n改过的结尾",
    );
    await page.selectOption("#viewDoc", "1");
    await page.getByText("恢复此版为新版", { exact: true }).click();
    await page.waitForFunction(() => current().work.versions.length === 6);
    assert.equal(await page.inputValue("#viewDoc"), "diff");
    await page.selectOption("#viewDoc", "final");
    assert.match(
      await page.innerText("#paper"),
      /原文 <b>测试<\/b>[^]*改过的结尾/,
    );
    await page.selectOption("#budget", "solutions");
    assert.equal(await page.isChecked("#researchWeb"), true);
    await page.click("#searchBox summary");
    await page.fill("#goal", "比较两种方案");
    await page.fill("#keywords", "公开搜索词");
    await page.click("#lookup");
    await page.waitForFunction(() =>
      document
        .querySelector("#source")
        .value.includes("https://example.org/ref"),
    );
    assert.match(await page.inputValue("#source"), /案例[^]*公开搜索词/);
    await page.click("#runWork");
    await page.waitForFunction(
      () => current().work?.solutions && current().work.status === "done",
    );
    assert.equal(await page.innerText("#docTitle"), "比较两种方案");
    await page
      .getByText("检索来源", { exact: true })
      .filter({ visible: true })
      .last()
      .click();
    assert.equal(
      await page.locator("#paper a").first().getAttribute("href"),
      "https://x.com/demo/status/101",
    );
    await page.selectOption("#viewDoc", "handoff");
    assert.match(
      await page.inputValue(".promptEditor"),
      /比较两种方案[^]*讨论结论和少数意见/,
    );
    await page.fill(".promptEditor", "只实现第一阶段");
    await page.click("#docActions button:has-text('保存提示词')");
    await page.waitForFunction(
      () => current().work.handoff === "只实现第一阶段",
    );
    await restart();
    await page.selectOption("#viewDoc", "handoff");
    assert.equal(await page.inputValue(".promptEditor"), "只实现第一阶段");
    await page.click("#studyOpen");
    await page.click("#addBook");
    await editor.focus();
    await page.keyboard.insertText("原文 <b>测试</b>");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.insertText("原结尾");
    await page.click("#reviewArticle");
    await page.waitForSelector("#brief[open]");
    assert.equal(await page.inputValue("#source"), original);
    assert.equal(await page.inputValue("#background"), "");
    await page.fill("#goal", "保留原结尾");
    assert.ok(await page.isHidden("#priorDiscussion"));
    await page.click("#runWork");
    await page.waitForFunction(() => current().work?.status === "paused");
    assert.match(await page.innerText("#workFailures"), /独立审稿/);
    await page.locator("#state").getByText("结束", { exact: true }).click();
    await page.getByText("重新改稿", { exact: true }).click();
    assert.equal(await page.inputValue("#source"), original);
    assert.equal(await page.inputValue("#goal"), "保留原结尾");
    assert.equal(await page.evaluate(() => current().work.status), "stopped");
    await page.keyboard.press("Escape");
    await page.click("#studyOpen");
    await editor.focus();
    await page.keyboard.press("Enter");
    await page.click("#bookTools [title=加粗]");
    await page.keyboard.insertText("书房回写");
    await page.click("#bookTools [title=加粗]");
    await page.waitForSelector("#bookEditor strong");
    await page.setInputFiles("#insertFile", "web/brand.png");
    await page.waitForSelector("#bookEditor img");
    await page.click("#reviewArticle");
    await page.waitForSelector("#brief[open]");
    await page.fill("#goal", "书房回写");
    await page.selectOption("#passes", "1");
    await page.click("#runWork");
    await page.waitForFunction(() => current().work?.status === "done");
    await page.click("#editDoc");
    await page.waitForFunction(() =>
      document.querySelector("#bookEditor").textContent.includes("开头更好了"),
    );
    await page.waitForSelector("#bookEditor img");
    await page.waitForSelector("#bookEditor strong");
    await page.selectOption("#bookMenu", "versions");
    await page.locator("#marginBook > button").first().waitFor();
    assert.deepEqual(errors, []);
  },
);
