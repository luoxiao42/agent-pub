import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { Table, createRoom, type Runner } from "../src/room.ts";
import { decodeCodex } from "../src/cli.ts";

function setup(run: Runner) {
  return new Table(createRoom("test"), run, () => {}, 60000);
}
test("alternate, resume only the same speaker and deliver unread messages", async () => {
  const order: string[] = [];
  const t = setup(async (who, prompt, id) => {
    order.push(who);
    if (order.length === 3) {
      assert.equal(id, "Codex");
      assert.ok(prompt.includes("Grok reply"));
      assert.ok(!prompt.includes("unique initial message"));
    }
    return { text: who + " reply", id: who };
  });
  t.send("unique initial message", 3);
  await tick();
  await t.start();
  await t.start();
  await t.start();
  assert.deepEqual(order, ["Codex", "Grok", "Codex"]);
  assert.equal(t.r.phase, "idle");
});
test("late responses cannot enter a new turn", async () => {
  const late = Promise.withResolvers<{ text: string; id: string }>();
  const t = setup(async (who) =>
    who === "Codex" ? late.promise : { text: "new", id: "g" },
  );
  t.send("old", 2);
  t.send("@Grok next", 1);
  await tick();
  late.resolve({ text: "stale", id: "c" });
  await tick();
  assert.equal(t.r.posts.length, 3);
  assert.equal(t.r.posts.at(-1)?.text, "new");
});
test("stop on two passes or request for human", async () => {
  for (const text of ["[PASS]", "[NEED_HUMAN] 请决定"]) {
    const t = setup(async () => ({ text, id: "session" }));
    t.send("topic", 6);
    await tick();
    await t.start();
    assert.equal(t.r.left, 0);
    assert.equal(t.r.phase, "idle");
    assert.equal(t.r.posts.length, text === "[PASS]" ? 3 : 2);
  }
});
test("error pauses with budget intact, resume retries, freeze cancels timer", async () => {
  let attempts = 0;
  const t = setup(async () => {
    if (!attempts++) throw Error("offline");
    return { text: "ok", id: "session" };
  });
  t.send("topic", 2);
  await tick();
  assert.equal(t.r.left, 2);
  assert.equal(t.r.note, "offline");
  await t.start();
  assert.equal(t.r.left, 1);
  t.pause();
  assert.equal(t.r.until, 0);
});
test("reject invalid budgets and blank messages", () => {
  const t = setup(async () => {
    throw Error();
  });
  assert.throws(() => t.send(" ", 2));
  assert.throws(() => t.send("topic", -1));
  assert.throws(() => t.send("topic", 21));
});
test("ignore nonfinal items and reject partial output", () => {
  const data = [
    { type: "thread.started", thread_id: "id" },
    { type: "item.completed", item: { type: "agent_message", text: "good" } },
    {
      type: "item.completed",
      item: { type: "agent_message", phase: "commentary", text: "internal" },
    },
  ]
    .map((x) => JSON.stringify(x))
    .join("\n");
  assert.throws(() => decodeCodex(data));
  assert.equal(decodeCodex(data + '\n{"type":"turn.completed"}').text, "good");
});
test("stop identical consecutive replies by the same participant", async () => {
  const t = setup(async (who) => ({ text: who, id: who }));
  t.send("topic", 6);
  await tick();
  await t.start();
  await t.start();
  assert.equal(t.r.left, 0);
  assert.match(t.r.note, /重复/);
});
test("restart pauses interrupted rooms and discards uncertain session", () => {
  const r = createRoom("restart");
  r.phase = "busy";
  r.sessions.Codex = { id: "stale", read: 1 };
  r.left = 2;
  new Table(
    r,
    async () => {
      throw Error();
    },
    () => {},
  );
  assert.equal(r.phase, "paused");
  assert.equal(r.sessions.Codex, undefined);
  assert.equal(r.left, 2);
});
