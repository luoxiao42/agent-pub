import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { createRoom, Table, promptFor } from "../src/room.ts";
import { bubbles, choose } from "../src/free.ts";
import { validateProfiles } from "../src/profiles.ts";

function setup(replies: string[], members = ["Codex", "Grok", "Gemini"]) {
  const r = createRoom("test", members);
  const calls: string[] = [];
  const t = new Table(
    r,
    async (who) => {
      calls.push(who);
      return { id: who, text: replies.shift() ?? "[SILENT]" };
    },
    () => {},
    60000,
  );
  t.bubbleDelay = () => 60000;
  t.random = () => 0.4;
  return { r, t, calls };
}
test("free: first ready wins, replies interleave, quotes use launch history", async (ctx) => {
  ctx.mock.timers.enable({ apis: ["setTimeout"] });
  const { r, t } = setup([], ["Codex", "Grok"]);
  const slow = Promise.withResolvers<{ id: string; text: string }>();
  const fast = Promise.withResolvers<{ id: string; text: string }>();
  const calls: string[] = [];
  t.run = async (who) => {
    calls.push(who);
    if (calls.length > 2) return { id: "", text: "[SILENT]" };
    return who === "Codex" ? slow.promise : fast.promise;
  };
  t.send("@Codex @Grok 在吗", "free");
  await tick();
  assert.deepEqual(calls, ["Codex", "Grok"]);
  fast.resolve({ id: "one", text: "嗯|||等下" });
  await tick();
  assert.equal(r.posts[1].who, "Grok");
  assert.doesNotMatch(JSON.stringify(r), /等下/);
  slow.resolve({ id: "two", text: "[REPLY:2] 哈哈" });
  await tick();
  assert.equal(r.posts[2].quote, 0);
  assert.equal(r.sessions.Codex?.read, 1);
  ctx.mock.timers.tick(60000);
  assert.deepEqual(
    r.posts.map((p) => p.text),
    ["@Codex @Grok 在吗", "嗯", "哈哈", "等下"],
  );
  assert.match(promptFor({ ...r, sessions: {} }, "Codex"), /#1 · "群主"/);
  assert.equal(promptFor(r, "Codex").match(/在吗/g)?.length, 1);
  assert.match(promptFor(r, "Codex"), /#2 · "Grok"/);
  assert.doesNotMatch(promptFor(r, "Codex"), /现在轮到你/);
  t.end("done");
});
test("free: pause buffers finished tasks, resumes in completion order, new input cancels old work", async () => {
  const { r, t } = setup([]);
  const pending = Array.from({ length: 3 }, () =>
    Promise.withResolvers<{ id: string; text: string }>(),
  );
  const signals: AbortSignal[] = [];
  t.run = async (_who, _prompt, _id, signal) =>
    pending[signals.push(signal) - 1].promise;
  t.send("大家在吗", "free");
  await tick();
  t.pause();
  pending[1].resolve({ id: "B", text: "先到|||不再发" });
  pending[0].resolve({ id: "A", text: "后到" });
  await tick();
  assert.equal(r.posts.length, 1);
  assert.doesNotMatch(JSON.stringify(r), /先到/);
  await t.start();
  assert.deepEqual(
    r.posts.slice(1).map((p) => p.text),
    ["先到", "后到"],
  );
  t.send("插话", 0);
  assert.ok(signals[2].aborted);
  pending[2].resolve({ id: "C", text: "过期" });
  await tick();
  assert.doesNotMatch(JSON.stringify(r), /过期|不再发/);
  assert.equal(t.parallel.tasks.size, 0);
});
test("free: failed engine cannot block the others or get retried", async () => {
  const { r, t } = setup([], ["Codex", "Grok"]);
  t.run = async (who) => {
    if (who === "Codex") throw Error("限流");
    return { id: "", text: "还在" };
  };
  t.send("hi", "free");
  await tick();
  assert.equal(r.posts[1].text, "还在");
  assert.match(r.note, /限流/);
  assert.equal(r.phase, "idle");
});
test("free: interruption and restart discard unpublished text and its CLI session", async () => {
  const { r, t } = setup(["来了|||秘密"], ["Codex"]);
  t.send("问", "free");
  await tick();
  const restored = structuredClone(r);
  new Table(restored, t.run, () => {});
  assert.equal(restored.phase, "idle");
  assert.equal(restored.sessions.Codex, undefined);
  t.send("改主意了", 0);
  await t.start();
  assert.equal(r.sessions.Codex, undefined);
  assert.equal(t.parallel.tasks.size, 0);
  assert.doesNotMatch(JSON.stringify(r), /秘密/);
});
test("free: silent members never appear or get polled twice on unchanged input", async () => {
  const { r, t, calls } = setup(["[SILENT]", "[PASS]", "[SILENT]"]);
  t.send("@Gemini @Grok", "free");
  await tick();
  await t.start();
  await t.start();
  assert.deepEqual(calls, ["Gemini", "Grok"]);
  assert.equal(r.sessions.Gemini?.read, 1);
  assert.equal(r.posts.length, 1);
  assert.equal(r.phase, "idle");
});
test("free: zero talk, explicit mentions, cooldown, quiet stop and profile validation", async () => {
  const { r, t, calls } = setup(["[NEED_HUMAN] 谁定？"]);
  for (const p of Object.values(r.profiles)) p.talk = 0;
  t.send("有人吗", "free");
  assert.equal(calls.length, 0);
  t.send("@Gemini", "free");
  await tick();
  assert.equal(r.note, "等待你决定");
  assert.equal(r.posts.at(-1)?.text, "谁定？");
  r.profiles.Gemini.talk = 100;
  r.profiles.Grok.talk = 100;
  r.left = 4;
  assert.equal(
    choose(r, [], () => 0.35),
    "Grok",
  );
  r.left = 1;
  assert.equal(
    choose(r, [], () => 0.99),
    undefined,
  );
  assert.equal(choose(r, ["Codex"]), "Codex");
  r.profiles.Codex.talk = 101;
  assert.throws(() => validateProfiles(r.profiles));
});
test("free: cap model calls, even with consecutive bubbles", async (ctx) => {
  ctx.mock.timers.enable({ apis: ["setTimeout"] });
  const { t, r, calls } = setup(
    Array.from({ length: 6 }, (_, i) => i + "|||嗯 @Grok @Gemini @Codex"),
  );
  t.random = () => 0;
  t.send("开始", "free");
  await tick();
  for (let i = 0; i < 6; i++) {
    ctx.mock.timers.tick(60000);
    await tick();
  }
  assert.equal(calls.length, 6);
  assert.equal(r.posts.length, 13);
  assert.equal(r.phase, "idle");
});
test("free: no invalid, future or forgotten quotes, at most three bubbles", () => {
  const r = createRoom("test");
  r.posts = [
    { who: "你", text: "old", time: 1 },
    { who: "你", text: "new", time: 2 },
  ];
  r.since = 1;
  assert.deepEqual(
    bubbles(r, "[REPLY:1] 旧|||[REPLY:2] 新|||[REPLY:3] 未来|||多余"),
    [
      { text: "旧", quote: undefined },
      { text: "新", quote: 1 },
      { text: "未来", quote: undefined },
    ],
  );
});
test("free: two concurrent by default, @全体 expands, skip targets only one", async () => {
  const { r, t } = setup([]);
  r.members.push("extra");
  r.profiles.extra = { ...r.profiles.Grok, alias: "四号" };
  const runs: AbortSignal[] = [];
  t.run = (_who, _prompt, _id, signal) => {
    runs.push(signal);
    return new Promise(() => {});
  };
  t.send("随便聊", "free");
  await tick();
  assert.equal(r.active.length, 2);
  t.send("@全体 来聊", "free");
  await tick();
  assert.ok(runs.slice(0, 2).every((s) => s.aborted));
  assert.equal(r.active.length, 4);
  t.skip();
  assert.equal(r.active.length, 3);
  assert.ok(runs[2].aborted);
  assert.ok(runs.slice(3).every((s) => !s.aborted));
  t.end("结束");
  assert.ok(runs.every((s) => s.aborted));
});

test("invited host opens alone before the rest hear the question", async () => {
  const { r, t, calls } = setup(["谁把冰箱搬走了？"]);
  t.send(
    "@Grok 你开个头",
    "free",
    undefined,
    undefined,
    false,
    undefined,
    true,
  );
  assert.deepEqual(r.active, ["Grok"]);
  await tick();
  assert.equal(r.posts[1].who, "Grok");
  assert.deepEqual(new Set(calls.slice(1)), new Set(["Codex", "Gemini"]));
  assert.equal(r.phase, "idle");
});

test("free: one listener for reactions, named and quoted replies; an explicit handoff still works", async () => {
  for (const message of ["哈哈哈！", "收到", "谢谢大家", "@Grok 问个事"]) {
    const { t, calls } = setup(["收到"]);
    t.send(message, "free");
    await tick();
    assert.equal(calls.length, 1);
    if (message.startsWith("@")) assert.equal(calls[0], "Grok");
    t.send("展开说", "free", 1);
    await tick();
    assert.deepEqual(calls, [calls[0], calls[0]]);
  }
  const { t, calls } = setup(["问问 @Gemini", "好的"]);
  t.send("@Grok 你说呢", "free");
  await tick();
  assert.deepEqual(calls, ["Grok", "Gemini"]);
});

test("free: local stop isn't retried when the last task finishes", async () => {
  const { t, r, calls } = setup(["一", "二"]);
  let draws = 0;
  t.random = () => (++draws <= 4 ? 0.99 : 0);
  t.send("真的吗？", "free");
  await tick();
  assert.equal(draws, 4);
  assert.equal(calls.length, 2);
  assert.equal(r.phase, "idle");
});
