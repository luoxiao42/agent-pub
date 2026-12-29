// Offline installer for the optional room. No dependency or model is fetched.
import {
  readFileSync,
  mkdirSync,
  writeFileSync,
  lstatSync,
  mkdtempSync,
  renameSync,
  rmSync,
  existsSync,
  realpathSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, isAbsolute, sep } from "node:path";
import { createHash } from "node:crypto";

import { residents, validateModel, engineDigest } from "../src/apartment.ts";
const [three, folder] = process.argv.slice(2);
if (!three || !folder)
  throw Error(
    "Usage: node scripts/prepare-apartment.mjs <three-directory> <model-directory>",
  );
const read = (f) =>
  readFileSync(join(three, f), "utf8").replaceAll("\r\n", "\n");
if (JSON.parse(read("package.json")).version !== "0.173.0")
  throw Error("Requires three 0.173.0");
const addon = (f) =>
  read("examples/jsm/" + f + ".js")
    .replace(/import\s*\{([\s\S]*?)\}\s*from 'three';/, "const {$1}=T;")
    .replace(
      "import { toTrianglesDrawMode } from '../utils/BufferGeometryUtils.js';",
      "",
    )
    .replace(/export \{ \w+ \};/, "");
const engine =
  "/* " +
  read("LICENSE") +
  " */\nconst T={};(function(exports){" +
  read("build/three.cjs") +
  "\n})(T);\nconst GLTFLoader=(()=>{" +
  addon("loaders/GLTFLoader") +
  ";return GLTFLoader})();const Rounded=(()=>{" +
  addon("geometries/RoundedBoxGeometry") +
  ";return RoundedBoxGeometry})();";

if (createHash("sha256").update(engine).digest("hex") !== engineDigest)
  throw Error(
    "Unexpected three build. Use the official three 0.173.0 package.",
  );
const home = process.env.AGENT_PUB_HOME || join(homedir(), ".agent-pub");
if (!isAbsolute(home)) throw Error("Use an absolute data path");
mkdirSync(home, { recursive: true, mode: 0o700 });
const repo = realpathSync(new URL("../", import.meta.url)),
  base = realpathSync(home);
if (base === repo || base.startsWith(repo + sep))
  throw Error("Use a data folder outside the project");
const dir = join(base, "apartment-five");
if (existsSync(dir))
  throw Error("The five-member apartment is already installed");
const tmp = mkdtempSync(join(base, ".install-apartment-"));
try {
  for (const id of residents) {
    const file = join(folder, id + ".glb"),
      stat = lstatSync(file);
    if (!stat.isFile() || stat.size > 8 * 1024 * 1024)
      throw Error("Invalid asset for " + id);
    const model = readFileSync(file);
    validateModel(model);
    writeFileSync(join(tmp, id + ".glb"), model, { mode: 0o600, flag: "wx" });
  }
  writeFileSync(join(tmp, "three.js"), engine, { mode: 0o600, flag: "wx" });
  renameSync(tmp, dir);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
