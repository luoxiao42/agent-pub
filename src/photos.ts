import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Room } from "./room.ts";

export type Photo = { key: string; ocr: string; readers: string[] };
export const ocrBin = join(dirname(process.execPath), "LocalOCR");
export const canOCR = process.platform === "darwin" && existsSync(ocrBin);
export function decodePhoto(data: unknown) {
  if (
    typeof data !== "string" ||
    data.length > 3300000 ||
    !data.startsWith("/9j/")
  )
    throw Error("无效消息，图片格式或大小不符");
  const bytes = Buffer.from(data, "base64");
  if (bytes.at(-2) !== 255 || bytes.at(-1) !== 217)
    throw Error("无效消息，图片不完整");
  return bytes;
}
export function recognize(bytes: Buffer) {
  return new Promise<string>((resolve, reject) => {
    const child = execFile(
      ocrBin,
      [],
      { timeout: 15000, maxBuffer: 64000, env: { PATH: "/usr/bin:/bin" } },
      (err, out) => (err ? reject(err) : resolve(out.trim().slice(0, 3500))),
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(bytes);
  });
}
export class Photos {
  db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(
      "CREATE TABLE IF NOT EXISTS photos(key TEXT PRIMARY KEY,room TEXT,jpeg BLOB)",
    );
  }
  get(key: string) {
    const row = this.db.prepare("SELECT jpeg FROM photos WHERE key=?").get(key);
    return row ? Buffer.from(row.jpeg as Uint8Array) : undefined;
  }
  remove(room: string) {
    this.db.prepare("DELETE FROM photos WHERE room=?").run(room);
  }
  attach(
    r: Room,
    input: { data: string; ocr: string; readers: string[] },
    vision: string[],
    send: (photo: Photo) => void,
  ) {
    const { data, ocr, readers } = input;
    if (
      r.work ||
      typeof ocr !== "string" ||
      ocr.length > 3500 ||
      !Array.isArray(readers) ||
      readers.length > r.members.length ||
      new Set(readers).size !== readers.length ||
      readers.some((a) => !r.members.includes(a) || !vision.includes(a))
    )
      throw Error("请先检查收图成员，图片仅用于普通聊天");
    const key = randomUUID();
    this.db
      .prepare("INSERT INTO photos VALUES(?,?,?)")
      .run(key, r.id, decodePhoto(data));
    try {
      send({ key, ocr, readers });
    } catch (err) {
      this.db.prepare("DELETE FROM photos WHERE key=?").run(key);
      throw err;
    }
  }
}
