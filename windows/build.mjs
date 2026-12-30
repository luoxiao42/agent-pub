// Can also stage the exact x64 payload on macOS for inspection without launching it.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  lstatSync,
  realpathSync,
} from "node:fs";
import { resolve, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
assert.equal(
  realpathSync(git("rev-parse", "--show-toplevel").trim()),
  realpathSync(root),
);
assert.equal(git("status", "--porcelain").trim(), "", "Use a clean Git clone.");
execFileSync(process.execPath, ["scripts/check-public.mjs"], {
  stdio: "inherit",
});
const dist = join(root, "dist"),
  out = join(dist, "Agent Pub-win-x64");
mkdirSync(dist, { recursive: true });
assert(
  !lstatSync(dist).isSymbolicLink() && !existsSync(out),
  "Use a new output directory",
);
const temp = mkdtempSync(join(dist, "win-"));
const win = process.platform === "win32";
const system = (name) =>
  win
    ? join(process.env.SystemRoot, "System32", name + ".exe")
    : "/usr/bin/" + name;
const archive = (name, url, sha, local) => {
  const path = local ? resolve(local) : join(temp, name + ".zip");
  if (!local)
    execFileSync(
      system("curl"),
      [
        "-q",
        "--fail",
        "--location",
        "--proto",
        "=https",
        "--proto-redir",
        "=https",
        "--retry",
        "2",
        "--max-time",
        "420",
        "-o",
        path,
        url,
      ],
      { stdio: "inherit" },
    );
  assert.equal(
    createHash("sha256").update(readFileSync(path)).digest("hex"),
    sha,
    name + " SHA-256 mismatch",
  );
  return path;
};
try {
  const node = "node-v24.24.0-win-x64";
  const runtime = archive(
    "node",
    "https://nodejs.org/dist/v24.24.0/" + node + ".zip",
    "97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc",
    process.argv[2],
  );
  const electron = archive(
    "electron",
    "https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-win32-x64.zip",
    "995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3",
    process.argv[3],
  );
  const stage = join(temp, "app"),
    res = join(stage, "resources"),
    app = join(res, "app"),
    server = join(res, "server");
  mkdirSync(stage);
  execFileSync(system("tar"), ["-xf", electron, "-C", stage]);
  execFileSync(system("tar"), [
    "-xf",
    runtime,
    "-C",
    temp,
    node + "/node.exe",
    node + "/LICENSE",
  ]);
  renameSync(join(temp, node, "node.exe"), join(stage, "node.exe"));
  renameSync(join(temp, node, "LICENSE"), join(res, "Node-LICENSE.txt"));
  renameSync(join(stage, "electron.exe"), join(stage, "Agent Pub.exe"));
  renameSync(join(stage, "electron_wer.dll"), join(stage, "Agent Pub_wer.dll"));
  rmSync(join(res, "default_app.asar"));
  mkdirSync(app);
  const blob = (path) =>
    execFileSync("git", ["show", "HEAD:" + path], {
      maxBuffer: 4 * 1024 * 1024,
    });
  writeFileSync(join(app, "main.cjs"), blob("macos/main.cjs"));
  writeFileSync(join(app, "tray.png"), blob("web/brand.png"));
  writeFileSync(join(res, "LICENSE.txt"), blob("LICENSE"));
  const { version } = JSON.parse(blob("package.json"));
  writeFileSync(
    join(app, "package.json"),
    JSON.stringify({
      name: "agent-pub",
      productName: "Agent Pub",
      version,
      main: "main.cjs",
    }),
  );
  const files = git(
    "ls-tree",
    "-r",
    "--name-only",
    "HEAD",
    "--",
    "apartment-five",
    "web",
    "src",
    "package.json",
  )
    .trim()
    .split("\n");
  for (const f of files) {
    assert(
      /^(apartment-five\/(?:three\.js|NOTICE\.md|(?:claude|fish|gem|gpt|grok)\.glb)|src\/[a-z-]+\.ts|web\/[a-z-]+\.(js|css|html|png|jpg)|package\.json)$/.test(
        f,
      ),
    );
    const dest = join(server, f);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, blob(f));
  }
  for (const f of [
    "node.exe",
    "Agent Pub.exe",
    "Agent Pub_wer.dll",
    "resources/app/main.cjs",
    "resources/server/web/index.html",
    "resources/server/apartment-five/three.js",
    "resources/server/apartment-five/fish.glb",
    "resources/server/src/server.ts",
  ])
    assert(lstatSync(join(stage, f)).isFile());
  renameSync(stage, out);
  console.log("Agent Pub", version, "Windows x64 staged at", out);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
