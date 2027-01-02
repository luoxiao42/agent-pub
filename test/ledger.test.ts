import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoom, Table } from "../src/room.ts";
import { edit, recall, rest } from "../src/ledger.ts";
const add = {
  op: "add",
  kind: "分歧",
  key: "假设",
  body: "唯一经历",
  reason: "待验证",
  lane: "chat",
  who: "Codex",
  on: true,
};
function room() {
  const r = createRoom("测试");
  r.posts.push({ who: "你", text: "测试", time: 1 });
  return r;
}
test("ledger models, scope, CLI isolation and revoke", async () => {
  const r = room(),
    sent: string[] = [];
  const t = new Table(
    r,
    async (_who, p, id) => {
      sent.push(p);
      assert.equal(id, undefined);
      return { text: "好的", id: "tmp" };
    },
    () => {},
  );
  edit(r, add);
  await t.chat("Codex", new AbortController().signal);
  assert.equal(r.ledger[0].uses, 1);
  assert.match(sent[0], /唯一经历/);
  assert.equal(r.sessions.Codex, undefined);
  assert.equal(recall(r, "Grok"), "");
  assert.equal(recall(room(), "Codex"), "");
  edit(r, { op: "sleep", id: r.ledger[0].id });
  await t.chat("Codex", new AbortController().signal);
  assert.doesNotMatch(sent[1], /唯一经历/);
  edit(r, { op: "wake", id: r.ledger[0].id });
  t.configure(r.members, r.profiles, "", true);
  assert.deepEqual(r.ledger, []);
});
test("ledger study card stays separate and chat skips web, photo, light and work", () => {
  const r = room();
  edit(r, add);
  edit(r, { ...add, lane: "study", body: "稿件经验" });
  assert.doesNotMatch(recall(r, "Codex"), /稿件经验/);
  for (const opt of [
    { web: true },
    { light: true },
    { work: {} },
    { direct: "Grok" },
  ])
    assert.equal(recall(Object.assign(room(), r, opt), "Codex"), "");
  const p = r.posts[0];
  Object.assign(p, { photo: {} });
  assert.equal(recall(r, "Codex"), "");
  delete p.photo;
  p.article = "测试稿";
  assert.equal(recall(r, "Codex"), "");
  r.group = true;
  p.studyTurn = { key: "key", kind: "改写" };
  assert.match(recall(r, "Codex"), /稿件经验/);
  assert.doesNotMatch(recall(r, "Codex"), /唯一经历/);
});
test("ledger bounded whole rows, replacement, expiry, default off", () => {
  const r = room();
  edit(r, { ...add, on: false });
  assert.equal(recall(r, "Codex"), "");
  edit(r, add);
  const id = r.ledger[0].id;
  edit(r, { ...add, body: "新经历" });
  assert.doesNotMatch(recall(r, "Codex"), /唯一经历/);
  assert.throws(() => edit(r, { op: "wake", id }));
  edit(r, { op: "remove", id: r.ledger[0].id });
  assert.equal(recall(r, "Codex"), "");
  for (let i = 0; i < 10; i++)
    edit(r, { ...add, key: String(i), body: "测".repeat(160) });
  const out = recall(r, "Codex");
  assert.ok(Buffer.byteLength(out) <= 1000);
  assert.match(out, /测{160}/);
  for (let i = 0; i < 12; i++) r.posts.push(r.posts[0]);
  rest(r);
  assert.ok(recall(r, "Codex"));
  r.posts.push(r.posts[0]);
  rest(r);
  assert.equal(recall(r, "Codex"), "");
});
test("pre-upgrade rooms have no cards and tool-enabled DMs never attach them", async () => {
  const r = room();
  Reflect.deleteProperty(r, "ledger");
  r.members = ["Codex"];
  r.direct = "Codex";
  rest(r);
  assert.equal(recall(r, "Codex"), "");
  edit(r, add);
  const t = new Table(
    r,
    async (_, p) => {
      assert.doesNotMatch(p, /唯一经历/);
      return { text: "ok", id: "tmp" };
    },
    () => {},
  );
  t.toolsEnabled = () => true;
  await t.chat("Codex", new AbortController().signal);
  assert.equal(r.ledger[0].uses, undefined);
});
test("record-only messages still put a card to sleep", () => {
  const r = room();
  edit(r, add);
  const t = new Table(
    r,
    async () => {
      throw Error("unexpected call");
    },
    () => {},
  );
  for (let i = 0; i < 12; i++) t.send("note", 0);
  assert.equal(r.ledger[0].state, "on");
  t.send("note", 0);
  assert.equal(r.ledger[0].state, "sleep");
});
