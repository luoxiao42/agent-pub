import { evidence } from "./research.ts";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { homedir } from "node:os";
import type { Agent, Runner } from "./room.ts";

function findCli(command: string, fallback: string) {
  if (!existsSync(fallback)) return command;
  return (process.env.PATH || "")
    .split(":")
    .some((dir) => dir && existsSync(join(dir, command)))
    ? command
    : fallback;
}
const bins: Record<string, string> = {
  Gemini:
    process.env.AGY_BIN ||
    findCli("agy", join(homedir(), ".agent-pub/bin/agy")),
  Codex:
    process.env.CODEX_BIN ||
    findCli(
      "codex",
      "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex",
    ),
  Grok:
    process.env.GROK_BIN || findCli("grok", join(homedir(), ".grok/bin/grok")),
};
// Never pass the server's entire environment to a model process. Preserve
// local login directories, networking, locale and the selected CLI's own auth.
export function cliEnv(who: Agent, env = process.env) {
  const allowed = [
    "PATH",
    "HOME",
    "USER",
    "LOGNAME",
    "SHELL",
    "TMPDIR",
    "TMP",
    "TEMP",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
    "TZ",
    "TERM",
    "XDG_CONFIG_HOME",
    "XDG_DATA_HOME",
    "XDG_CACHE_HOME",
    "XDG_RUNTIME_DIR",
    "XDG_STATE_HOME",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
    "http_proxy",
    "https_proxy",
    "all_proxy",
    "no_proxy",
    "SSL_CERT_FILE",
    "SSL_CERT_DIR",
    "NODE_EXTRA_CA_CERTS",
    "REQUESTS_CA_BUNDLE",
    ...(who === "Codex"
      ? ["CODEX_HOME", "CODEX_API_KEY", "OPENAI_API_KEY"]
      : who === "Grok"
        ? ["XAI_API_KEY", "GROK_HOME"]
        : ["GEMINI_API_KEY"]),
  ];
  const out: NodeJS.ProcessEnv = { NO_COLOR: "1" };
  for (const name of allowed)
    if (env[name] !== undefined) out[name] = env[name];
  return out;
}
// Grok reads a file path. An unlinked, seekable stdin works on macOS and
// Linux even where an ordinary Node pipe cannot be reopened as /dev/stdin.
function grokInput(cwd: string, prompt: string) {
  const file = join(cwd, ".prompt-" + randomUUID());
  const fd = openSync(file, "wx+", 0o600);
  try {
    unlinkSync(file);
    const data = Buffer.from(prompt);
    let offset = 0;
    while (offset < data.length) {
      const written = writeSync(fd, data, offset, data.length - offset, offset);
      if (!written) throw Error("无法准备模型输入");
      offset += written;
    }
    return fd;
  } catch (err) {
    closeSync(fd);
    throw err;
  }
}
export function version(a: Agent) {
  const proc = spawnSync(bins[a], ["--version"], {
    timeout: 5000,
    env: cliEnv(a),
    encoding: "utf8",
  });
  return proc.status === 0 ? proc.stdout.trim().split("\n")[0] : null;
}
export function decodeCodex(data: string, web = false) {
  const hits: unknown[] = [];
  let searched = false;
  let text = "",
    id = "",
    done = false;
  for (const line of data.trim().split("\n")) {
    const e = JSON.parse(line);
    if (web && e.type === "item.completed" && e.item?.type === "web_search") {
      searched = true;
      if (Array.isArray(e.item.results)) hits.push(...e.item.results);
    }
    if (e.type === "thread.started") id = e.thread_id;
    if (
      e.type === "item.completed" &&
      e.item.type === "agent_message" &&
      e.item.phase !== "commentary"
    )
      text = e.item.text;
    if (e.type === "turn.completed") done = true;
  }
  if (!text || !id || !done)
    throw Error("Codex 未返回完整消息，请检查 CLI 版本");
  return {
    text,
    id,
    ...(web ? { evidence: evidence("Codex 搜索", searched, text, hits) } : {}),
  };
}
// Parse only public result fields; never forward tool inputs or diagnostics.
export function decodeGemini(out: string, web: boolean) {
  let searched = false,
    data;
  for (const line of out.trim().split("\n")) {
    const event = JSON.parse(line);
    const step = event.step_update;
    if (step?.tool_name === "search_web" && step.state === "DONE")
      searched = true;
    if (event.event === "result") data = event.result;
  }
  if (
    data?.status !== "SUCCESS" ||
    !data.response?.trim() ||
    !data.conversation_id
  )
    throw Error();
  return {
    id: data.conversation_id,
    text: data.response,
    ...(web
      ? { evidence: evidence("Gemini 搜索", searched, data.response) }
      : {}),
  };
}
export function decodeGrok(out: string, id: string) {
  let text = "",
    done = false,
    searched = false,
    x = false;
  const ids = new Set<string>(),
    hits: unknown[] = [];
  for (const line of out.trim().split("\n")) {
    const e = JSON.parse(line);
    if (e.type === "tool_call" && e.rawInput?.variant === "WebSearch")
      ids.add(e.toolCallId);
    if (
      e.type === "tool_call_update" &&
      ids.has(e.toolCallId) &&
      e.status === "completed"
    ) {
      searched = true;
      const output = e.rawOutput;
      if (
        /site:(?:www\.)?(?:x|twitter)\.com\b/i.test(output?.action?.query ?? "")
      )
        x = true;
      if (Array.isArray(output?.results)) hits.push(...output.results);
    }
    if (e.type === "text" && typeof e.data === "string") text += e.data;
    if (e.type === "end") done = e.stopReason === "end_turn";
  }
  if (!done || !text.trim()) throw Error();
  return {
    id,
    text: text.trim(),
    evidence: evidence(x ? "网页搜 X" : "Grok 网页搜索", searched, text, hits),
  };
}
export const run: Runner = (
  who,
  prompt,
  session,
  signal,
  workTokens,
  web = false,
) =>
  new Promise((resolve, reject) => {
    const codex = who === "Codex",
      id = session || randomUUID();
    const gemini = who === "Gemini";
    const args = gemini
      ? [
          "--sandbox",
          "--disable-slash-commands",
          "--model",
          process.env.GEMINI_MODEL || "gemini-4-neon-low",
          "--input-format",
          "stream-json",
          "--output-format",
          "stream-json",
          "--settings",
          JSON.stringify({
            permissions: {
              deny: [
                "command(*)",
                "mcp(*)",
                "read_file(*)",
                "write_file(*)",
                "read_url(*)",
                ...(!web ? ["search_web(*)"] : []),
              ],
            },
          }),
          ...(session ? ["--conversation", session] : []),
        ]
      : codex
        ? [
            "exec",
            "--ignore-user-config",
            "-s",
            "read-only",
            "--web-search",
            web ? "live" : "disabled",
            "-c",
            'approval_policy="never"',
            "-c",
            "features.shell_tool=false",
            ...(session ? ["resume"] : []),
            "--skip-git-repo-check",
            "--json",
            ...(session ? [session] : []),
            "-",
          ]
        : [
            "--output-format",
            web ? "streaming-json" : "plain",
            ...(workTokens ? ["--reasoning-effort", "low"] : []),
            "--tools",
            web ? "web_search" : "",
            "--no-subagents",
            ...(web
              ? ["--disallowed-tools", "search_tool,use_tool"]
              : ["--disable-web-search"]),
            "--permission-mode",
            "plan",
            "--max-turns",
            web ? "5" : "1",
            session ? "--resume" : "--session-id",
            id,
            "--prompt-file",
            "/dev/stdin",
          ];
    // Grok scopes session lookup by working directory. Never run inside the user's project.
    const cwd = join(
      process.env.AGENT_PUB_HOME || join(homedir(), ".agent-pub"),
      "work",
      who,
    );
    mkdirSync(cwd, { recursive: true, mode: 0o700 });
    const child = (() => {
      const fd = who === "Grok" ? grokInput(cwd, prompt) : undefined;
      try {
        return spawn(bins[who], args, {
          cwd,
          env: cliEnv(who),
          stdio: [fd ?? "pipe", "pipe", "pipe"],
        });
      } finally {
        if (fd !== undefined) closeSync(fd);
      }
    })();
    let out = "",
      diagnostics = "",
      failure = "";
    const stop = () => {
      child.kill("SIGTERM");
      setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null)
          child.kill("SIGKILL");
      }, 1500).unref();
    };
    const seconds = workTokens ? 420 : 180;
    const timer = setTimeout(() => {
      failure = "响应超过 " + seconds + " 秒";
      stop();
    }, seconds * 1000);
    signal.addEventListener("abort", stop, { once: true });
    child.stdin?.on("error", () => {});
    child.stdin?.end(
      gemini
        ? JSON.stringify({ event: "user", message: { content: prompt } }) + "\n"
        : prompt,
    );
    child.on("error", () => {
      failure = "无法启动，请检查 CLI 路径";
    });
    child.stdout!.setEncoding("utf8").on("data", (s) => {
      if (out.length < 1e6) out += s;
      else {
        failure = "输出过长";
        stop();
      }
    });
    child.stderr!.setEncoding("utf8").on("data", (s) => {
      diagnostics = (diagnostics + s).slice(-8192);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      const log = out + "\n" + diagnostics;
      if (!failure && (code !== 0 || !out.trim() || signal.aborted)) {
        failure =
          /not signed in|invalid_grant|401|unauthenticated|sign in to/i.test(
            log,
          )
            ? "请先在终端运行 " +
              (codex ? "codex login" : gemini ? "agy login" : "grok login") +
              "，然后重试"
            : /429|quota|rate limit/i.test(log)
              ? "用量受限，请稍后重试"
              : "未能完成回复，请检查登录和 CLI 版本（退出码 " + code + "）";
      }
      if (failure) return reject(Error(who + " · " + failure));
      try {
        if (gemini) return resolve(decodeGemini(out, web));
        resolve(
          codex
            ? decodeCodex(out, web)
            : web
              ? decodeGrok(out, id)
              : { text: out.trim(), id },
        );
      } catch {
        reject(Error(who + " 未返回完整消息，请检查模型、权限或版本"));
      }
    });
  });
