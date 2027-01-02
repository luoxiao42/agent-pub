import { test } from "node:test";
import assert from "node:assert/strict";
import { lifetime, park } from "../src/keepalive.ts";

test("memory pressure evicts speculative and image processes first", () => {
  assert.equal(lifetime("chat", 1, 16), 600000);
  assert.equal(lifetime("chat", 1, 32), 900000);
  assert.equal(lifetime("spare", 1, 8), 0);
  assert.equal(lifetime("spare", 1, 16), 30000);
  assert.equal(lifetime("chat", 2, 16), 45000);
  for (const kind of ["spare", "image"] as const)
    assert.equal(lifetime(kind, 2, 16), 0);
  for (const kind of ["spare", "chat", "image"] as const)
    assert.equal(lifetime(kind, 4, 32), 0);
  assert.equal(lifetime("spare", 0, 16), 0);
});
test("claiming a client while sampling cancels eviction", async () => {
  let stopped = false;
  const cancel = park("spare", () => {
    stopped = true;
  });
  cancel();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(stopped, false);
});
