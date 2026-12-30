import { test } from "node:test";
import assert from "node:assert/strict";
import { parseProvider, Providers } from "../src/api.ts";
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdtempSync, statSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
const p = {
  name: "Kimi",
  base: "https://example.org/v1/chat/completions",
  key: "test-only",
  role: "普通" as const,
  model: "mock",
  daily: 2,
  context: 1200,
};
test("provider validation and URL normalization", () => {
  assert.equal(parseProvider(p).base, "https://example.org/v1");
  for (const base of [
    "http://example.org",
    "https://user:pass@example.org",
    "file:///tmp",
    "https://host/path?key=bad",
  ])
    assert.throws(() => parseProvider({ ...p, base }));
  for (const name of ["Grok", "__proto__", "Muse"])
    assert.throws(() => parseProvider({ ...p, name }));
});
test("saved credentials stay private, compatible request, token use, redacted errors and daily cutoff", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pub-api-")),
    db = new DatabaseSync(":memory:");
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    assert.equal(req.url, "/v1/chat/completions");
    assert.equal(req.headers.authorization, "Bearer test-only");
    const { messages, model } = JSON.parse(body);
    assert.equal(model, p.model);
    if (messages[0].content === "reject")
      return res.writeHead(401).end("test-only");
    res.end(
      JSON.stringify({
        choices: [
          {
            message: { content: "OK" },
            finish_reason:
              messages[0].content === "partial" ? "length" : "stop",
          },
        ],
        usage: { total_tokens: 123 },
      }),
    );
  });
  t.after(() => {
    server.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  const providers = new Providers(dir, db);
  providers.items.set("Kimi", {
    ...p,
    base: "http://127.0.0.1:" + addr.port + "/v1",
  });
  providers.save();
  assert.equal(statSync(providers.file).mode & 0o777, 0o600);
  const reloaded = new Providers(dir, db);
  assert.ok(!JSON.stringify(reloaded.publicInfo()).includes(p.key));
  const run = (prompt: string) =>
    reloaded.run("Kimi", prompt, undefined, new AbortController().signal);
  assert.equal((await run("test")).text, "OK");
  assert.equal(reloaded.publicInfo().Kimi.tokens, 123);
  await assert.rejects(
    run("reject"),
    (e) =>
      e instanceof Error &&
      e.message.includes("401") &&
      !e.message.includes(p.key),
  );
  await assert.rejects(run("cap"), /上限/);
  reloaded.setDaily("Kimi", 4);
  assert.equal(new Providers(dir, db).publicInfo().Kimi.daily, 4);
  const partial = await run("partial");
  assert.equal(partial.truncated, true);
  assert.equal(partial.text, "OK");
  await assert.rejects(
    reloaded.run(
      "Kimi",
      "partial",
      undefined,
      new AbortController().signal,
      2048,
    ),
    /截断/,
  );
  assert.equal(reloaded.publicInfo().Kimi.tokens, 369);
});
test("environment DeepSeek daily cap can be changed persistently without writing the key or resetting usage", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pub-api-"));
  const db = new DatabaseSync(":memory:");
  const old = process.env.DEEPSEEK_API_KEY;
  process.env.DEEPSEEK_API_KEY = "mock-key";
  t.after(() => {
    if (old === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = old;
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const api = new Providers(dir, db);
  assert.equal(api.publicInfo().DeepSeek.daily, 0);
  api.setDaily("DeepSeek", 30);
  db.exec(
    "INSERT INTO daily_api VALUES(date('now','localtime'),'DeepSeek',30,120)",
  );
  await assert.rejects(
    api.run("DeepSeek", "test", undefined, new AbortController().signal),
    /本机 30\/30/,
  );
  for (const bad of [-1, 1.5, NaN, 1001])
    assert.throws(() => api.setDaily("DeepSeek", bad));
  api.setDaily("DeepSeek", 0);
  const fresh = new Providers(dir, db);
  assert.equal(fresh.publicInfo().DeepSeek.daily, 0);
  assert.equal(fresh.publicInfo().DeepSeek.calls, 30);
  assert.equal(fresh.publicInfo().DeepSeek.tokens, 120);
  assert.equal(existsSync(fresh.file), false);
  assert.doesNotMatch(JSON.stringify(fresh.publicInfo()), /mock-key/);
});
