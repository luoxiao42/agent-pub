import test from "node:test";
import assert from "node:assert/strict";
import { createRoom, promptFor } from "../src/room.ts";
import { groupHistory } from "../src/history.ts";

function thread() {
  const r = createRoom("test");
  r.free = true;
  for (let i = 1; i <= 20; i++)
    r.posts.push({
      who: i === 1 || i === 20 ? "你" : "Grok",
      text: "message-" + i + "!",
      time: i,
    });
  return r;
}

test("free and one round select different windows, keep stable references and a single copy of quoted text", () => {
  const r = thread();
  r.posts[19].quote = 16;
  r.posts[18].quote = 16;
  const render = () => promptFor(r, "Codex");
  const free = render();
  assert.match(free, /#1 · "群主"/);
  assert.doesNotMatch(free, /message-8!/);
  assert.match(free, /message-9!/);
  assert.equal(free.match(/message-17!/g)?.length, 1);
  assert.equal(free.match(/回复 #17/g)?.length, 2);
  r.free = false;
  r.group = true;
  const group = render();
  assert.doesNotMatch(group, /message-1!|message-12!/);
  assert.match(group, /message-13!/);
  assert.match(group, /#20 · "群主" 回复 #17/);
  r.sessions.Codex = { id: "fresh", read: 19 };
  assert.doesNotMatch(render(), /message-19!/);
  assert.match(render(), /message-17!/);
});

test("out-of-window quotes appear once; a reset also forgets the opener and its quotes", () => {
  const r = thread();
  r.posts[19].quote = 1;
  r.posts[18].quote = 1;
  r.posts[1].text = "old-secret" + "x".repeat(500);
  const p = promptFor(r, "Codex");
  assert.equal(p.match(/old-secret/g)?.length, 1);
  assert.doesNotMatch(p, /x{361}/);
  r.since = 2;
  assert.doesNotMatch(promptFor(r, "Codex"), /old-secret|message-1!|回复 #2\D/);
});

test("a burst cannot evict the current question; small limits also fit JSON-escaped text", () => {
  const r = thread();
  for (let i = 0; i < 15; i++)
    r.posts.push({
      who: "Grok",
      text: "answer" + i + "a".repeat(900),
      time: 21 + i,
    });
  const p = groupHistory(r, 0, 19, 18000);
  assert.ok(p.length <= 6000);
  assert.match(p, /message-20!/);
  assert.match(p, /answer14/);
  r.posts[19].text = "Q" + '"'.repeat(2000);
  const clipped = groupHistory(r, 0, 19, 1000);
  assert.ok(clipped.length <= 1000 && clipped.length > 980);
  assert.match(JSON.parse(clipped.split("　")[1]), /^Q/);
});

test("image text retains its own budget and never includes a photo key", () => {
  const r = thread();
  r.posts[19].text = "x".repeat(2900);
  r.posts[19].photo = {
    ocr: "y".repeat(3400) + "end-of-ocr",
    key: "not-public",
    readers: [],
  };
  const p = promptFor(r, "Codex", 7000);
  assert.match(p, /end-of-ocr/);
  assert.doesNotMatch(p, /not-public/);
});
