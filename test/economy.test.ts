import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { DatabaseSync } from "node:sqlite";
import { createRoom, Table, type Runner } from "../src/room.ts";
import { leanFlags } from "../src/cli.ts";
import { tokens, turnUsage, Usage } from "../src/usage.ts";
import { Limits } from "../src/limits.ts";
import { Toolbox } from "../src/tools.ts";
import { lookupIntent, preferredResearcher } from "../src/research.ts";
import { groupHistory } from "../src/history.ts";
import { createWork, workPrompt } from "../src/work.ts";

test("Codex cumulative counters contribute only the current turn; invalid details stay unknown", () => {
  const a = { input: 8513, output: 7, cached: 6656, total: 8520 };
  const b = { input: 17049, output: 14, cached: 15166, total: 17063 };
  assert.deepEqual(turnUsage(b, a), {
    input: 8536,
    output: 7,
    cached: 8510,
    total: 8543,
  });
  assert.equal(turnUsage(a, b), undefined);
  assert.equal(turnUsage(b), undefined);
  assert.equal(turnUsage({ ...b, cached: b.input }, a)?.cached, undefined);
  assert.deepEqual(
    tokens({
      input_tokens: 100,
      output_tokens: 20,
      cache_read_tokens: 60,
      thinking_tokens: 12,
    }),
    { input: 100, output: 20, cached: 60, reasoning: 12, total: 120 },
  );
  assert.equal(
    tokens({ input_tokens: 100, output_tokens: 20, cache_read_tokens: 101 })
      ?.cached,
    undefined,
  );
  assert.deepEqual(
    leanFlags("Codex", " --no-read-memories\n --no-subagents-v2"),
    ["--no-read-memories"],
  );
  assert.deepEqual(leanFlags("Grok", "--no-memory --no-plan"), ["--no-memory"]);
});
test("unsuccessful attempts have no invented token costs and cannot revive a removed room", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE rooms(id TEXT PRIMARY KEY); INSERT INTO rooms VALUES('a')",
  );
  const u = new Usage(db);
  const run = u.track("a", async () => {
    throw Error("failed");
  });
  await assert.rejects(
    run("Grok", "", undefined, new AbortController().signal),
  );
  await assert.rejects(run("Grok", "", undefined, AbortSignal.abort()));
  const stats = u.summary("a");
  assert.equal(stats.room.length, 0);
  assert.equal(stats.incomplete.room?.cancelled, 1);
  assert.equal(stats.incomplete.today?.failed, 1);
  db.exec("DELETE FROM rooms");
  u.remove("a");
  await assert.rejects(
    run("Grok", "", undefined, new AbortController().signal),
  );
  assert.equal(u.summary("a").incomplete.all?.failed, 0);
  db.close();
});

function chat(run: Runner) {
  const r = createRoom("demo", ["Grok", "Gemini", "Codex"]);
  const t = new Table(r, new Limits().wrap(run), () => {});
  t.random = () => 0.999;
  t.quirkRandom = () => 1;
  t.channel = (a) =>
    a === "Grok" || a === "Gemini" || a === "Codex" ? a : undefined;
  const send = async (text: string, web = true) => {
    t.send(text, "free", undefined, undefined, web);
    await tick();
    assert.equal(r.phase, "idle", r.note);
  };
  return { r, t, send };
}
test("ordinary text resumes through a one-off lookup; five text turns force a clean prefix", async () => {
  const calls: Parameters<Runner>[] = [];
  const { r, send } = chat(async (...args) => {
    calls.push(args);
    return {
      id: args[2] ?? "s" + calls.length,
      text: "答" + calls.length,
      counter: { total: calls.length * 100 },
    };
  });
  r.memory = "固定偏好";
  await send("@Grok 你好");
  await send("@Grok 搜一下 X 上的原帖");
  await send("@Grok 你刚说什么");
  assert.deepEqual(
    calls.map((c) => [c[0], c[2], c[5]]),
    [
      ["Grok", undefined, false],
      ["Grok", undefined, true],
      ["Grok", "s1", false],
    ],
  );
  assert.equal(calls[2][8]?.counter?.total, 100);
  assert.match(calls[0][1], /固定偏好/);
  assert.doesNotMatch(calls[2][1], /固定偏好|你好/);
  assert.match(calls[2][1], /答2/);
  assert.ok(calls[2][1].length < calls[0][1].length / 2);
  for (let i = 0; i < 4; i++) await send("@Grok 接着说" + i);
  assert.equal(calls[5][2], "s1");
  assert.equal(calls[6][2], undefined);
  assert.match(calls[6][1], /固定偏好/);
});
test("local intent routing respects mentions, search opt-outs and specialist selection", async () => {
  const calls: Parameters<Runner>[] = [];
  const { send } = chat(async (...args) => {
    calls.push(args);
    return { id: "", text: "[SILENT]" };
  });
  assert.equal(lookupIntent("不要上网查一下"), "off");
  assert.equal(
    preferredResearcher("查中文资料", ["Grok", "DeepSeek"], (a) =>
      a === "Grok" ? "Grok" : "DeepSeek",
    ),
    "DeepSeek",
  );
  await send("帮我查一下官方 API 文档");
  assert.deepEqual(
    calls.filter((c) => c[5]).map((c) => c[0]),
    ["Codex"],
  );
  calls.length = 0;
  await send("@Gemini 搜一下 X");
  await send("@Grok 不要搜最新新闻");
  await send("@Grok 搜一下天气", false);
  assert.deepEqual(
    calls.map((c) => [c[0], c[5]]),
    [
      ["Gemini", true],
      ["Grok", false],
      ["Grok", false],
    ],
  );
});
test("two concurrent requests for a lookup share a single extra slot", async () => {
  const calls: Parameters<Runner>[] = [];
  const { r, send } = chat(async (...args) => {
    calls.push(args);
    return { id: "test", text: args[5] ? "结果" : "[NEED_WEB]" };
  });
  await send("@Grok @Gemini 这事靠谱吗");
  assert.equal(calls.length, 3);
  assert.equal(calls.filter((c) => c[5]).length, 1);
  assert.equal(calls[2][2], undefined);
  assert.equal(r.posts.length, 2);
  assert.equal(r.posts[1].text, "结果");
});
test("API prefixes stay stable over a history block; private data stays out of system", async () => {
  const r = createRoom("test", ["Sample"]);
  r.profiles.Sample = { ...r.profiles.Grok, alias: "CUSTOM" };
  r.memory = "SECRET";
  r.free = true;
  for (let i = 0; i < 13; i++)
    r.posts.push({ who: "你", text: "m" + i, time: i });
  const prefix = groupHistory(r, 0, 12, 2000, true);
  r.posts.push({ who: "你", text: "m13", time: 13 });
  assert.ok(groupHistory(r, 0, 13, 2000, true).startsWith(prefix + "\n"));
  const calls: Parameters<Runner>[] = [];
  const t = new Table(
    r,
    async (...args) => {
      calls.push(args);
      return { text: "ok", id: "" };
    },
    () => {},
  );
  await t.chat("Sample", new AbortController().signal);
  assert.ok(calls[0][8]?.system);
  assert.doesNotMatch(calls[0][8]!.system!, /SECRET|CUSTOM|m13/);
  assert.match(calls[0][1], /SECRET/);
});
test("private tool sessions carry deltas only and never bridge a web or subsequent user turn", async () => {
  for (const web of [true, false]) {
    const r = createRoom("test", ["Codex"]);
    r.direct = "Codex";
    r.posts = [{ who: "你", text: "test", time: 0 }];
    const box = new Toolbox();
    box.rules = { list: "allow" };
    box.perform = async () => "folder";
    const calls: Parameters<Runner>[] = [];
    const run = box.wrap(r, async (...args) => {
      calls.push(args);
      return {
        id: "session" + calls.length,
        counter: { total: 100 * calls.length },
        text: calls.length % 3 === 0 ? "done" : '{"tool":"list","path":"."}',
      };
    });
    for (let i = 0; i < 2; i++) {
      const result = await run(
        "Codex",
        "first question",
        undefined,
        new AbortController().signal,
        undefined,
        web,
      );
      assert.equal(result.id, "");
    }
    assert.equal(calls[1][2], web ? undefined : "session1");
    assert.equal(calls[1][1].includes("first question"), web);
    assert.equal(calls[2][2], "session2");
    assert.equal(calls[2][8]?.counter?.total, 200);
    assert.doesNotMatch(calls[2][1], /first question/);
    assert.match(calls[2][1], /folder/);
    assert.equal(calls[3][2], undefined);
  }
});
test("editing keeps source, current text and objections without old intermediate copies", () => {
  const r = createRoom("draft");
  const w = createWork(r, {
    mode: "edit",
    title: "test",
    goal: "test",
    source: "最初句子\n不动的句子",
    lead: "Codex",
    seats: r.members.map((who) => ({ who, role: who })),
  });
  w.stage = "交叉验收";
  w.versions = ["临时句子", "最终句子"].map((text) => ({
    label: "v",
    note: "",
    edits: [{ line: 1, text, why: "调整" }],
  }));
  w.results = ["[PASS] 已通过", "[REVISE] 还需修改"].map((text) => ({
    who: "Grok",
    stage: "交叉验收",
    text,
    round: 1,
  }));
  const prompt = workPrompt(w, "Grok");
  assert.match(prompt, /最初句子/);
  assert.match(prompt, /还需修改/);
  assert.equal(prompt.match(/最终句子/g)?.length, 1);
  assert.doesNotMatch(prompt, /临时句子|已通过/);
});
