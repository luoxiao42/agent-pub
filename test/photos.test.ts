import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createRoom, Table } from "../src/room.ts";
import { Photos } from "../src/photos.ts";
import { Limits } from "../src/limits.ts";

test("only the designated reader sees bytes, then group receives the published description", async () => {
  const r = createRoom("photo");
  const calls: string[] = [];
  const t = new Table(
    r,
    new Limits().wrap(async (who, prompt, _id, _signal, _cap, web, image) => {
      assert.equal(web, false);
      if (who === "Codex") {
        assert.equal(image?.toString(), "pixels");
        calls.push(who);
        return { id: "", text: "画面里有一杯红茶" };
      }
      assert.match(prompt, /一杯红茶/);
      assert.equal(image, undefined);
      calls.push(who);
      return { id: "", text: "好喝吗" };
    }),
    () => {},
  );
  t.photoData = () => Buffer.from("pixels");
  t.send("看看", "group", undefined, undefined, false, {
    key: "test",
    readers: ["Codex"],
    ocr: "",
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, ["Codex", "Grok"]);
  assert.equal(r.phase, "idle");
});
test("OCR-only never sends pixels; invalid readers and failed sends leave no attachment", async () => {
  const db = new DatabaseSync(":memory:");
  const photos = new Photos(db);
  const r = createRoom("ocr");
  const input = {
    data: "/9j/2Q==",
    ocr: "test screenshot",
    readers: [] as string[],
  };
  assert.throws(() =>
    photos.attach(r, { ...input, readers: ["Grok"] }, ["Codex"], () => {}),
  );
  assert.throws(() =>
    photos.attach(r, input, [], () => {
      throw Error();
    }),
  );
  assert.equal(db.prepare("SELECT count(*) AS n FROM photos").get()?.n, 0);
  const calls: string[] = [];
  const t = new Table(
    r,
    async (who, prompt, _id, _signal, _cap, _web, image) => {
      assert.equal(image, undefined);
      assert.match(prompt, /test screenshot/);
      calls.push(who);
      return { id: "", text: who };
    },
    () => {},
  );
  photos.attach(r, input, [], (p) =>
    t.send("看看", "group", undefined, undefined, false, p),
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.length, 2);
  photos.remove(r.id);
  assert.equal(photos.get(r.posts[0].photo!.key), undefined);
  db.close();
});

test("picture readers start together and publish in completion order", async () => {
  const roster = ["Codex", "Gemini", "Grok"];
  const room = createRoom("image round", roster);
  const waits = new Map(
    roster.map((name) => [name, Promise.withResolvers<void>()]),
  );
  const starts: string[] = [];
  const table = new Table(
    room,
    async (who, _prompt, _session, _signal, _tokens, _web, image) => {
      assert.equal(image?.toString(), "picture");
      starts.push(who);
      await waits.get(who)!.promise;
      return { text: "reply from " + who, id: "" };
    },
    () => {},
  );
  table.photoData = () => Buffer.from("picture");
  table.send("大家看看", "group", undefined, undefined, false, {
    key: "test",
    readers: roster,
    ocr: "",
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(starts, roster);
  for (const who of ["Grok", "Codex", "Gemini"]) {
    waits.get(who)!.resolve();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(room.posts.at(-1)?.who, who);
  }
  assert.equal(room.phase, "idle");
  assert.equal(room.posts.length, 4);
});
