import { canPrepare } from "./keepalive.ts";
import { prepareProcess, processChat, liveId } from "./chat-process.ts";
import { prepareGemini, streamChat } from "./gemini-stream.ts";
import { grokModel, readImage, warmImage } from "./acp.ts";
import { tokens, turnUsage, type TokenUsage } from "./usage.ts";
import { evidence } from "./research.ts";
import { execFile, spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join, delimiter, isAbsolute } from "node:path";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  unlinkSync,
  writeSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { homedir } from "node:os";
import type { Agent, Runner } from "./room.ts";

function findCli(command: string, fallback: string) {
  if (process.platform === "win32") {
    const file = command + ".exe";
    for (const dir of (process.env.PATH || "").split(delimiter)) {
      if (isAbsolute(dir) && existsSync(join(dir, file)))
        return join(dir, file);
    }
    return join(homedir(), ".agent-pub", "bin", file);
  }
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
    ...(process.platform === "win32"
      ? [
          "USERPROFILE",
          "APPDATA",
          "LOCALAPPDATA",
          "SystemRoot",
          "WINDIR",
          "COMSPEC",
          "PATHEXT",
          "ProgramFiles",
        ]
      : []),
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
// Probe each binary once, without sending prompts. Older CLIs can use the
// existing flags without replaying a failed, potentially billable turn.
const supported = new Map<string, Promise<string[]>>();
export function leanFlags(who: string, help: string) {
  if (
    who === "Gemini" &&
    help.includes("--input-format") &&
    help.includes("stream-json")
  )
    return ["stream-json"];
  const flags =
    who === "Codex"
      ? ["--no-subagents", "--no-read-memories"]
      : who === "Grok"
        ? ["--no-memory"]
        : [];
  return flags.filter((flag) => help.split(/\s+/).includes(flag));
}
function discover(who: string) {
  if (who !== "Codex" && who !== "Grok" && who !== "Gemini")
    return Promise.resolve([]);
  let pending = supported.get(who);
  if (!pending) {
    pending = new Promise<string[]>((resolve) => {
      const args = who === "Codex" ? ["exec", "--help"] : ["--help"];
      execFile(
        bins[who],
        args,
        { env: cliEnv(who), timeout: 3000, windowsHide: true, cwd: homedir() },
        (err, out, diagnostics) =>
          resolve(err ? [] : leanFlags(who, out + "\n" + diagnostics)),
      ).stdin?.end();
    });
    supported.set(who, pending);
  }
  return pending;
}
export function version(a: Agent) {
  const proc = spawnSync(bins[a], ["--version"], {
    windowsHide: true,
    timeout: 5000,
    env: cliEnv(a),
    encoding: "utf8",
  });
  return proc.status === 0 ? proc.stdout.trim().split("\n")[0] : null;
}
export function decodeCodex(data: string, web = false) {
  const hits: unknown[] = [];
  let searched = 0;
  let usage: TokenUsage | undefined;
  let model: string | undefined;
  let text = "",
    id = "",
    done = false;
  for (const line of data.trim().split("\n")) {
    if (!line.trimStart().startsWith("{")) continue;
    const e = JSON.parse(line);
    if (web && e.type === "item.completed" && e.item?.type === "web_search") {
      searched++;
      if (Array.isArray(e.item.results)) hits.push(...e.item.results);
    }
    if (e.type === "thread.started") id = e.thread_id;
    if (typeof e.model === "string") model = e.model;
    if (
      e.type === "item.completed" &&
      e.item.type === "agent_message" &&
      e.item.phase !== "commentary"
    )
      text = e.item.text;
    if (e.type === "turn.completed") {
      done = true;
      usage = tokens(e.usage);
    }
  }
  if (!text || !id || !done)
    throw Error("Codex 未返回完整消息，请检查 CLI 版本");
  return {
    text,
    id,
    model,
    usage,
    ...(web
      ? { evidence: evidence("Codex 搜索", searched > 0, text, hits, searched) }
      : {}),
  };
}
export const chatModel = process.env.GEMINI_MODEL || "gemini-helium-low";
export const taskModel = process.env.GEMINI_MODEL || "gemini-4-neon-low";
// Parse only public result fields; never forward tool inputs or diagnostics.
export function decodeGemini(out: string, web: boolean, requested = chatModel) {
  let searched = 0,
    data;
  for (const line of out.trim().split("\n")) {
    if (!line.trimStart().startsWith("{")) continue;
    const event = JSON.parse(line);
    const step = event.step_update;
    if (step?.tool_name === "search_web" && step.state === "DONE") searched++;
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
    model: data.model || requested,
    usage: tokens(
      data.usage ?? data.usageMetadata ?? data.usage_metadata ?? data,
    ),
    ...(web
      ? {
          evidence: evidence(
            "Gemini 搜索",
            searched > 0,
            data.response,
            [],
            searched,
          ),
        }
      : {}),
  };
}
export function decodeGrok(out: string, id: string) {
  let text = "",
    done = false,
    searched = 0,
    failed = 0,
    x = false;
  let usage: TokenUsage | undefined;
  const ids = new Set<string>(),
    hits: unknown[] = [];
  for (const line of out.trim().split("\n")) {
    if (!line.trimStart().startsWith("{")) continue;
    const e = JSON.parse(line);
    if (
      e.type === "tool_call_update" &&
      e.status === "failed" &&
      ids.delete(e.toolCallId)
    )
      failed++;
    if (
      e.type === "tool_call" &&
      e.toolCallId != null &&
      e.rawInput?.variant === "WebSearch"
    )
      ids.add(e.toolCallId);
    if (
      e.type === "tool_call_update" &&
      ids.has(e.toolCallId) &&
      e.status === "completed"
    ) {
      searched++;
      ids.delete(e.toolCallId);
      const output = e.rawOutput;
      if (
        /site:(?:www\.)?(?:x|twitter)\.com\b/i.test(output?.action?.query ?? "")
      )
        x = true;
      if (Array.isArray(output?.results)) hits.push(...output.results);
    }
    if (e.type === "text" && typeof e.data === "string") text += e.data;
    if (e.type === "end") {
      done = e.stopReason === "end_turn";
      usage = tokens(e.usage);
    }
  }
  if (!done || !text.trim()) throw Error();
  return {
    id,
    text: text.trim(),
    usage,
    model: undefined as string | undefined,
    evidence: evidence(
      x ? "网页搜 X" : "Grok 网页搜索",
      searched > 0,
      text,
      hits,
      searched,
      failed,
    ),
  };
}
// Grok also exposes local per-turn numbers when the output stream omits usage.
function grokUsage(
  cwd: string,
  id: string,
  started: number,
): Promise<{ usage?: TokenUsage; model?: string } | undefined> {
  return new Promise((resolve) => {
    execFile(
      bins.Grok,
      ["usage", id],
      {
        cwd,
        windowsHide: true,
        env: cliEnv("Grok"),
        timeout: 1500,
        maxBuffer: 512000,
      },
      (err, out) => {
        if (err) return resolve(undefined);
        try {
          const data = JSON.parse(out);
          if (data.sessionId !== id || !Array.isArray(data.turns))
            return resolve(undefined);
          const turn = data.turns.at(-1);
          resolve(
            Date.parse(turn?.endedAt) >= started
              ? { usage: tokens(turn), model: turn.primaryModelId }
              : undefined,
          );
        } catch {
          resolve(undefined);
        }
      },
    ).stdin?.end();
  });
}
export function warmPicture(who: string) {
  if (who === "Gemini" || who === "Grok")
    warmImage({ bin: bins[who], env: cliEnv(who), gemini: who === "Gemini" });
}
function workDir(who: string) {
  return join(
    process.env.AGENT_PUB_HOME || join(homedir(), ".agent-pub"),
    "work",
    who,
  );
}
function geminiArgs(
  requested: string,
  web: boolean,
  chat: boolean,
  session?: string,
) {
  return [
    "--sandbox",
    "--disable-slash-commands",
    ...(chat && requested.endsWith("-low") ? ["--effort", "low"] : []),
    "--model",
    requested,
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
  ];
}
export async function warmText(
  who: string,
  room: string,
  model = chatModel,
  valid = () => true,
) {
  if (!["Codex", "Grok", "Gemini"].includes(who) || !(await canPrepare()))
    return;
  const flags = await discover(who);
  if (
    !valid() ||
    !flags.includes(
      who === "Gemini"
        ? "stream-json"
        : who === "Grok"
          ? "--no-memory"
          : "--no-read-memories",
    )
  )
    return;
  const cwd = workDir(who),
    bin = bins[who],
    env = cliEnv(who);
  mkdirSync(cwd, { recursive: true, mode: 0o700 });
  if (who === "Gemini")
    prepareGemini(bin, geminiArgs(model, false, true), cwd, env, model, room);
  else await prepareProcess({ who, room, cwd, bin, env });
}
export const run: Runner = async (
  who,
  prompt,
  session,
  signal,
  workTokens,
  web = false,
  image,
  progress,
  frame,
) => {
  const extra =
    !image &&
    (who === "Grok" ||
      (who === "Gemini" &&
        frame?.reusable &&
        !web &&
        workTokens === undefined) ||
      (who === "Codex" && !session && workTokens === undefined))
      ? await discover(who)
      : [];
  signal.throwIfAborted();
  const cwd = workDir(who);
  if (
    (who === "Grok" || who === "Codex") &&
    frame?.reusable &&
    frame.room &&
    !image &&
    !web &&
    workTokens === undefined &&
    (session
      ? liveId(session)
      : extra.includes(who === "Grok" ? "--no-memory" : "--no-read-memories"))
  ) {
    mkdirSync(cwd, { recursive: true, mode: 0o700 });
    const reply = await processChat(
      { who, room: frame.room, cwd, bin: bins[who], env: cliEnv(who) },
      session,
      prompt,
      signal,
      progress,
    );
    if (reply) return reply;
  }
  if (session && liveId(session)) throw Error("聊天会话不匹配");
  return new Promise<Awaited<ReturnType<Runner>>>((resolve, reject) => {
    const codex = who === "Codex",
      id = session || randomUUID();
    const gemini = who === "Gemini";
    const requested =
      frame?.geminiModel || (workTokens === undefined ? chatModel : taskModel);
    if (image && (gemini || who === "Grok")) {
      resolve(
        readImage({
          geminiModel: gemini ? requested : undefined,
          bin: bins[who],
          env: cliEnv(who),
          gemini,
          image,
          prompt,
          signal,
          progress,
        }),
      );
      return;
    }
    // Both chat schedulers omit the token budget. Workshops supply one.
    const chatEffort = workTokens === undefined ? ["--effort", "low"] : [];
    const args = gemini
      ? geminiArgs(requested, !!web, workTokens === undefined, session)
      : codex
        ? [
            "exec",
            "--ignore-user-config",
            ...extra,
            ...chatEffort,
            "-s",
            "read-only",
            "--web-search",
            web ? "live" : "disabled",
            "-c",
            'approval_policy="never"',
            "-c",
            "features.shell_tool=false",
            // Pub supplies its own conversation and tools.
            "-c",
            "features.apps=false",
            "-c",
            "features.plugins=false",
            "-c",
            "features.skip_host_skill_discovery=true",
            ...(session ? ["resume"] : []),
            "--skip-git-repo-check",
            "--json",
            ...(session ? [session] : []),
            "-",
          ]
        : [
            "--output-format",
            web ? "streaming-json" : "plain",
            "--model",
            grokModel,
            "--reasoning-effort",
            "low",
            "--tools",
            web ? "web_search" : "",
            "--no-subagents",
            ...extra,
            ...(web
              ? ["--disallowed-tools", "search_tool,use_tool"]
              : [
                  "--disable-web-search",
                  "--disallowed-tools",
                  "search_tool,use_tool",
                ]),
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
    mkdirSync(cwd, { recursive: true, mode: 0o700 });
    const input = gemini
      ? JSON.stringify({ event: "user", message: { content: prompt } }) + "\n"
      : prompt;
    if (gemini && extra.includes("stream-json")) {
      resolve(
        streamChat(
          bins.Gemini,
          args,
          cwd,
          cliEnv(who),
          requested,
          session,
          input,
          signal,
          (row) => decodeGemini(row, false, requested),
          progress,
          frame?.room,
        ),
      );
      return;
    }
    const started = Date.now();
    const photo =
      image && codex ? join(cwd, ".photo-" + randomUUID() + ".jpg") : undefined;
    if (photo) {
      writeFileSync(photo, image!, { mode: 0o600, flag: "wx" });
      args.splice(args.indexOf("--json"), 0, "--image=" + photo);
    }
    const promptFile =
      who === "Grok" && process.platform === "win32"
        ? join(cwd, ".prompt-" + randomUUID() + ".txt")
        : undefined;
    if (promptFile) {
      args[args.length - 1] = promptFile;
      try {
        writeFileSync(promptFile, prompt, { flag: "wx", mode: 0o600 });
      } catch (error) {
        rmSync(promptFile, { force: true });
        throw error;
      }
    }
    let failure = "";
    const cleanup = () => {
      for (const path of [promptFile, photo])
        if (path)
          try {
            rmSync(path, { force: true });
          } catch {
            failure = "无法清理临时文件，请检查应用工作目录";
          }
    };
    const child = (() => {
      const fd =
        who === "Grok" && !promptFile ? grokInput(cwd, prompt) : undefined;
      try {
        return spawn(bins[who], args, {
          windowsHide: true,
          cwd,
          env: cliEnv(who),
          stdio: [fd ?? "pipe", "pipe", "pipe"],
        });
      } catch (error) {
        cleanup();
        throw error;
      } finally {
        if (fd !== undefined) closeSync(fd);
      }
    })();
    let out = "",
      diagnostics = "";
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
    child.stdin?.end(promptFile ? undefined : input);
    child.on("error", () => {
      failure = "无法启动，请检查 CLI 路径";
    });
    let partial = "";
    const activeSearches = new Set<string>();
    child.stdout!.setEncoding("utf8").on("data", (s) => {
      if (out.length < 1e6) {
        out += s;
        if (web && progress) {
          const rows = (partial + s).split("\n");
          partial = rows.pop() || "";
          for (const row of rows) {
            if (!row.trimStart().startsWith("{")) continue;
            try {
              const e = JSON.parse(row);
              if (
                (e.item?.type === "web_search" && e.type === "item.started") ||
                (e.step_update?.tool_name === "search_web" &&
                  e.step_update.state === "ACTIVE")
              )
                progress("正在搜索网页");
              if (
                (e.item?.type === "web_search" &&
                  e.type === "item.completed") ||
                (e.step_update?.tool_name === "search_web" &&
                  e.step_update.state === "DONE")
              )
                progress("正在整理来源");
              if (
                e.type === "tool_call" &&
                e.rawInput?.variant === "WebSearch"
              ) {
                activeSearches.add(e.toolCallId);
                progress("正在搜索网页");
              }
              if (
                e.type === "tool_call_update" &&
                ["completed", "failed"].includes(e.status) &&
                activeSearches.delete(e.toolCallId) &&
                !activeSearches.size
              )
                progress("正在整理来源");
            } catch {}
          }
        }
        if (
          (!gemini && !codex && !web && s.trim()) ||
          /"agent_message"|"text_delta"|"type"\s*:\s*"text"/.test(s)
        )
          progress?.("正在输入");
      } else {
        failure = "输出过长";
        stop();
      }
    });
    child.stderr!.setEncoding("utf8").on("data", (s) => {
      diagnostics = (diagnostics + s).slice(-8192);
    });
    child.on("close", (code) => {
      cleanup();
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
        if (gemini) return resolve(decodeGemini(out, web, requested));
        if (codex) {
          const reply = decodeCodex(out, web);
          const counter = reply.usage;
          if (session)
            reply.usage =
              reply.id === session
                ? turnUsage(counter, frame?.counter)
                : undefined;
          return resolve({ ...reply, counter });
        }
        const reply = web
          ? decodeGrok(out, id)
          : { text: out.trim(), id, usage: undefined, model: undefined };
        resolve({ ...reply, deferredUsage: grokUsage(cwd, id, started) });
      } catch {
        reject(Error(who + " 未返回完整消息，请检查模型、权限或版本"));
      }
    });
  });
};
