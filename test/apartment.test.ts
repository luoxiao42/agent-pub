import { createHash } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  mkdirSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  apartmentAssets,
  resolveApartment,
  validateModel,
  residents,
  engineDigest,
} from "../src/apartment.ts";

// Minimal structural fixture, not a character or real texture.
function fixture(edit?: (g: Record<string, unknown>) => void) {
  const g = {
    asset: { version: "2.0" },
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [
      {
        primitives: [
          { attributes: { POSITION: 0, TEXCOORD_0: 1 }, material: 0 },
        ],
      },
    ],
    buffers: [{ byteLength: 64 }],
    bufferViews: [{ buffer: 0, byteLength: 64 }],
    accessors: [
      { bufferView: 0, count: 3, min: [0, 0, 0], max: [1, 1, 1], type: "VEC3" },
      { bufferView: 0, count: 3, type: "VEC2" },
    ],
    textures: [{ source: 0 }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    images: [{ bufferView: 0, mimeType: "image/jpeg" }],
  };
  edit?.(g);
  const json = Buffer.from(JSON.stringify(g)),
    len = Math.ceil(json.length / 4) * 4;
  const data = Buffer.alloc(28 + len + 64, 32);
  data.write("glTF");
  data.writeUInt32LE(2, 4);
  data.writeUInt32LE(data.length, 8);
  data.writeUInt32LE(len, 12);
  data.write("JSON", 16);
  json.copy(data, 20);
  data.writeUInt32LE(64, len + 20);
  data.write("BIN\0", len + 24);
  return data;
}
test("only bounded local GLBs with applied transforms and embedded textures pass the room preflight", () => {
  validateModel(fixture());
  for (const bad of [
    fixture(
      (g) =>
        (g.images = [
          {
            bufferView: 0,
            mimeType: "image/jpeg",
            uri: "https://example.org/file",
          },
        ]),
    ),
    fixture((g) => (g.buffers = [{ uri: "local.bin" }])),
    fixture((g) => (g.nodes = [{ mesh: 0, scale: [2, 2, 2] }])),
    fixture((g) => (g.bufferViews = [{ buffer: 0, byteLength: 5000 }])),
    fixture((g) => (g.extensionsRequired = ["KHR_draco_mesh_compression"])),
    fixture().subarray(0, 47),
    Buffer.alloc(5),
  ])
    assert.throws(() => validateModel(bad));
});
test("bundled apartment works offline and incomplete or unsafe local packs are ignored", (t) => {
  const base = mkdtempSync(join(tmpdir(), "pub-assets-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const dir = join(base, "apartment-five");
  const builtIn = resolveApartment(base);
  assert.ok(builtIn);
  assert.equal(builtIn.models.length, 5);
  builtIn.models.forEach((file) => validateModel(readFileSync(file)));
  assert.equal(
    createHash("sha256").update(readFileSync(builtIn.engine)).digest("hex"),
    engineDigest,
  );
  mkdirSync(dir);
  writeFileSync(join(dir, "three.js"), Buffer.alloc(55));
  assert.equal(apartmentAssets(base), undefined);
  for (const name of residents)
    writeFileSync(join(dir, name + ".glb"), fixture());
  assert.equal(resolveApartment(base)?.engine, join(dir, "three.js"));
  const selected = join(dir, "fish.glb");
  writeFileSync(selected, Buffer.alloc(8 * 1024 * 1024 + 1));
  assert.equal(apartmentAssets(base), undefined);
  assert.deepEqual(resolveApartment(base), builtIn);
  if (process.platform !== "win32") {
    unlinkSync(selected);
    symlinkSync(join(dir, "gpt.glb"), selected);
    assert.equal(apartmentAssets(base), undefined);
  }
});
