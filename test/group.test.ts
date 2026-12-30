import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { Table, createRoom, promptFor, mentions, agents } from "../src/room.ts";
import { validateProfiles, voices } from "../src/profiles.ts";
import { Limits } from "../src/limits.ts";
test("multi-mention, alias, reply and member-directed turns", async () => {
  const r = createRoom("demo", [...agents]);
  r.profiles.Gemini.alias = "小星";
  const t = new Table(
    r,
    async (who) => ({ id: who, text: who === "Grok" ? "问问 @小星" : "收到" }),
    () => {},
  );
  assert.deepEqual(mentions(r, "a@codex.example 试试 @小星，@Grok！@小星"), [
    "Gemini",
    "Grok",
  ]);
  t.send("请 @小星 和 @Grok 接力", 3);
  await tick();
  await t.start();
  await t.start();
  assert.deepEqual(
    r.posts.map((p) => p.who),
    ["你", "Gemini", "Grok", "Gemini"],
  );
  t.send("再说一遍", 1, 2);
  await tick();
  assert.equal(r.posts.at(-1)?.who, "Grok");
  assert.throws(() => t.send("quote", 1, 500));
});
test("pinned room memory, personality, guest attribution, reset boundary", async () => {
  const r = createRoom("demo");
  const t = new Table(
    r,
    async (who) => ({ id: who, text: "ok" }),
    () => {},
  );
  r.profiles.Codex.style = "用粤语";
  t.configure(r.members, r.profiles, "称呼群主为掌柜");
  t.send("秘密旧文", 0, undefined, "Muse");
  assert.equal(r.posts[0].manual, true);
  const full = promptFor(r, "Codex");
  for (const s of ["用粤语", "掌柜", "秘密旧文", "Muse"])
    assert.ok(full.includes(s));
  t.configure(r.members, r.profiles, "", true);
  t.send("新消息", 0);
  const prompt = promptFor(r, "Codex");
  assert.ok(
    !prompt.includes("秘密旧文") &&
      !prompt.includes("掌柜") &&
      prompt.includes("用粤语"),
  );
  assert.ok(!promptFor(createRoom("other"), "Codex").includes("用粤语"));
});
test("aliases cannot impersonate other members", () => {
  const r = createRoom("demo");
  r.profiles.Codex.alias = "grok";
  assert.throws(() => validateProfiles(r.profiles));
});
test("single participant never replies to itself; missing member rejected", async () => {
  const r = createRoom("demo", ["Gemini"]);
  const t = new Table(
    r,
    async (who) => ({ id: who, text: "hi" }),
    () => {},
  );
  assert.throws(() => t.send("@Codex hello", 1));
  t.send("hi", 6);
  await tick();
  assert.equal(r.phase, "idle");
  assert.equal(r.posts.length, 2);
});
test("only overlaps and provider cooldowns block calls across rounds", async () => {
  let now = 0;
  const l = new Limits(() => now);
  const wait = Promise.withResolvers<{ id: string; text: string }>();
  const run = l.wrap(() => wait.promise),
    s = new AbortController().signal;
  const first = run("Grok", "", undefined, s);
  await assert.rejects(run("Grok", "", undefined, s), /其他话题/);
  wait.resolve({ id: "x", text: "ok" });
  await first;
  // Multiple rounds can exceed the old shared minute and hour caps.
  for (let i = 0; i < 40; i++)
    await run(i % 2 ? "Grok" : "Gemini", "", undefined, s);
  now = 61000;
  await assert.rejects(
    l.wrap(async () => {
      throw Error("用量受限");
    })("Gemini", "", undefined, s),
  );
  await assert.rejects(run("Gemini", "", undefined, s), /冷却/);
  await run("Grok", "", undefined, s);
  now += 901000;
  await run("Gemini", "", undefined, s);
});
test("do not send manual guest mentions or partial invitations to another model", () => {
  const t = new Table(
    createRoom("新话题"),
    async () => {
      throw Error("unexpected call");
    },
    () => {},
  );
  for (const message of ["@Grok Bot hi", "@Muse hi", "@Grok @Codex 讨论"])
    assert.throws(() => t.send(message, 1));
  assert.equal(t.r.posts.length, 0);
});
test("Chinese mentions do not require spaces, and interrupted jobs drain before reusing a slot", async () => {
  const r = createRoom("test");
  assert.deepEqual(mentions(r, "请@Grok看看 @Codex你接 @GrokX"), [
    "Grok",
    "Codex",
  ]);
  const limits = new Limits();
  const first = new AbortController(),
    finish = Promise.withResolvers<void>();
  let calls = 0;
  const run = limits.wrap(async () => {
    if (++calls === 1) await finish.promise;
    return { text: "ok", id: "s" };
  });
  const old = run("Grok", "", undefined, first.signal);
  first.abort();
  const fresh = run("Grok", "", undefined, new AbortController().signal);
  assert.equal(calls, 1);
  finish.resolve();
  await Promise.all([old, fresh]);
  assert.equal(calls, 2);
});
test("group mode gives everyone exactly one turn, even if AI mentions another person", async () => {
  const r = createRoom("group", [...agents]);
  const t = new Table(
    r,
    async (who) => ({ text: "@Codex " + who, id: "" }),
    () => {},
  );
  t.send("聊聊", "group");
  await tick();
  assert.deepEqual(
    r.posts.slice(1).map((p) => p.who),
    ["Codex", "Grok", "Gemini"],
  );
  assert.equal(r.left, 0);
  t.send("@Grok 单独问", "group");
  await tick();
  assert.equal(r.left, 0);
  assert.equal(r.posts.at(-1)?.who, "Grok");
  t.send("引用", "group", 3);
  await tick();
  assert.equal(r.posts.at(-1)?.who, "Gemini");
  assert.equal(r.left, 0);
  assert.match(promptFor(r, "Grok"), /聊聊/);
});
test("mistyped mentions do not silently broadcast to all models", () => {
  const t = new Table(
    createRoom("room"),
    async () => {
      throw Error();
    },
    () => {},
  );
  assert.throws(() => t.send("@Claudeee hi", "group"), /未识别/);
  assert.equal(t.r.posts.length, 0);
});
test("conversational defaults, distinct turn boundaries and quoted replies", () => {
  const r = createRoom("闲聊");
  const t = new Table(
    r,
    async () => {
      throw Error();
    },
    () => {},
  );
  t.send("只准说一句，限30字", 0);
  t.send("换话题，展开说说", 0, 0);
  const text = promptFor(r, "Codex");
  assert.match(text, /此前 .*只准说一句/);
  assert.match(text, /这轮群主说 .*回复 .*换话题/);
  assert.doesNotMatch(text, /建议 100 字内/);
  assert.equal(validateProfiles(r.profiles).Codex.limit, 0);
  r.profiles.Codex.limit = 220;
  r.profiles.Codex.style = "偏爱方言";
  assert.match(promptFor(r, "Codex"), /建议 220 字内/);
  assert.match(promptFor(r, "Codex"), /偏爱方言/);
});

test("one round starts all participants together and publishes in completion order", async () => {
  const r = createRoom("parallel", [...agents]);
  const calls: string[] = [];
  const wait = new Map(
    agents.map((who) => [who, Promise.withResolvers<string>()]),
  );
  const t = new Table(
    r,
    async (who) => {
      calls.push(who);
      return { id: who, text: await wait.get(who)!.promise };
    },
    () => {},
  );
  t.send("聊聊", "group");
  await tick();
  assert.deepEqual(calls, agents);
  assert.deepEqual(r.active, agents);
  wait.get("Gemini")!.resolve("@Grok 先说|||再补一句");
  await tick();
  assert.equal(r.posts.at(-1)?.text, "@Grok 先说\n再补一句");
  assert.deepEqual(r.active, ["Codex", "Grok"]);
  t.pause();
  wait.get("Grok")!.resolve("第二");
  await tick();
  wait.get("Codex")!.resolve("第三");
  await tick();
  assert.equal(r.posts.length, 2);
  await t.start();
  assert.deepEqual(
    r.posts.map((p) => p.who),
    ["你", "Gemini", "Grok", "Codex"],
  );
  assert.deepEqual(calls, agents);
  assert.equal(r.phase, "idle");
  assert.equal(r.left, 0);
  assert.match(promptFor(r, "Codex"), /第二/);
});

test("one round deduplicates mentions, tolerates a failure and cancels stale replies", async () => {
  const r = createRoom("mentions", [...agents]);
  const pending = Promise.withResolvers<string>();
  const calls: string[] = [];
  const t = new Table(
    r,
    async (who) => {
      calls.push(who);
      if (who === "Grok") throw Error("timeout");
      return {
        id: who,
        text: who === "Codex" ? await pending.promise : "新回复",
      };
    },
    () => {},
  );
  t.send("@Codex @Grok @Codex", "group");
  await tick();
  assert.deepEqual(r.active, ["Codex"]);
  t.send("@Gemini @Grok", "group");
  await tick();
  pending.resolve("过期回复");
  await tick();
  assert.deepEqual(calls, ["Codex", "Grok", "Gemini", "Grok"]);
  assert.deepEqual(
    r.posts.map((p) => p.who),
    ["你", "你", "Gemini"],
  );
  assert.equal(r.phase, "idle");
  assert.match(r.note, /timeout/);
  assert.equal(r.sessions.Codex, undefined);
});

test("chat voice samples follow the selected role and stay out of history", () => {
  const r = createRoom("voice");
  const roles = Object.keys(voices) as (keyof typeof voices)[];
  for (const role of roles) {
    r.profiles.Codex.role = role;
    r.profiles.Codex.style = "偏爱方言";
    assert.equal(voices[role].length, role === "普通" ? 0 : 3);
    for (const free of [false, true]) {
      r.free = free;
      const prompt = promptFor(r, "Codex");
      assert.match(prompt, /偏爱方言/);
      for (const other of roles)
        for (const [, reply] of voices[other])
          assert.equal(prompt.includes(reply), other === role);
    }
  }
  assert.equal(r.posts.length, 0);
});

test("chat leaves room for longer replies and tones down repeated emoji", () => {
  for (const mode of ["free", "group", "relay"]) {
    const r = createRoom("chat");
    r.free = mode === "free";
    r.group = mode === "group";
    const prompt = () => promptFor(r, "Grok");
    assert.match(prompt(), /多说几句/);
    assert.match(prompt(), /偶尔特别想笑/);
    r.posts.push({ who: "Codex", text: "哈哈😂", time: 0 });
    assert.match(prompt(), /这条用文字聊/);
    r.since = 1;
    assert.match(prompt(), /偶尔特别想笑/);
    r.profiles.Grok.style = "别用表情";
    r.profiles.Grok.limit = 40;
    assert.match(prompt(), /别用表情/);
    assert.doesNotMatch(prompt(), /偶尔特别想笑/);
    assert.equal(prompt().match(/建议 40 字内/g)?.length, 1);
  }
});

test("manuscripts stay local, only the selected reader receives the snapshot once", async () => {
  const r = createRoom("demo");
  const calls: {
    who: string;
    prompt: string;
    session?: string;
    web?: boolean;
  }[] = [];
  const t = new Table(
    r,
    async (who, prompt, session, _signal, _max, web) => {
      calls.push({ who, prompt, session, web });
      return { id: "response", text: "ok" };
    },
    () => {},
  );
  r.manuscript = { revision: 1, text: "unpublished" };
  r.sessions.Codex = { read: 0, id: "old-session" };
  const article = "@Grok " + "正文".repeat(12000) + "快照结束";
  const send = () =>
    t.send(
      "请看 @Grok",
      "group",
      undefined,
      undefined,
      true,
      undefined,
      false,
      { article, reader: "Codex" },
    );
  send();
  assert.throws(send);
  await tick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].who, "Codex");
  assert.equal(calls[0].session, undefined);
  assert.equal(calls[0].web, false);
  assert.ok(calls[0].prompt.includes(article));
  assert.doesNotMatch(calls[0].prompt, /unpublished/);
  assert.equal(r.sessions.Codex, undefined);
  assert.equal(r.posts[0].article, article);
  const dm = createRoom("dm", ["Codex"]);
  dm.direct = "Codex";
  dm.sourceGroup = r.id;
  assert.doesNotMatch(
    promptFor(dm, "Codex", 18000, undefined, r),
    /快照结束|unpublished/,
  );
  t.send("接着闲聊", "group");
  await tick();
  assert.equal(calls.length, 3);
  for (const call of calls.slice(1))
    assert.doesNotMatch(call.prompt, /快照结束|unpublished/);
  r.direct = "Codex";
  assert.throws(send);
});
test("light chat starts fresh and keeps only recent history for a single reply", async () => {
  const r = createRoom("demo");
  const calls: string[] = [];
  const t = new Table(
    r,
    async (who, prompt, session, signal, max, web) => {
      assert.equal(session, undefined);
      assert.equal(web, false);
      calls.push(prompt);
      return { text: "fine", id: "ephemeral" };
    },
    () => {},
  );
  t.send("标记旧消息" + "旧".repeat(2500), 0);
  t.send("最近的消息", 0);
  r.sessions.Codex = { read: 2, id: "old" };
  t.send("@Codex 现在", "light", undefined, undefined, true);
  await tick();
  assert.equal(calls.length, 1);
  assert.match(calls[0], /最近的消息/);
  assert.doesNotMatch(calls[0], /标记旧消息/);
  assert.equal(r.sessions.Codex, undefined);
  assert.equal(r.phase, "idle");
});

test("writing uses the selected readers, never mentions in attached text, and tags replies only for the requested round", async () => {
  const r = createRoom("writing", ["Codex", "Grok"]);
  const calls: { who: string; prompt: string }[] = [];
  const t = new Table(
    r,
    async (who, prompt) => {
      calls.push({ who, prompt });
      return { id: "", text: "修改".repeat(3100) };
    },
    () => {},
  );
  const key = "test";
  t.send(
    "@Codex 改一下",
    "group",
    undefined,
    undefined,
    true,
    undefined,
    false,
    {
      article: "正文里有 @Grok 和一段未发表的文字",
      reader: "",
      studyTurn: { key, kind: "改写" },
    },
  );
  await tick();
  assert.deepEqual(
    calls.map((c) => c.who),
    ["Codex"],
  );
  assert.match(calls[0].prompt, /未发表的文字/);
  assert.equal(r.posts[1].writingKey, key);
  assert.equal(r.posts[1].text.length, 6200);
  t.send("@Grok 聊聊天", "group");
  await tick();
  assert.doesNotMatch(calls[1].prompt, /未发表的文字/);
  assert.equal(r.posts.at(-1)?.writingKey, undefined);
});
