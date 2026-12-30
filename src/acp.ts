import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { tokens } from "./usage.ts";

export const grokModel = "grok-4.6";

type Config = { bin: string; gemini: boolean; env: NodeJS.ProcessEnv };
type Options = Config & {
  geminiModel?: string;
  signal: AbortSignal;
  image: Buffer;
  prompt: string;
  progress?: (stage: string) => void;
};
type Control = {
  id: string;
  currentValue: string;
  options?: { value: string }[];
};
type Result = {
  agentCapabilities?: {
    promptCapabilities?: { image?: boolean };
    sessionCapabilities?: { close?: object };
  };
  sessionId?: string;
  models?: { currentModelId?: string };
  configOptions?: Control[];
  usage?: unknown;
  _meta?: { turnUsage?: unknown };
  stopReason?: string;
};
const pool = new Map<boolean, PictureClient>();
const idleMs = 180000;
function diagnostic(raw: string, gemini: boolean) {
  if (/\b429\b|quota|rate.limit|resource.exhausted/i.test(raw))
    return "用量受限，请稍后再试";
  if (
    /\b401\b|invalid_grant|unauthenticated|not signed in|sign in to/i.test(raw)
  )
    return "请先在终端运行 " + (gemini ? "agy" : "grok") + " login";
  return "";
}
// Keep the transport warm, never reuse a chat session or accept tool permissions.
class PictureClient {
  gemini: boolean;
  dir = mkdtempSync(join(tmpdir(), "agent-pub-picture-"));
  child;
  seq = 0;
  busy = false;
  closed = false;
  canClose = false;
  idle?: NodeJS.Timeout;
  error = "";
  current?: { id: string; text: string; progress?: Options["progress"] };
  pending?: {
    id: number;
    resolve: (result: Result) => void;
    reject: (reason: Error) => void;
  };
  ready: Promise<Result>;
  constructor(config: Config) {
    this.gemini = config.gemini;
    const { gemini, env, bin } = config;
    const args = gemini
      ? [
          "acp",
          "--sandbox",
          "--include-default-customizations=false",
          "--disable-telemetry",
        ]
      : [
          "--tools",
          "",
          "--disable-web-search",
          "--no-subagents",
          "--permission-mode",
          "plan",
          "agent",
          "--no-leader",
          "stdio",
        ];
    this.child = spawn(bin, args, { cwd: this.dir, env, windowsHide: true });
    this.child.stderr.setEncoding("utf8").on("data", (s) => {
      this.error = diagnostic(s, gemini) || this.error;
    });
    this.child.on("error", () => this.stop("看图客户端未启动"));
    this.child.stdin.on("error", () => this.stop("看图通道关闭"));
    this.child.on("close", () => {
      this.stop("看图进程退出，请检查登录和版本");
      try {
        rmSync(this.dir, { recursive: true, force: true });
      } catch {}
    });
    createInterface({ input: this.child.stdout }).on("line", (line) =>
      this.receive(line),
    );
    this.ready = this.open();
    this.ready.catch(() => this.stop());
    this.recycle();
  }
  recycle() {
    clearTimeout(this.idle);
    this.idle = setTimeout(() => this.stop(), idleMs);
    this.idle.unref();
  }
  stop(reason = "图片会话已关闭") {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.idle);
    if (pool.get(this.gemini) === this) pool.delete(this.gemini);
    this.pending?.reject(Error(this.error || reason));
    this.pending = undefined;
    this.current = undefined;
    this.child.stdin.end();
    this.child.kill();
    setTimeout(() => {
      if (this.child.exitCode === null && this.child.signalCode === null)
        this.child.kill("SIGKILL");
    }, 1800).unref();
  }
  send(body: object) {
    this.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...body }) + "\n");
  }
  async call(method: string, params: object, ms = 20000) {
    if (this.closed || this.pending) throw Error("看图通道不可用");
    const id = ++this.seq;
    const timeout = setTimeout(() => this.stop("看图超时"), ms);
    try {
      return await new Promise<Result>((resolve, reject) => {
        this.pending = { id, resolve, reject };
        this.send({ id, method, params });
      });
    } finally {
      clearTimeout(timeout);
    }
  }
  receive(line: string) {
    if (this.closed || !line.trimStart().startsWith("{")) return;
    try {
      const msg = JSON.parse(line);
      if (msg.method) {
        if (msg.id != null) {
          if (msg.method === "session/request_permission")
            this.send({
              id: msg.id,
              result: { outcome: { outcome: "cancelled" } },
            });
          else
            this.send({
              id: msg.id,
              error: { code: -32601, message: "Unsupported" },
            });
          return;
        }
        const c = this.current;
        if (
          c &&
          msg.method === "session/update" &&
          msg.params.sessionId === c.id
        ) {
          const u = msg.params.update;
          if (u.sessionUpdate === "tool_call")
            return this.stop("图片轮不允许调用工具");
          if (
            u.sessionUpdate === "agent_message_chunk" &&
            u.content?.type === "text"
          ) {
            if (!c.text && u.content.text) c.progress?.("正在输入");
            c.text += u.content.text;
            if (c.text.length > 50000) this.stop("回复过长");
          }
        }
        return;
      }
      const p = this.pending;
      if (!p || msg.id !== p.id) return;
      this.pending = undefined;
      if (msg.error || !msg.result)
        p.reject(
          Error(
            diagnostic(line, this.gemini) ||
              this.error ||
              "图片请求失败，请检查客户端登录和版本",
          ),
        );
      else p.resolve(msg.result);
    } catch {
      this.stop("无法读取图片回复");
    }
  }
  async open() {
    const init = await this.call("initialize", {
      protocolVersion: 1,
      clientCapabilities: {},
    });
    if (!init.agentCapabilities?.promptCapabilities?.image)
      throw Error("当前 CLI 未声明图片支持");
    this.canClose = !!init.agentCapabilities.sessionCapabilities?.close;
    return this.session();
  }
  async session() {
    this.error = "";
    const r = await this.call("session/new", { cwd: this.dir, mcpServers: [] });
    if (!r.sessionId) throw Error("图片会话不可用");
    return r;
  }
  async run({ signal, image, prompt, progress, gemini, geminiModel }: Options) {
    if (this.busy) throw Error("图片通道正在使用");
    this.busy = true;
    clearTimeout(this.idle);
    const abort = () => this.stop("已停止看图");
    signal.addEventListener("abort", abort, { once: true });
    try {
      signal.throwIfAborted();
      progress?.("连接中");
      const session = await this.ready;
      signal.throwIfAborted();
      const sessionId = session.sessionId!;
      let model = session.models?.currentModelId;
      let controls = session.configOptions || [];
      const configure = async (
        configId: string,
        value: string,
        required = false,
      ) => {
        const opt = controls.find((x) => x.id === configId);
        if (opt?.currentValue === value) return;
        if (!opt?.options?.some((o) => o.value === value)) {
          if (required) throw Error("图片客户端不支持指定的模型或推理档位");
          return;
        }
        const r = await this.call("session/set_config_option", {
          sessionId,
          configId,
          value,
        });
        controls = r.configOptions ?? controls;
        if (
          !gemini &&
          required &&
          controls.find((o) => o.id === configId)?.currentValue !== value
        )
          throw Error("Grok 图片会话未切换到指定模型");
      };
      const desired = gemini
        ? geminiModel || process.env.GEMINI_MODEL
        : process.env.GROK_IMAGE_MODEL || grokModel;
      const level = gemini
        ? desired?.match(/-(low|medium|high|xhigh)$/)?.[1]
        : undefined;
      if (desired) {
        const base = level ? desired.slice(0, -level.length - 1) : desired;
        if (model !== desired) await configure("model", base, true);
        model = desired;
      }
      await configure(
        gemini ? "thought_level" : "reasoning_effort",
        level || "low",
        !!level,
      );
      if (
        gemini &&
        model &&
        !level &&
        controls
          .find((o) => o.id === "thought_level")
          ?.options?.some((o) => o.value === "low")
      )
        model = model.replace(/-(high|medium|xhigh)$/, "-low");
      const turn = (this.current = { id: sessionId, text: "", progress });
      progress?.("正在看图");
      const result = await this.call(
        "session/prompt",
        {
          sessionId,
          prompt: [
            { type: "text", text: prompt },
            {
              type: "image",
              mimeType: "image/jpeg",
              data: image.toString("base64"),
            },
          ],
        },
        120000,
      );
      this.current = undefined;
      if (!turn.text.trim() || result.stopReason !== "end_turn")
        throw Error("图片没有返回完整回复");
      // Close in the background. Prepare a new session lazily on the next request.
      this.ready = this.release(sessionId);
      this.ready.catch(() => this.stop());
      this.recycle();
      return {
        id: "",
        text: turn.text,
        model,
        usage: tokens(result.usage ?? result._meta?.turnUsage),
      };
    } catch (err) {
      this.stop();
      throw err;
    } finally {
      signal.removeEventListener("abort", abort);
      this.busy = false;
    }
  }
  async release(sessionId: string) {
    if (this.canClose) await this.call("session/close", { sessionId }, 5000);
    return {} as Result;
  }
  prepare() {
    if (this.busy || this.closed) return;
    this.ready = this.ready.then((r) => (r.sessionId ? r : this.session()));
    this.ready.catch(() => this.stop());
  }
}
function client(config: Config) {
  let c = pool.get(config.gemini);
  if (!c) {
    c = new PictureClient(config);
    pool.set(config.gemini, c);
  } else c.prepare();
  return c;
}
export function warmImage(config: Config) {
  const c = client(config);
  if (!c.busy) c.recycle();
}
export function readImage(options: Options) {
  options.signal.throwIfAborted();
  return client(options).run(options);
}
export function closeImages() {
  for (const c of pool.values()) c.stop();
}
