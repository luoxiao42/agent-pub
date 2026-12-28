import { test } from "node:test";
import assert from "node:assert/strict";
import { search } from "../src/search.ts";
test("solution search sends keywords only to the configured endpoint and filters duplicates", async () => {
  const hits = await search(
    "http://localhost:8000/search",
    "一个问题",
    async (url, options) => {
      assert.equal(
        String(url),
        "http://localhost:8000/search?q=" +
          encodeURIComponent("一个问题") +
          "&format=json",
      );
      assert.equal(options?.redirect, "error");
      const hit = {
        title: "参考",
        url: "https://example.org",
        content: "摘要",
      };
      return Response.json({
        results: [
          null,
          { title: "x", url: "javascript:1" },
          { title: "x", url: "https://user:pass@example.org/" },
          hit,
          hit,
        ],
      });
    },
  );
  assert.equal(hits, "参考\nhttps://example.org\n摘要");
  await assert.rejects(search("http://example.org", "关键词"));
  await assert.rejects(search("https://example.org", "  "));
});
