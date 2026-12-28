// Inspect exactly what Git will commit, including forced additions.
// Never print matching private content, email addresses or unexpected file names.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

const git = (...args) =>
  execFileSync("git", args, { maxBuffer: 8 * 1024 * 1024 });
const files = git("ls-files", "-s", "-z")
  .toString()
  .split("\0")
  .filter(Boolean);
const expected = new Set([
  ".github/workflows/check.yml",
  ".gitignore",
  "README.md",
  "INSTALL.md",
  "macos/install.sh",
  "CONTRIBUTING.md",
  "LICENSE",
  "SECURITY.md",
  "tsconfig.json",
  "package.json",
  "package-lock.json",
  "docs/mobile.md",
  "docs/demo.png",
  "scripts/check-public.mjs",
  "macos/Launcher.swift",
  "macos/Icon.swift",
  "macos/build.sh",
  "docs/mac.md",
  "web/index.html",
  "web/review.js",
  "web/app.js",
  "web/style.css",
]);
const paths =
  /^(?:src\/[a-z][a-z0-9-]*\.ts|test\/[a-z][a-z0-9-]*(?:\.test\.ts|\.mjs))$/;
const rules = [
  [
    "local user directory",
    /(?:\/(?:Users|home)\/[^/\s]+\/|[a-z]:\\Users\\[^\\\s]+\\)/i,
  ],
  ["private key", /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/],
  [
    "possible token",
    /(?:\b(?:sk-|gh[pousr]_|github_pat_|xai-|AKIA)[\w-]{16,}|Bearer\s+[\w.-]{20,})/i,
  ],
  ["record identifiers", /\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/i],
  [
    "chat snapshot",
    /"(?:posts|sessions|pending|profiles|server_tool_calls)"\s*:\s*[\[{]/,
  ],
];
const allowedEmail =
  /@(?:example\.(?:org|com|net)|(?:test|codex)\.example|users\.noreply\.github\.com|agent-pub\.invalid)$/i;
function reject(reason, path = "") {
  console.error("Public tree check failed: " + reason + " " + path);
  process.exitCode = 1;
}
if (!files.length) reject("empty index");
for (const entry of files) {
  const separator = entry.indexOf("\t");
  const meta = entry.slice(0, separator);
  const path = entry.slice(separator + 1);
  const [mode, hash, stage] = meta.split(" ");
  if (!expected.has(path) && !paths.test(path)) {
    reject("unreviewed path; inspect git status locally");
    continue;
  }
  if (mode !== "100644" || stage !== "0") {
    reject("unexpected mode or merge state", path);
    continue;
  }
  if (Number(git("cat-file", "-s", hash)) > 512 * 1024) {
    reject("oversized file", path);
    continue;
  }
  const bytes = git("cat-file", "blob", hash);
  if (path === "docs/demo.png") {
    if (
      createHash("sha256").update(bytes).digest("hex") !==
      "05e7ec97be017f00f04ccd37f7b48e8bb713974e00ae5740ba70948c061b9328"
    )
      reject(
        "review demo image and metadata before changing its checksum",
        path,
      );
    continue;
  }
  if (bytes.includes(0) || !Buffer.from(bytes.toString()).equals(bytes)) {
    reject("unexpected binary data", path);
    continue;
  }
  const text = bytes.toString();
  for (const [reason, pattern] of rules)
    if (pattern.test(text)) reject(reason, path);
  const emails =
    text.match(/[a-zA-Z0-9_.+%-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  if (emails.some((email) => !allowedEmail.test(email)))
    reject("possible personal email", path);
}
if (process.argv.includes("--identity")) {
  for (const key of ["GIT_AUTHOR_IDENT", "GIT_COMMITTER_IDENT"]) {
    const identity = git("var", key).toString();
    if (!/@(?:users\.noreply\.github\.com|agent-pub\.invalid)>/.test(identity))
      reject("local author or committer needs a private commit address");
  }
}
if (!process.exitCode)
  console.log(
    "Public tree checks passed for " + files.length + " staged files.",
  );
