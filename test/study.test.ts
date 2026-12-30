import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { Study } from "../src/study.ts";
test("books guard stale writers, retain bounded snapshots, search independently and deduplicate assets", () => {
  const db = new DatabaseSync(":memory:"),
    s = new Study(db);
  const data = JSON.stringify({
    title: "长夜",
    notes: [],
    assets: [],
    doc: { type: "doc" },
  });
  const p = { id: "", rev: 0, data, body: "潮汐" };
  const first = s.save(p);
  assert.throws(() => s.save({ ...p, id: first.id }), /版本/);
  for (let rev = 1; rev <= 50; rev++) s.save({ ...p, id: first.id, rev });
  const query = (op: string, extra = {}) =>
    s.query({ op, id: first.id, ...extra });
  assert.equal((query("history") as unknown[]).length, 30);
  assert.deepEqual(query("read", { rev: 50 }), { data: JSON.parse(data) });
  assert.equal((query("list", { q: "潮汐" }) as unknown[]).length, 1);
  assert.equal((query("list", { q: "长夜" }) as unknown[]).length, 1);
  assert.deepEqual(query("list", { q: "%" }), []);
  assert.throws(() => query("image", { data: "b29wcw==" }));
  const image = {
    data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4////fwAJ+wP9N2TDlgAAAABJRU5ErkJggg==",
  };
  const a = query("image", image) as { src: string };
  assert.deepEqual(query("image", image), a);
  assert.equal(s.image(a.src)?.mime, "image/png");
  assert.equal(db.prepare("SELECT count(*) AS n FROM book_assets").get()?.n, 1);
  db.close();
});
test("study trash preserves snapshots and flags, guards stale saves and separates search from length", () => {
  const db = new DatabaseSync(":memory:"),
    s = new Study(db);
  const d = {
    doc: { type: "doc" },
    title: "旧稿",
    assets: ["素材甲"],
    notes: [{ text: "雨", reply: "保留这句话" }],
    published: true,
    star: true,
  };
  const p = {
    id: "",
    rev: 0,
    data: JSON.stringify(d),
    body: "今天下雨。\n素材甲\n雨",
  };
  const first = s.save(p),
    current = s.save({ ...p, ...first });
  const list = (q = "", trash = false) =>
    s.query({ op: "list", q, trash }) as {
      size: number;
      preview: string;
      star: boolean;
      flag: string;
    }[];
  assert.equal(list("素材")[0].size, 5);
  assert.equal(list("保留")[0].preview, "今天下雨。");
  assert.throws(() => s.query({ op: "trash", ...first }));
  const removed = s.query({ op: "trash", ...current }) as {
    id: string;
    rev: number;
  };
  assert.equal(list().length, 0);
  assert.equal(list("", true).length, 1);
  assert.throws(() => s.save({ ...p, ...current }));
  assert.throws(() => s.query({ op: "read", id: first.id }));
  s.query({ op: "restore", ...removed });
  assert.equal(list()[0].flag, "published");
  assert.ok(list()[0].star);
  assert.deepEqual(s.query({ op: "read", id: first.id, rev: 1 }), { data: d });
  assert.throws(() => s.save({ ...p, ...current }));
  db.close();
});

test("study imports each legacy topic draft once, including across edits and trash", () => {
  const db = new DatabaseSync(":memory:");
  const draft = "第一句。第二句。\r\n\r\n<b>原样保留</b>";
  const load = () => {
    const s = new Study(db);
    s.importDraft("room-A", draft, 2, 100);
    return s;
  };
  const s = load(),
    op = (op: string, extra = {}) => s.query({ op, ...extra });
  const first = op("list", { q: "" }) as { id: string; rev: number }[];
  assert.equal(first.length, 1);
  const { id } = first[0];
  const { data } = op("read", { id }) as {
    data: { doc: { content: unknown[] }; title: string };
  };
  assert.equal(data.doc.content.length, 3);
  assert.deepEqual(op("links", { room: "room-B" }), []);
  assert.equal((op("links", { room: "room-A" }) as unknown[]).length, 1);
  s.save({
    id,
    rev: 1,
    data: JSON.stringify({ ...data, title: "我改过了" }),
    body: draft,
  });
  load();
  assert.equal((op("list", { q: "" }) as unknown[]).length, 1);
  op("trash", { id, rev: 2 });
  load();
  assert.deepEqual(op("list", { q: "" }), []);
  assert.deepEqual(op("links", { room: "room-A" }), []);
  op("restore", { id, rev: 3 });
  assert.equal((op("list", { q: "我改过了" }) as unknown[]).length, 1);
  db.close();
});
