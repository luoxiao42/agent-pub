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
const screenshots = new Map([
  [
    "docs/dinner-en.jpg",
    "812796abf23a91cabc42d71be2e87e5bb699cadc0f50f66698a34681ff06bccd",
  ],
  [
    "docs/dinner.jpg",
    "89ebcd5791dc64a955bdcc49d0f23cc3c8a5115e4663f9ea25d84087cbe56a46",
  ],
  [
    "docs/family.jpg",
    "d2c5713bfd84082950d4e0a256bbd8274c93df22819c38bf198a61db1ceddb2e",
  ],
  [
    "docs/money.jpg",
    "3f1d88162a6395cb86d59a83e7ad4d95860f73a522403d7a1f6f0ced3367fdaf",
  ],
  [
    "docs/puppy.jpg",
    "9d99bc41c639722318952716ad3e5cdec5c304cf59eb9a83692ea023eb07bd74",
  ],
]);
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
  "README.en.md",
  "docs/guide.md",
  ...screenshots.keys(),
  "scripts/check-public.mjs",
  "macos/main.cjs",
  "macos/Icon.swift",
  "macos/OCR.swift",
  "macos/build.sh",
  "docs/mac.md",
  "web/index.html",
  "web/fish.jpg",
  "web/brand.png",
  "windows/build.mjs",
  "windows/install.ps1",
  "docs/windows.md",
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
  if (path === "web/brand.png") {
    if (
      createHash("sha256").update(bytes).digest("hex") !==
      "18117bea12ad62147572718d547522d1a9fa98540870b314dff0d3c778ea9d03"
    )
      reject("review brand before changing checksum", path);
    continue;
  }
  if (path === "web/fish.jpg") {
    if (
      createHash("sha256").update(bytes).digest("hex") !==
      "c0cd8608b412852bc369e8561b10958a22da1e101e1beca4d30f1b965f721400"
    )
      reject("review fish avatar before updating checksum", path);
    continue;
  }
  if (screenshots.has(path)) {
    if (
      createHash("sha256").update(bytes).digest("hex") !== screenshots.get(path)
    )
      reject("review screenshot and metadata before updating checksum", path);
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
