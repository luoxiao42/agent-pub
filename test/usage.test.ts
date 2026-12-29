import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { tokens, Usage } from "../src/usage.ts";
import { decodeCodex, decodeGemini } from "../src/cli.ts";
import { createRoom, Table } from "../src/room.ts";

test("provider totals exclude duplicated cached and reasoning subtotals", () => {
  const codex = decodeCodex(
    [
      { type: "thread.started", thread_id: "mock" },
      { type: "item.completed", item: { type: "agent_message", text: "ok" } },
      {
        type: "turn.completed",
        usage: {
          input_tokens: 99,
          output_tokens: 12,
          cached_input_tokens: 70,
          reasoning_output_tokens: 8,
        },
      },
    ]
      .map((x) => JSON.stringify(x))
      .join("\n"),
  );
  assert.deepEqual(codex.usage, {
    input: 99,
    output: 12,
    total: 111,
    cached: 70,
    reasoning: 8,
  });
  const gemini = decodeGemini(
    JSON.stringify({
      event: "result",
      result: {
        conversation_id: "mock",
        status: "SUCCESS",
        response: "ok",
        usageMetadata: {
          promptTokenCount: 21,
          candidatesTokenCount: 5,
          totalTokenCount: 30,
        },
      },
    }),
    false,
  );
  assert.deepEqual(gemini.usage, { input: 21, output: 5, total: 30 });
  assert.equal(tokens({ total_tokens: -1 }), undefined);
  assert.equal(tokens({ input_tokens: 100 }), undefined);
  assert.equal(
    tokens({ prompt_tokens: 10, completion_tokens: 2, total_tokens: 11 }),
    undefined,
  );
});

test("usage separates rooms, models, day, missing counts and removed history", async () => {
  const db = new DatabaseSync(":memory:");
  const ledger = new Usage(db);
  const signal = new AbortController().signal;
  const call = (room: string, model: string, total?: number) =>
    ledger.track(room, async () => ({
      id: "",
      model,
      usage: tokens({ total_tokens: total }),
      text: "yes",
    }))("Example", "hi", undefined, signal);
  await call("a", "one", 15);
  await call("a", "one", 20);
  await call("a", "one");
  await call("a", "two", 8);
  db.exec("UPDATE token_usage SET day='2000-01-01'");
  await call("b", "one", 5);
  const stats = new Usage(db).summary("a");
  assert.equal(stats.room.length, 2);
  assert.equal(stats.room[0].total, 35);
  assert.equal(stats.room[0].calls, 3);
  assert.equal(stats.room[0].reported, 2);
  assert.equal(stats.room[0].input, null);
  assert.ok(Number(stats.room[0].estimated) > 0);
  assert.equal(stats.all[0].total, 40);
  assert.equal(stats.today[0].total, 5);
  ledger.remove("a");
  assert.equal(ledger.summary("b").all.length, 1);
  assert.equal(ledger.summary("b").all[0].total, 5);
  db.close();
});

test("rare catchphrases follow persona, allow a single tease, and cool down", () => {
  const r = createRoom("demo");
  const t = new Table(
    r,
    async () => ({ text: "ok", id: "" }),
    () => {},
  );
  t.quirkRandom = () => 0.5;
  assert.equal(t.aside("Codex"), "");
  t.quirkRandom = () => 0;
  assert.match(t.aside("Codex"), /稳稳地接住你/);
  assert.equal(t.aside("Grok"), "");
  r.posts.push({ who: "Codex", role: "GPT", text: "我稳稳地接住你", time: 0 });
  assert.equal(t.aside("Codex"), "");
  assert.match(t.aside("Grok"), /调侃/);
  assert.equal(t.aside("Grok"), "");
  t.quirkOffered = false;
  assert.equal(t.aside("Grok"), "");
  r.since = r.posts.length;
  r.profiles.Grok.role = "豆姐";
  assert.match(t.aside("Grok"), /最不绕弯/);
});
test("late usage is recorded once and cannot revive deleted rooms", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE rooms(id TEXT PRIMARY KEY); INSERT INTO rooms VALUES ('a'),('b')",
  );
  const ledger = new Usage(db);
  const delayed = Promise.withResolvers<{ usage: { total: number } }>();
  for (const room of ["a", "b"]) {
    const run = ledger.track(room, async () => ({
      id: "",
      text: "ready",
      deferredUsage: delayed.promise,
    }));
    assert.equal(
      (await run("Grok", "hi", undefined, new AbortController().signal)).text,
      "ready",
    );
  }
  assert.equal(ledger.summary("a").all.length, 0);
  db.exec("DELETE FROM rooms WHERE id='b'");
  delayed.resolve({ usage: { total: 22 } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(ledger.summary("a").all[0].total, 22);
  assert.equal(ledger.summary("b").room.length, 0);
  db.close();
});

test("detail coverage does not change old totals or turn missing data into zero", async () => {
  const db = new DatabaseSync(":memory:");
  const usage = new Usage(db);
  db.exec(
    "INSERT INTO token_usage VALUES('a','2020-01-01','Example','',1,1,50,10,60,0)",
  );
  for (const raw of [
    {
      inputTokens: 50,
      outputTokens: 10,
      cachedReadTokens: 20,
      reasoningTokens: 4,
    },
    {
      promptTokenCount: 50,
      candidatesTokenCount: 5,
      totalTokenCount: 60,
      thoughtsTokenCount: 5,
      cachedContentTokenCount: 10,
    },
    { prompt_tokens: 50, completion_tokens: 10, prompt_cache_hit_tokens: 25 },
    {
      prompt_tokens: 50,
      completion_tokens: 10,
      prompt_tokens_details: { cached_tokens: 0 },
      completion_tokens_details: { reasoning_tokens: 2 },
    },
    {
      input_tokens: 50,
      output_tokens: 10,
      cached_input_tokens: 51,
      reasoning_output_tokens: -5,
    },
  ]) {
    await usage.track("a", async () => ({
      text: "x",
      id: "",
      usage: tokens(raw),
    }))("Example", "x", undefined, new AbortController().signal);
  }
  const row = usage.summary("a").all[0];
  assert.equal(row.total, 360);
  assert.equal(row.calls, 6);
  assert.equal(row.cached, 55);
  assert.equal(row.cacheCalls, 4);
  assert.equal(row.reasoning, 11);
  assert.equal(row.reasoningCalls, 3);
  usage.remove("a");
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM token_details").get()?.n,
    0,
  );
  db.close();
});
