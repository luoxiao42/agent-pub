import { createHash, randomBytes } from "node:crypto";
import { lstatSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { join } from "node:path";

// Only load this exact, offline Three.js bundle. No executable model or user HTML.
export const engineDigest =
  "c144cbe9cc08230075a76a837547c0517189d57ab6c4d867cbc14f5617d7ac9d";
export const residents = ["gpt", "gem", "fish", "grok", "claude"];
const modelLimit = 8 * 1024 * 1024;
export function validateModel(model: Buffer) {
  if (model.length < 28) throw Error("Truncated model");
  const size = model.readUInt32LE(12);
  if (
    model.length > modelLimit ||
    model.toString("ascii", 0, 4) !== "glTF" ||
    model.readUInt32LE(4) !== 2 ||
    model.readUInt32LE(8) !== model.length ||
    size > 512 * 1024 ||
    model.toString("ascii", 16, 20) !== "JSON" ||
    size + 28 > model.length ||
    model.toString("ascii", size + 24, size + 28) !== "BIN\0" ||
    model.readUInt32LE(20 + size) !== model.length - 28 - size
  )
    throw Error("Expected a binary GLB 2.0 file up to 8 MiB");
  const g = JSON.parse(model.toString("utf8", 20, 20 + size));
  const node = g.nodes?.[0],
    mesh = g.meshes?.[0],
    primitive = mesh?.primitives?.[0];
  const position = g.accessors?.[primitive?.attributes?.POSITION];
  const texture =
    g.materials?.[primitive?.material]?.pbrMetallicRoughness?.baseColorTexture
      ?.index;
  if (
    g.asset?.version !== "2.0" ||
    g.textures?.[texture]?.source !== 0 ||
    !position ||
    position.type !== "VEC3" ||
    position.count > 160000 ||
    !Array.isArray(position.min) ||
    !Array.isArray(position.max) ||
    Math.abs(position.min[1]) > 0.025 ||
    Math.abs(position.max[1] - 1) > 0.025 ||
    !Array.isArray(g.bufferViews) ||
    g.bufferViews.length > 64 ||
    g.bufferViews.some(
      (v: { buffer: number; byteLength: number; byteOffset?: number }) =>
        v.buffer !== 0 ||
        !Number.isInteger(v.byteLength) ||
        v.byteLength < 1 ||
        !Number.isInteger(v.byteOffset ?? 0) ||
        (v.byteOffset ?? 0) < 0 ||
        (v.byteOffset ?? 0) + v.byteLength > model.length - 28 - size,
    ) ||
    !g.bufferViews[g.images?.[0]?.bufferView] ||
    !Array.isArray(g.accessors) ||
    g.accessors.length > 32 ||
    g.buffers?.length !== 1 ||
    g.images?.length !== 1 ||
    g.images[0].bufferView == null ||
    !["image/jpeg", "image/png"].includes(g.images[0].mimeType) ||
    [...g.buffers, ...g.images].some((x) => "uri" in x) ||
    g.extensionsRequired?.length ||
    g.scenes?.length !== 1 ||
    g.scenes[0]?.nodes?.length !== 1 ||
    g.scenes[0].nodes[0] !== 0 ||
    g.nodes?.length !== 1 ||
    node.mesh !== 0 ||
    node.children ||
    node.rotation ||
    node.translation ||
    node.scale ||
    node.matrix ||
    g.meshes?.length !== 1 ||
    mesh.primitives?.length !== 1 ||
    g.skins?.length ||
    primitive.targets ||
    (primitive.mode ?? 4) !== 4 ||
    primitive.attributes?.POSITION == null ||
    primitive.attributes?.TEXCOORD_0 == null ||
    !g.accessors?.every(
      (a: { count: number; bufferView: number; sparse?: unknown }) =>
        !a.sparse &&
        !!g.bufferViews[a.bufferView] &&
        Number.isSafeInteger(a.count) &&
        a.count > 0 &&
        a.count <= 600000,
    )
  )
    throw Error(
      "Expected one static mesh with applied transforms and one embedded PNG or JPEG",
    );
}
export function apartmentAssets(home: string) {
  const dir = join(home, "apartment-five");
  const engine = join(dir, "three.js"),
    models = residents.map((id) => join(dir, id + ".glb"));
  try {
    if (!lstatSync(dir).isDirectory()) return;
    for (const file of [engine, ...models]) {
      const stat = lstatSync(file);
      if (
        !stat.isFile() ||
        stat.size < 28 ||
        stat.size > (file === engine ? 2 * 1024 * 1024 : modelLimit)
      )
        return;
    }
    return { engine, models };
  } catch {
    return;
  }
}
// A complete user pack takes precedence. Never mix models from two packs.
export function resolveApartment(home: string) {
  return (
    apartmentAssets(home) ?? apartmentAssets(join(import.meta.dirname, ".."))
  );
}
export async function apartment(home: string, res: ServerResponse) {
  const assets = resolveApartment(home);
  if (!assets) return res.writeHead(404).end();
  const nonce = randomBytes(16).toString("base64");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader(
    "Content-Security-Policy",
    [
      "sandbox allow-scripts",
      "default-src 'none'",
      "frame-ancestors 'self'",
      "base-uri 'none'",
      "form-action 'none'",
      "connect-src blob:",
      "img-src blob: data:",
      "style-src 'nonce-" + nonce + "'",
      "script-src 'nonce-" + nonce + "'",
    ].join("; "),
  );
  try {
    const [engine, models, html, script] = await Promise.all([
      readFile(assets.engine),
      Promise.all(assets.models.map((path) => readFile(path))),
      readFile(new URL("../web/apartment.html", import.meta.url), "utf8"),
      readFile(new URL("../web/apartment.js", import.meta.url), "utf8"),
    ]);
    if (createHash("sha256").update(engine).digest("hex") !== engineDigest)
      throw Error();
    models.forEach(validateModel);
    return res.end(
      html
        .replaceAll("PUB_NONCE", nonce)
        .replace("SCENE_JS", () =>
          script.replace("MODEL_B64", () =>
            JSON.stringify(models.map((m) => m.toString("base64"))),
          ),
        )
        .replace("ENGINE_JS", () => engine.toString("utf8")),
    );
  } catch {
    return res.writeHead(503).end("公寓资源不完整，请重新安装本地资源。");
  }
}
