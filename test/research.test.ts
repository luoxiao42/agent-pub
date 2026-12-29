import { test } from "node:test";
import assert from "node:assert/strict";
import { cliEnv, decodeGemini, decodeGrok, decodeCodex } from "../src/cli.ts";
import { deepSearch, deepEvidence } from "../src/api.ts";
import { evidence } from "../src/research.ts";
import { Table, createRoom } from "../src/room.ts";
import { createWork, Workshop } from "../src/work.ts";
import { Limits } from "../src/limits.ts";

const stream = (...events: unknown[]) =>
  events.map((e) => JSON.stringify(e)).join("\n");
test("a CLI only receives its own authentication and common runtime variables", () => {
  const env = {
    PATH: "bin",
    HTTPS_PROXY: "test",
    DEEPSEEK_API_KEY: "demo",
    GH_TOKEN: "demo",
    PUB_TLS_KEY: "demo",
    OPENAI_API_KEY: "one",
    XAI_API_KEY: "two",
    GEMINI_API_KEY: "three",
  };
  const shared = { PATH: "bin", HTTPS_PROXY: "test", NO_COLOR: "1" };
  assert.deepEqual(cliEnv("Codex", env), { ...shared, OPENAI_API_KEY: "one" });
  assert.deepEqual(cliEnv("Grok", env), { ...shared, XAI_API_KEY: "two" });
  assert.deepEqual(cliEnv("Gemini", env), {
    ...shared,
    GEMINI_API_KEY: "three",
  });
});
test("Chinese source paths survive extraction from links", () => {
  const url = "https://example.org/开源/资料";
  const info = evidence("web", true, "见[仓库](" + url + ")。");
  assert.equal(info.sources[0].url, new URL(url).href);
});
test("CLI telemetry separates real calls, generated links and returned hits", () => {
  const text = "参考 [资料](https://example.org/news)。";
  const result = {
    event: "result",
    result: { status: "SUCCESS", conversation_id: "abc", response: text },
  };
  assert.equal(decodeGemini(stream(result), true).evidence?.used, false);
  const info = decodeGemini(
    stream(
      {
        event: "step_update",
        step_update: { tool_name: "search_web", state: "DONE" },
      },
      result,
    ),
    true,
  ).evidence!;
  assert.equal(info.used, true);
  assert.equal(info.sources[0].fromTool, false);
  assert.equal(info.sources[0].url, "https://example.org/news");
  const codex = decodeCodex(
    stream(
      { type: "thread.started", thread_id: "abc" },
      {
        type: "item.completed",
        item: {
          type: "web_search",
          results: [{ url: "https://example.org/news", title: "news" }],
        },
      },
      { type: "item.completed", item: { type: "agent_message", text } },
      { type: "turn.completed" },
    ),
    true,
  );
  assert.equal(codex.evidence?.sources[0].fromTool, true);
  const grok = decodeGrok(
    stream(
      {
        type: "tool_call",
        toolCallId: "one",
        rawInput: { variant: "WebSearch" },
      },
      {
        type: "tool_call_update",
        toolCallId: "one",
        status: "completed",
        rawOutput: { action: { query: "site:x.com 开源" } },
      },
      { type: "thought", data: "private" },
      { type: "text", data: "https://x.com/news/status/22" },
      { type: "end", stopReason: "end_turn" },
    ),
    "abc",
  );
  assert.equal(grok.evidence?.tool, "网页搜 X");
  assert.doesNotMatch(JSON.stringify(grok), /private/);
  assert.equal(
    evidence("web", true, "", [
      { url: "javascript:1" },
      { url: "file:///test" },
      { url: "https://a:b@test.example" },
    ]).sources.length,
    0,
  );
});
test("only the official DeepSeek flash provider opts in and returns public evidence", () => {
  const provider = {
    name: "Fish",
    base: "https://api.deepseek.com/v1",
    key: "",
    role: "大肥鱼" as const,
    model: "deepseek-flash",
    daily: 30,
    context: 6000,
  };
  assert.ok(deepSearch(provider));
  assert.ok(
    !deepSearch({ ...provider, base: "https://api.deepseek.com.example.org" }),
  );
  assert.ok(!deepSearch({ ...provider, model: "other" }));
  const info = deepEvidence({
    content: "中文资料",
    server_tool_calls: [
      {
        calls: [
          {
            type: "deepseek_web_search",
            status: "completed",
            sources: [
              {
                url: "https://modelscope.cn/path",
                title: "测试",
                signature: "private",
              },
            ],
          },
        ],
      },
    ],
  });
  assert.equal(info.sources.length, 1);
  assert.doesNotMatch(JSON.stringify(info), /private/);
});
test("search enabled for one group turn and isolated from regular history", async () => {
  const r = createRoom("聊天", ["Gemini"]);
  const t = new Table(
    r,
    async (who, prompt, id, signal, tokens, web) => {
      assert.equal(id, undefined);
      if (web) assert.match(prompt, /search_web/);
      else assert.match(prompt, /禁止使用工具/);
      return { id: "session", text: web ? "已查" : "闲聊" };
    },
    () => {},
  );
  t.channel = () => "Gemini";
  r.sessions.Gemini = { read: 0, id: "old" };
  t.send("查一下", 1, undefined, undefined, true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(r.web, false);
  assert.equal(r.sessions.Gemini, undefined);
  t.send("聊聊", 1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(r.posts.at(-1)?.text, "闲聊");
});
test("research uses per-member tools; moderator stays offline and receives sources", async () => {
  const r = createRoom("讨论", ["Gemini", "Grok"]);
  r.work = createWork(r, {
    title: "方案",
    mode: "round",
    solutions: true,
    web: true,
    goal: "选一个",
    lead: "Grok",
    seats: r.members.map((who) => ({ who, role: "查证" })),
  });
  const t = new Table(
    r,
    async (who, prompt, _id, _sig, _tokens, web) => {
      if (prompt.includes("当前阶段【圆桌纪要】")) {
        assert.equal(web, false);
        assert.match(prompt, /https:\/\/example.org/);
      } else {
        assert.equal(web, true);
        assert.match(prompt, who === "Grok" ? /site:x.com/ : /search_web/);
      }
      return {
        text: "证据",
        id: "",
        evidence: web
          ? evidence("web", true, "", [{ url: "https://example.org" }])
          : undefined,
      };
    },
    () => {},
  );
  t.channel = (a) => (a === "Gemini" ? "Gemini" : "Grok");
  await new Workshop(t, new Limits()).start();
  assert.equal(r.work.status, "done");
  assert.equal(r.posts.length, 5);
});

test("search status ignores citations alone, repeated completions and unmatched calls", () => {
  assert.equal(
    deepEvidence({
      content: "answer",
      annotations: [{ url_citation: { url: "https://example.org" } }],
    }).used,
    false,
  );
  const done = {
    type: "tool_call_update",
    toolCallId: "x",
    status: "completed",
  };
  const report = decodeGrok(
    stream(
      {
        type: "tool_call",
        toolCallId: "x",
        rawInput: { variant: "WebSearch" },
      },
      done,
      done,
      { ...done, toolCallId: "unknown" },
      { type: "text", data: "ok" },
      { type: "end", stopReason: "end_turn" },
    ),
    "id",
  ).evidence;
  assert.equal(report.completed, 1);
});
