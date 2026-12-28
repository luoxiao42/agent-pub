import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { Limits } from "../src/limits.ts";
import { createRoom, Table, type Runner } from "../src/room.ts";
import {
  createWork,
  Workshop,
  revise,
  version,
  selectVersion,
} from "../src/work.ts";

function setup(run: Runner, mode: "edit" | "round" = "round") {
  const r = createRoom("稿子", ["Codex", "Grok", "Gemini"]);
  const t = new Table(r, run, () => {});
  r.work = createWork(r, {
    mode,
    title: "一",
    goal: "保留结尾",
    source: "开头〔1〕\n\n结尾\n### 资料与注释\n〔1〕链接",
    lead: "Codex",
    rounds: 2,
    seats: r.members.map((who) => ({ who, role: who + "的任务" })),
  });
  return { r, t, w: r.work, j: new Workshop(t, new Limits()) };
}
const result = (text: string) => ({ text, id: "private" });
const patch = (text: string, line = 1) =>
  JSON.stringify({
    note: "采纳读者意见",
    edits: [{ line, text, why: "更具体" }],
  });
test("roundtable hides the blind stage until all return and synthesizes two rounds", async () => {
  const slow = Promise.withResolvers<string>();
  const prompts: string[] = [];
  const { r, w, j } = setup(async (a, p, id) => {
    assert.equal(id, undefined);
    prompts.push(p);
    if (p.includes("当前阶段【独立思考】"))
      return result(a === "Grok" ? await slow.promise : "独立意见" + a);
    return result(p.includes("当前阶段【交叉讨论】") ? "反例" + a : "记录");
  });
  const done = j.start();
  await tick();
  assert.equal(r.posts.length, 0);
  assert.equal(w.pending.length, 2);
  slow.resolve("独立意见Grok");
  await done;
  assert.equal(w.status, "done");
  assert.equal(prompts.length, 7);
  for (const p of prompts.slice(0, 3)) assert.doesNotMatch(p, /独立意见/);
  for (const p of prompts.slice(3, 6)) {
    assert.match(p, /独立意见Grok/);
    assert.doesNotMatch(p, /反例Codex/);
  }
  assert.match(prompts[6], /反例Gemini/);
  assert.equal(w.results.at(-1)?.text, "记录");
});
test("editing: independent reviews, editor, rejection, second draft, approval, author choices", async () => {
  let count = 0;
  const { t, w, j } = setup(async (a, p) => {
    if (p.includes("当前阶段【独立审稿】")) return result("建议" + a);
    if (p.includes("当前阶段【主编合稿】")) {
      assert.match(p, /建议Grok/);
      assert.match(p, /建议Gemini/);
      assert.equal(a, "Codex");
      count++;
      if (count === 2) assert.match(p, /退修原因/);
      return result(patch("修" + count + "〔1〕"));
    }
    assert.match(p, /改前 开头/);
    return result(
      count === 1 && a === "Grok" ? "[REVISE] 退修原因" : "[PASS] 符合",
    );
  }, "edit");
  await j.start();
  assert.equal(w.status, "done");
  assert.equal(w.calls, 8);
  assert.equal(version(w, 0), w.source);
  assert.match(version(w), /^修2/);
  selectVersion(t, 2, []);
  assert.equal(version(w), w.source);
  selectVersion(t, 1);
  assert.match(version(w), /^修1/);
  assert.equal(w.versions.length, 4);
});
test("invalid changes cannot overwrite notes, sources or original lines", () => {
  const { w } = setup(async () => result(""), "edit");
  for (const raw of [
    patch("抹掉脚注"),
    patch("a", 5),
    patch("a", 2),
    patch("a\nb", 3),
    patch("a", 22),
    "半截输出",
  ])
    assert.throws(() => revise(w, raw));
  assert.equal(version(w), w.source);
});
test("pause/resume keeps completed work private and ignores abandoned results", async () => {
  const slow = Promise.withResolvers<string>();
  let calls = 0;
  const { j, w, r } = setup(async (a, p) => {
    if (p.includes("当前阶段【独立思考】")) {
      if (a === "Grok" && ++calls === 1) return result(await slow.promise);
    }
    return result("完成");
  });
  const pending = j.start();
  await tick();
  j.pause();
  assert.equal(w.pending.length, 2);
  assert.equal(r.posts.length, 0);
  await j.start();
  slow.resolve("旧结果");
  await pending;
  assert.equal(w.calls, 8);
  assert.doesNotMatch(JSON.stringify(r), /旧结果/);
});
test("author intervention is shared, stop blocks late replies", async () => {
  const prompts: string[] = [];
  const { j, w, r } = setup(async (_a, p) => {
    prompts.push(p);
    return result("未公开");
  });
  void j.start();
  j.instruct("保留第二段");
  j.stop();
  await tick();
  assert.ok(prompts.slice(3).every((p) => p.includes("保留第二段")));
  assert.equal(w.status, "stopped");
  assert.equal(r.posts.length, 1);
  assert.equal(w.pending.length, 0);
});
test("editing never marks a rejected last pass approved", async () => {
  const { t, j, w } = setup(
    async (a, p) =>
      result(
        p.includes("当前阶段【主编合稿】")
          ? patch("建议〔1〕")
          : p.includes("当前阶段【交叉验收】")
            ? "[REVISE] 有误"
            : "意见",
      ),
    "edit",
  );
  w.rounds = 1;
  await j.start();
  assert.match(t.r.note, /退修/);
  assert.equal(w.versions.length, 1);
});

import { createBlind, workPrompt } from "../src/work.ts";
import { votes } from "../src/blind.ts";

test("blind review reverses both full texts, excludes prior work and resumes privately", async () => {
  const prompts: string[] = [];
  const { r, w, t, j } = setup(async (a, p, id) => {
    assert.equal(id, undefined);
    prompts.push(p);
    if (prompts.length === 2) throw Error("offline");
    return result(
      prompts.length === 1
        ? "全文 A 第一次单独理由\nL1 = 持平\nL3 B选这句"
        : "全文 B 第二次理由\nL1 A理由：偏好\nL3 A 选这句",
    );
  }, "edit");
  w.status = "done";
  w.context = "作者背景";
  w.instructions = ["私密指示"];
  w.versions.push(
    revise(w, patch("新开头〔1〕")),
    revise(w, patch("新收尾", 3)),
  );
  assert.throws(() => createBlind(r, 3, "Gemini"));
  const b = (r.work = createBlind(r, 2, "Gemini"));
  b.blind!.swapped = true;
  const before = version(b);
  await j.start();
  assert.equal(b.status, "paused");
  assert.equal(b.pending.length, 1);
  assert.equal(r.posts.length, 0);
  assert.throws(() => j.instruct("指定结论"));
  await new Workshop(t, new Limits()).start();
  assert.equal(b.status, "done");
  assert.equal(prompts.length, 3);
  assert.match(prompts[0], /稿 A\nL1 新开头[^]*稿 B\nL1 开头/);
  assert.match(prompts[2], /稿 A\nL1 开头[^]*稿 B\nL1 新开头/);
  for (const p of prompts)
    assert.doesNotMatch(
      p,
      /作者背景|私密指示|第一次单独理由|采纳读者意见|保留结尾|Codex|主编|原稿|全文 A 理由/,
    );
  assert.equal(prompts[1], prompts[2]);
  assert.match(b.results[0].text, /全文 · V2[^]*L1 · 分歧[^]*L3 · 原稿/);
  assert.equal(b.blind?.reads?.length, 2);
  assert.equal(version(b), before);
  assert.equal(w.versions.length, 2);
  assert.throws(() => selectVersion(t, 0));
});
test("incomplete ballots preserve both raw reviews without scores", async () => {
  const { r, w, j } = setup(async () => result("全文 B 不完整"), "edit");
  w.status = "done";
  w.versions.push(revise(w, patch("新开头〔1〕")));
  const b = (r.work = createBlind(r, 1, "Grok"));
  assert.throws(() => votes("全文 A 文\nL1 B 句\nL1 A 重复", b.blind!));
  await j.start();
  assert.match(b.results[0].text, /未自动计票[^]*不完整[^]*不完整/);
});
test("solution discussion uses a separate brief and does not execute development tasks", () => {
  const { w } = setup(async () => result("ok"));
  w.solutions = true;
  w.stage = "圆桌纪要";
  assert.match(workPrompt(w, w.lead), /不编写代码[^]*候选方案[^]*最小试验/);
});
