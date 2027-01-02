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
    "docs/family-chat.jpg",
    "e0aeaffd22605c96d48a5300dd5a9b346a791bed7bbfab921f371507ecdd3143",
  ],
  [
    "docs/class.jpg",
    "0cec13ef7e0ea577f56c898916f6b0a2bc8a16f48ed4d09c10290824e4690f96",
  ],
  [
    "docs/after-class.jpg",
    "d4664cb8f036d3ac1dcc79227ebf63bc155bb2921b7578e56a4bd9a2ddea9e9d",
  ],
  [
    "docs/delivery.jpg",
    "a314a863537963b5440940d55d69e8dacfd5b7f0bb9f8ceb0333f46f8bd751cb",
  ],
  [
    "docs/elevator.jpg",
    "85a532fcb26b27508f2304e802b4d6bda4b5b18a7a2fa66542b798929fab6902",
  ],
  [
    "docs/exam.jpg",
    "2cde8bb2fd5d1d0990ed359d38faeac635fbc4c609a5816d1757fae2984fac7f",
  ],
  [
    "docs/mom-en.jpg",
    "494b9b419cd5ec3f6bf4ce395ceb500981535bd6417bc3757f51d45318b6823c",
  ],
  [
    "docs/cat-en.jpg",
    "61ae7ae330577998fe33e215b05270c61dec88fe4dd2752742c7ce65066c27a7",
  ],
]);
// Only these reviewed offline models and the license-bearing engine are allowed.
const apartment = new Map([
  [
    "apartment-five/claude.glb",
    "2d088e003ff133c50454adc72c58e946b68a4eb0e5903aeed03e075362032947",
  ],
  [
    "apartment-five/fish.glb",
    "ad2fe21930fcd11930ca27603ae7bcf235fb7b97605fcd009c8089e9d5987732",
  ],
  [
    "apartment-five/gem.glb",
    "69872676c75486844cb20fee18e87279db7e74b834347d4b67a05c6d53cd8bb5",
  ],
  [
    "apartment-five/gpt.glb",
    "7b9b1905a6242a14ce16210b04d2cadfcadde483164a9f9cc21ed7e2ca8750d1",
  ],
  [
    "apartment-five/grok.glb",
    "e2f4bfdec0805a4652bf0251b3aac39ac669ef9b5ccd70baa1494807d3af9a04",
  ],
  [
    "apartment-five/three.js",
    "c144cbe9cc08230075a76a837547c0517189d57ab6c4d867cbc14f5617d7ac9d",
  ],
]);
const expected = new Set([
  ".gitattributes",
  ...apartment.keys(),
  "apartment-five/NOTICE.md",
  ".github/workflows/check.yml",
  ".gitignore",
  "README.md",
  "HANDOFF.md",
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
  "web/apartment.html",
  "web/apartment.js",
  "scripts/prepare-apartment.mjs",
  "web/fish.jpg",
  "web/brand.png",
  "windows/build.mjs",
  "windows/install.ps1",
  "docs/windows.md",
  "web/review.js",
  "web/writing.js",
  "web/study.js",
  "web/rich.js",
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
  if (
    Number(git("cat-file", "-s", hash)) >
    (apartment.has(path) ? 4 * 1024 * 1024 : 512 * 1024)
  ) {
    reject("oversized file", path);
    continue;
  }
  const bytes = git("cat-file", "blob", hash);
  if (apartment.has(path)) {
    if (
      createHash("sha256").update(bytes).digest("hex") !== apartment.get(path)
    )
      reject("unreviewed apartment asset", path);
    continue;
  }
  if (path === "web/rich.js") {
    if (
      createHash("sha256").update(bytes).digest("hex") !==
      "33218241a53be2cdd80fd5e7215739a83655a4b28ed5b4db04291f6d0636e156"
    )
      reject("review bundled editor", path);
    continue;
  }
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
