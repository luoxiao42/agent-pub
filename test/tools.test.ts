import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  writeFileSync,
  rmSync,
  symlinkSync,
  readFileSync,
  realpathSync,
  existsSync,
  mkdirSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execute, read, preview, publicUrl } from "../src/local.ts";
import { Toolbox } from "../src/tools.ts";
import { createRoom, Table, promptFor } from "../src/room.ts";
function fixture(t: import("node:test").TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "pub-tools-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "project");
  mkdirSync(root);
  writeFileSync(join(root, "sample.txt"), "first");
  return root;
}
test("private recipient locked even for guest, mention, group and free input", async () => {
  const r = createRoom("新私聊", ["Grok"]);
  r.direct = "Grok";
  const calls: string[] = [];
  const t = new Table(
    r,
    async (who) => {
      calls.push(who);
      return { id: "", text: "OK" };
    },
    () => {},
  );
  assert.throws(() => t.configure(["Gemini"], r.profiles, ""));
  assert.throws(() => t.send("hey", 0, undefined, "Muse"));
  t.send("@Gemini @Muse test", "free");
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, ["Grok"]);
  assert.equal(r.phase, "idle");
  assert.match(promptFor(r, "Grok"), /一对一私聊/);
  assert.doesNotMatch(promptFor(r, "Grok"), /不编写代码/);
});
test("scope rejects escape, symlink, sensitive paths and stale previews", (t) => {
  const root = fixture(t);
  symlinkSync("sample.txt", join(root, "link"));
  for (const f of [
    "../sample.txt",
    ".env",
    "link",
    "/etc/hosts",
    "./sample.txt",
    "./",
  ])
    assert.throws(() => read(root, f));
  const change = preview(root, "sample.txt", "first", "second");
  writeFileSync(join(root, "sample.txt"), "third");
  assert.throws(change.commit);
  assert.equal(read(root, "sample.txt"), "third");
  for (const value of [
    "http://example.org",
    "https://127.0.0.1",
    "https://user:pass@example.org",
  ])
    assert.throws(() => publicUrl(value));
});
test("approval single use, reject and stale verdict, project isolation", async (t) => {
  const root = fixture(t),
    box = new Toolbox();
  assert.throws(() => box.configure(root, { edit: "allow" }));
  box.configure(root, { edit: "ask" });
  const r = createRoom("test", ["Grok"]);
  r.direct = "Grok";
  r.posts = [{ text: "edit", time: 0, who: "你" }];
  const runner = box.wrap(r, async (_, p) => ({
    id: "",
    text: p.includes("已执行 ")
      ? "ok"
      : JSON.stringify({
          tool: "edit",
          path: "sample.txt",
          old: "first",
          text: "new",
        }),
  }));
  for (const grant of [false, true]) {
    const run = runner("Grok", "edit", undefined, new AbortController().signal);
    await new Promise((resolve) => setImmediate(resolve));
    const key = box.pending!.key;
    assert.equal(box.pending!.after, "new");
    assert.equal(read(root, "sample.txt"), "first");
    assert.throws(() => box.decide("other", true));
    box.decide(key, grant);
    assert.throws(() => box.decide(key, true));
    await run;
    assert.equal(read(root, "sample.txt"), grant ? "new" : "first");
  }
  assert.doesNotMatch(JSON.stringify(r), /sample.txt/);
  assert.equal(new Toolbox().enabled, false);
});
test(
  "Mac sandbox permits project text, refuses writes, outside data and network, and runs stdio MCP",
  { skip: process.platform !== "darwin" },
  async (t) => {
    const root = fixture(t),
      signal = new AbortController().signal;
    const outside = join(root, "..", "outside");
    writeFileSync(outside, "outside");
    assert.match(
      await execute(root, ["cat", "sample.txt"], signal),
      /exit 0\nfirst/,
    );
    assert.doesNotMatch(
      await execute(root, ["cat", "../outside"], signal),
      /exit 0/,
    );
    assert.doesNotMatch(
      await execute(root, ["touch", "bad"], signal),
      /exit 0/,
    );
    assert.equal(existsSync(join(root, "bad")), false);
    assert.match(
      await execute(
        root,
        [
          "node",
          "-e",
          'require("node:net").connect(3210,"127.0.0.1").on("error",e=>console.log(e.code))',
        ],
        signal,
      ),
      /EPERM|EACCES/,
    );
    writeFileSync(
      join(root, "demo.cjs"),
      'require("node:readline").createInterface({input:process.stdin}).on("line",line=>{const e=JSON.parse(line);if(e.id)console.log(JSON.stringify({id:e.id,result:e.id===1?{protocolVersion:"2025-06-18"}:{text:e.method}}))})',
    );
    assert.match(
      await execute(root, ["node", "demo.cjs"], signal, {
        name: "list",
        args: {},
      }),
      /tools\/list/,
    );
    assert.match(
      await execute(root, ["node", "demo.cjs"], signal, {
        name: "test",
        args: {},
      }),
      /tools\/call/,
    );
    assert.equal(readFileSync(outside, "utf8"), "outside");
  },
);

test("a cancelled approval never commits and cannot be replayed", async (t) => {
  const root = fixture(t),
    box = new Toolbox(),
    ctrl = new AbortController();
  box.configure(root, { edit: "ask" });
  const action = box.perform(
    {
      tool: "edit",
      path: "sample.txt",
      old: "first",
      text: "late",
      name: "",
      url: "",
      args: {},
      argv: [],
    },
    ctrl.signal,
  );
  const key = box.pending!.key;
  ctrl.abort();
  await assert.rejects(action);
  assert.throws(() => box.decide(key, true));
  assert.equal(read(root, "sample.txt"), "first");
});

test("writing to a private reader stays offline without the tool protocol or a reusable session", async (t) => {
  const r = createRoom("writing", ["Codex"]);
  r.direct = "Codex";
  const box = new Toolbox();
  box.configure(fixture(t), { read: "allow" });
  const calls: string[] = [];
  const table = new Table(
    r,
    box.wrap(r, async (_who, prompt, session, _signal, _max, web) => {
      assert.equal(session, undefined);
      assert.equal(web, false);
      calls.push(prompt);
      return { id: "temporary", text: "保留最后一句" };
    }),
    () => {},
  );
  table.send(
    "看看 @Grok",
    "group",
    undefined,
    undefined,
    true,
    undefined,
    false,
    { article: "雨后山间", reader: "", studyTurn: { key: "a", kind: "聊聊" } },
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.length, 1);
  assert.match(calls[0], /雨后山间/);
  assert.doesNotMatch(calls[0], /客户端代办协议/);
  assert.equal(r.sessions.Codex, undefined);
  r.posts.push({ who: "你", text: "继续", time: Date.now() });
  assert.doesNotMatch(promptFor(r, "Codex"), /雨后山间/);
});
