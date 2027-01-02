import { park } from "./keepalive.ts";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";

// The CLI binds a stream to a single conversation. Only an explicit resume
// of that conversation can take the idle process. Never replay a sent turn.
type Idle = {
  child: ChildProcessWithoutNullStreams;
  session?: string;
  room?: string;
  model: string;
  cwd: string;
  cancel: () => void;
};
let idle: Idle | undefined;
function stop(child: Idle["child"]) {
  child.stdin.end();
  setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null)
      child.kill("SIGKILL");
  }, 1500).unref();
}
export function closeChat() {
  if (!idle) return;
  idle.cancel();
  stop(idle.child);
  idle = undefined;
}

function start(
  bin: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
) {
  const child = spawn(bin, args, { cwd, env, windowsHide: true });
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdin.on("error", () => {
    child.kill();
  });
  child.once("close", () => {
    if (idle?.child === child) {
      idle.cancel();
      idle = undefined;
    }
  });
  child.once("error", () => {
    if (idle?.child === child) closeChat();
  });
  return child;
}
export function prepareGemini(
  bin: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  model: string,
  room: string,
) {
  if (idle) return;
  const child = start(bin, args, cwd, env);
  idle = { child, cwd, model, room, cancel: park("spare", closeChat) };
}
export function streamChat<T extends { id: string }>(
  bin: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  model: string,
  session: string | undefined,
  input: string,
  signal: AbortSignal,
  decode: (row: string) => T,
  progress?: (stage: string) => void,
  room?: string,
): Promise<T> {
  signal.throwIfAborted();
  let child: Idle["child"];
  if (
    idle &&
    idle.session === session &&
    idle.room === room &&
    idle.cwd === cwd &&
    idle.model === model &&
    idle.child.stdin.writable &&
    idle.child.exitCode === null &&
    idle.child.signalCode === null
  ) {
    idle.cancel();
    child = idle.child;
    idle = undefined;
  } else {
    closeChat();
    child = start(bin, args, cwd, env);
  }
  return new Promise<T>((resolve, reject) => {
    let partial = "",
      diagnostics = "",
      size = 0,
      done = false;
    const timer = setTimeout(() => fail("响应超过 180 秒"), 180000);
    function cleanup() {
      done = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      child.off("close", closed).off("error", error);
      child.stdout.off("data", read);
      child.stderr.off("data", log);
    }
    function fail(message: string) {
      if (done) return;
      cleanup();
      child.kill();
      stop(child);
      reject(Error("Gemini · " + message));
    }
    function abort() {
      fail("已停止");
    }
    function error() {
      fail("无法启动，请检查 CLI 路径");
    }
    function log(s: string) {
      diagnostics = (diagnostics + s).slice(-8192);
    }
    function closed() {
      fail(
        /429|quota|rate limit|resource.exhausted/i.test(diagnostics)
          ? "用量受限，请稍后重试"
          : /401|invalid_grant|unauthenticated|sign in to/i.test(diagnostics)
            ? "请先在终端运行 agy login，然后重试"
            : "未返回完整消息，请检查登录和 CLI 版本",
      );
    }
    function read(s: string) {
      size += s.length;
      if (size > 1e6) return fail("输出过长");
      if (/"text_delta"|"type"\s*:\s*"text"/.test(s)) progress?.("正在输入");
      const rows = (partial + s).split("\n");
      partial = rows.pop()!;
      for (const row of rows) {
        if (done) return;
        if (!row.trimStart().startsWith("{")) continue;
        try {
          const event = JSON.parse(row);
          if (event.event !== "result") {
            if (event.event === "error") log(row);
            continue;
          }
          if (event.result?.status !== "SUCCESS") {
            log(row);
            return closed();
          }
          const reply = decode(row);
          if (session && session !== reply.id) return fail("会话不匹配");
          cleanup();
          closeChat();
          idle = {
            child,
            session: reply.id,
            model,
            cwd,
            room,
            cancel: park("chat", closeChat),
          };
          resolve(reply);
          return;
        } catch {
          return fail("未返回完整消息，请检查 CLI 版本");
        }
      }
    }
    child.once("error", error).once("close", closed);
    child.stdout.on("data", read);
    child.stderr.on("data", log);
    signal.addEventListener("abort", abort, { once: true });
    child.stdin.write(input);
  });
}
