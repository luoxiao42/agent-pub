import { execFile } from "node:child_process";
import { freemem, totalmem } from "node:os";
import { performance } from "node:perf_hooks";

type Kind = "spare" | "chat" | "image";
const gib = totalmem() / 2 ** 30;

// macOS uses free pages as a cache. Follow the kernel's pressure signal.
function sample() {
  if (process.platform !== "darwin") {
    const available = freemem();
    return Promise.resolve(
      available < Math.max(512 * 2 ** 20, totalmem() * 0.05)
        ? 4
        : available < Math.max(2 * 2 ** 30, totalmem() * 0.15)
          ? 2
          : 1,
    );
  }
  return new Promise<number>((resolve) => {
    execFile(
      "/usr/sbin/sysctl",
      ["-n", "kern.memorystatus_vm_pressure_level"],
      { timeout: 1000 },
      (err, out) => resolve(err ? 0 : Number(out)),
    );
  });
}
export function lifetime(kind: Kind, pressure: number, gb = gib) {
  if (pressure >= 4) return 0;
  if (pressure !== 1)
    return kind === "chat" ? (pressure === 2 ? 45000 : 90000) : 0;
  if (kind === "spare") return gb >= 12 ? 30000 : 0;
  if (kind === "image") return 180000;
  return gb >= 32 ? 900000 : gb >= 16 ? 600000 : gb >= 12 ? 180000 : 90000;
}
let next = 0,
  pending: Promise<number> | undefined;
function pressure() {
  if (!pending || performance.now() >= next) {
    next = performance.now() + 4000;
    pending = sample();
  }
  return pending;
}
export async function canPrepare(kind: "spare" | "image" = "spare") {
  return lifetime(kind, await pressure()) > 0;
}
const parked = new Map<() => void, { kind: Kind; since: number }>();
let timer: NodeJS.Timeout | undefined;
async function sweep() {
  const level = await pressure();
  const now = performance.now();
  for (const [dispose, { kind, since }] of parked) {
    if (now - since >= lifetime(kind, level)) {
      remove(dispose);
      dispose();
    }
  }
}
function remove(dispose: () => void) {
  parked.delete(dispose);
  if (!parked.size) {
    clearInterval(timer);
    timer = undefined;
  }
}
export function park(kind: Kind, dispose: () => void) {
  parked.set(dispose, { kind, since: performance.now() });
  timer ??= setInterval(sweep, 10000).unref();
  void sweep();
  return () => remove(dispose);
}
