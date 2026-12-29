import { spawn } from "node:child_process";
import { resolve, dirname, basename, join } from "node:path";
import { homedir } from "node:os";
import { randomUUID } from "node:crypto";
import {
  chmodSync,
  existsSync,
  realpathSync,
  lstatSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  renameSync,
  unlinkSync,
} from "node:fs";
import { lookup } from "node:dns/promises";
import { get } from "node:https";
import { createInterface } from "node:readline";
import { isIP } from "node:net";

export function check(ok: unknown, message = "参数不符合工具要求"): asserts ok {
  if (!ok) throw Error(message);
}
export function rootPath(value: string) {
  const root = realpathSync(value);
  check(
    root !== homedir() &&
      root.split("/").length >= 4 &&
      lstatSync(root).isDirectory() &&
      !root.split("/").some((x) => x.startsWith(".")),
    "请选一个普通项目子目录",
  );
  return root;
}
const sensitive =
  /(^\.|\.(?:key|pem|p12|jks|pfx|sqlite|db|env)$|credentials|secrets?|id_rsa|id_ed25519|^node_modules$)/i;
function target(root: string, path: string, create = false) {
  check(
    root &&
      typeof path === "string" &&
      path.length > 0 &&
      path.length <= 500 &&
      !/[\p{Cc}\p{Cf}\\]/u.test(path),
    "需要项目相对路径",
  );
  check(realpathSync(root) === root, "项目路径已变化");
  if (path === ".") return root;
  let file = root;
  const parts = path.split("/");
  for (const [i, s] of parts.entries()) {
    check(
      s && s.trim() === s && !sensitive.test(s),
      "拒绝隐藏、敏感或越界路径",
    );
    file = join(file, s);
    if (create && i === parts.length - 1 && !existsSync(file)) {
      try {
        lstatSync(file);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return file;
        throw e;
      }
    }
    const st = lstatSync(file);
    check(
      !st.isSymbolicLink() &&
        realpathSync(file) === file &&
        (st.isDirectory() || (st.isFile() && st.nlink === 1)),
      "拒绝链接和特殊文件",
    );
  }
  return file;
}
export function list(root: string, path: string) {
  return readdirSync(target(root, path), { withFileTypes: true })
    .filter((f) => !sensitive.test(f.name) && (f.isDirectory() || f.isFile()))
    .slice(0, 150)
    .map((f) => f.name + (f.isDirectory() ? "/" : ""))
    .join("\n");
}
export function read(root: string, path: string) {
  const file = target(root, path),
    st = lstatSync(file);
  check(st.isFile() && st.size <= 100000, "仅支持 100 KB 内文本");
  const s = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    readFileSync(file),
  );
  check(!s.includes("\0"), "仅支持文本");
  return s;
}
export function preview(root: string, path: string, old: string, text: string) {
  check(
    typeof text === "string" &&
      typeof old === "string" &&
      text !== old &&
      text.length <= 30000 &&
      !text.includes("\0"),
  );
  const file = target(root, path, true),
    exists = existsSync(file);
  const before = exists ? read(root, path) : "";
  check(
    exists
      ? !!old &&
          before.includes(old) &&
          before.indexOf(old) === before.lastIndexOf(old)
      : old === "",
    "原文必须唯一匹配，新建文件时原文留空",
  );
  const after = exists ? before.replace(old, () => text) : text;
  check(Buffer.byteLength(after) <= 100000);
  return {
    before,
    after,
    commit() {
      check(
        target(root, path, true) === file &&
          exists === existsSync(file) &&
          (!exists || read(root, path) === before),
        "文件内容已变化，取消写入",
      );
      const mode = exists ? lstatSync(file).mode & 0o777 : 0o600;
      const tmp = join(dirname(file), ".pub-" + randomUUID());
      try {
        writeFileSync(tmp, after, { flag: "wx", mode });
        chmodSync(tmp, mode);
        renameSync(tmp, file);
      } finally {
        if (existsSync(tmp)) unlinkSync(tmp);
      }
    },
  };
}
export function publicUrl(value: string) {
  const u = new URL(value);
  check(
    u.protocol === "https:" &&
      !u.port &&
      !u.username &&
      !u.password &&
      /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname) &&
      !/\.(local|localhost|lan|home|internal|arpa|test|invalid|onion|corp|private)$/i.test(
        u.hostname,
      ) &&
      !isIP(u.hostname) &&
      value.length < 1800,
    "只支持公开 HTTPS 网页",
  );
  return u;
}
export async function pageText(
  value: string,
  signal: AbortSignal,
  confirmProxy?: (address: string) => Promise<boolean>,
) {
  const url = publicUrl(value);
  const { address } = await lookup(url.hostname, { family: 4 });
  signal.throwIfAborted();
  check(
    isIP(address) === 4 &&
      !/^(?:0|10|127|169\.254|172\.(?:1[6-9]|2\d|3[01])|192\.(?:168|0|88)|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])|198\.51|203\.0|22[4-9]|2[3-5]\d)\./.test(
        address,
      ),
    "拒绝非公网地址",
  );
  if (/^198\.(18|19)\./.test(address)) {
    check(confirmProxy, "拒绝非公网地址");
    check(await confirmProxy(address), "已拒绝或超时");
    signal.throwIfAborted();
  }
  return new Promise<string>((resolve, reject) => {
    const req = get(
      url,
      {
        family: 4,
        agent: false,
        lookup: (_, __, cb) => cb(null, address, 4),
        signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      },
      (res) => {
        if (
          res.statusCode !== 200 ||
          !/^text\/(html|plain|markdown)\b/i.test(
            res.headers["content-type"] || "",
          )
        ) {
          res.destroy();
          reject(Error("网页未返回正文，不跟随重定向"));
          return;
        }
        let data = "";
        res.setEncoding("utf8").on("data", (chunk) => {
          data += chunk;
          if (data.length > 1000000) res.destroy(Error("网页过大"));
        });
        res.on("error", reject);
        res.on("end", () =>
          resolve(
            data
              .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
              .replace(/<[^>]{0,4000}>/g, " ")
              .replace(/\s+/g, " ")
              .slice(0, 6000),
          ),
        );
      },
    );
    req.on("error", reject);
  });
}
// Arguments are data, never interpolated into a shell or sandbox policy.
export function argv(value: unknown): string[] {
  check(
    Array.isArray(value) &&
      value.length > 0 &&
      value.length <= 40 &&
      value.every((x) => typeof x === "string" && !/[\p{Cc}\p{Cf}]/u.test(x)) &&
      JSON.stringify(value).length <= 3000 &&
      !!value[0],
    "需要命令参数数组",
  );
  return value;
}
const profile = String.raw`(version 1)
(deny default)
(import "dyld-support.sb")
(allow mach-bootstrap syscall* process-exec process-fork sysctl-read file-read-metadata)
(allow file-read* (subpath "/usr/bin") (subpath "/usr/lib") (subpath "/usr/share") (subpath "/System") (subpath "/bin") (subpath "/Library/Apple") (subpath "/opt/homebrew/Cellar") (literal "/dev/null") (literal "/dev/urandom") (literal "/dev/random") (subpath (param "ROOT")) (literal (param "BIN")))
(deny file-read-data (regex #"/\." #"/[Ss]ecret" #"/[Cc]redential" #"\.(pem|key|env|sqlite|p12)$"))
(deny network* file-write*)`;
type MCP = { name: string; args: object };
export function execute(
  root: string,
  command: string[],
  signal: AbortSignal,
  mcp?: MCP,
) {
  signal.throwIfAborted();
  check(process.platform === "darwin" && rootPath(root) === root);
  const [name, ...args] = argv(command);
  const dirs = ["/bin", "/usr/bin", "/opt/homebrew/bin", "/usr/local/bin"];
  const bin =
    name === "node"
      ? process.execPath
      : dirs
          .map((d) => join(d, name))
          .find((f) => basename(f) === name && existsSync(f));
  check(
    bin && /^[a-zA-Z0-9_+.-]+$/.test(name) && name !== "." && name !== "..",
    "请使用已安装的命令名",
  );
  return new Promise<string>((resolve, reject) => {
    const p = spawn(
      "/usr/bin/sandbox-exec",
      [
        "-D",
        "ROOT=" + root,
        "-D",
        "BIN=" + realpathSync(bin),
        "-p",
        profile,
        bin,
        ...args,
      ],
      {
        cwd: root,
        detached: true,
        env: { HOME: "/var/empty", PATH: dirs.join(":"), LANG: "en_US.UTF-8" },
      },
    );
    let done = false,
      out = "",
      size = 0,
      phase = 1;
    const abort = () => finish("已取消");
    const timer = setTimeout(() => finish("超过 20 秒，已停止"), 20000);
    function finish(error?: string, result = "") {
      if (done) return;
      done = true;
      signal.removeEventListener("abort", abort);
      clearTimeout(timer);
      if (p.pid)
        try {
          process.kill(-p.pid, "SIGKILL");
        } catch {}
      p.stdin.destroy();
      p.stdout.destroy();
      p.stderr.destroy();
      if (error) reject(Error(error));
      else resolve(result.slice(0, 6000));
    }
    signal.addEventListener("abort", abort, { once: true });
    p.once("error", () => finish("无法启动沙箱"));
    p.stdin.on("error", () => finish("工具已退出"));
    p.once("close", (code) =>
      finish(mcp ? "MCP 未完成请求" : undefined, "exit " + code + "\n" + out),
    );
    for (const s of [p.stdout, p.stderr])
      s.setEncoding("utf8").on("data", (chunk) => {
        size += chunk.length;
        if (size > 256000) finish("工具输出过大");
        else if (!mcp) out += chunk;
      });
    if (!mcp) {
      p.stdin.end();
      return;
    }
    function send(method: string, params: object, id?: number) {
      p.stdin.write(
        JSON.stringify({ jsonrpc: "2.0", method, params, id }) + "\n",
      );
    }
    createInterface({ input: p.stdout }).on("line", (line) => {
      if (done) return;
      try {
        const msg = JSON.parse(line);
        if (msg.method || msg.id !== phase) return;
        if (msg.error || !msg.result || msg.result.isError)
          return finish("MCP 返回错误");
        if (phase === 1) {
          check(
            ["2025-06-18", "2025-03-26", "2024-11-05"].includes(
              msg.result.protocolVersion,
            ),
          );
          send("notifications/initialized", {});
          if (mcp.name === "list") send("tools/list", {}, ++phase);
          else
            send(
              "tools/call",
              { name: mcp.name, arguments: mcp.args },
              ++phase,
            );
        } else finish(undefined, JSON.stringify(msg.result));
      } catch {
        finish("MCP 响应无效");
      }
    });
    send(
      "initialize",
      {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "agent-pub", version: "1.7.0" },
      },
      1,
    );
  });
}
