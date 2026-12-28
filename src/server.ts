import { specialties, type Channel } from "./research.ts";
import { search } from "./search.ts";
import {
  Workshop,
  createBlind,
  createWork,
  saveHandoff,
  selectVersion,
} from "./work.ts";
import { deepSearch, Providers, parseProvider, type Provider } from "./api.ts";
import { apiProfiles, builtin, defaults } from "./profiles.ts";
import { agents, validateProfiles, presets, type Agent } from "./profiles.ts";
import { Limits } from "./limits.ts";
import { mobileGateway } from "./mobile.ts";
import {
  createServer,
  type RequestListener,
  type ServerResponse,
} from "node:http";
import { DatabaseSync } from "node:sqlite";
import {
  existsSync,
  readFileSync,
  mkdirSync,
  realpathSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { run, version } from "./cli.ts";
import { spawnSync } from "node:child_process";
import { createRoom, Table, type Room } from "./room.ts";

const port = Number(process.env.PORT || 3210),
  host = "127.0.0.1:" + port;
const dir = process.env.AGENT_PUB_HOME || join(homedir(), ".agent-pub");
process.umask(0o077);
if (!isAbsolute(dir)) throw Error("AGENT_PUB_HOME 请使用项目外的绝对路径");
mkdirSync(dir, { recursive: true });
const root = realpathSync(fileURLToPath(new URL("../", import.meta.url)));
const home = realpathSync(dir);
if (home === root || home.startsWith(root + sep))
  throw Error("请把 AGENT_PUB_HOME 设在源码目录之外，避免提交本地数据");
if (process.platform !== "win32" && statSync(home).mode & 0o077)
  throw Error("请为 AGENT_PUB_HOME 选择仅当前用户可访问的专用目录（0700）");
const db = new DatabaseSync(join(dir, "rooms.sqlite"));
db.exec(
  "PRAGMA locking_mode=EXCLUSIVE; CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY,data TEXT); BEGIN EXCLUSIVE; COMMIT",
);
const put = db.prepare("INSERT OR REPLACE INTO rooms VALUES(?,?)");
const rooms = new Map<string, Table>();
const clients = new Map<ServerResponse, boolean>();
const jobs = new Map<string, Workshop>();
const versions: Record<string, string | null> = {
  Codex: version("Codex"),
  Grok: version("Grok"),
  Gemini: version("Gemini"),
};
const desktop = process.env.AGENT_PUB_DESKTOP;
// Finder does not load shell profiles. Only import this single opt-in value.
if (desktop === "zsh" && !process.env.DEEPSEEK_API_KEY) {
  const result = spawnSync(
    "/bin/zsh",
    ["-lic", 'print -rn -- "$DEEPSEEK_API_KEY" >&3'],
    {
      cwd: homedir(),
      timeout: 5000,
      killSignal: "SIGKILL",
      stdio: ["ignore", "ignore", "ignore", "pipe"],
      maxBuffer: 8192,
    },
  );
  const key = result.output?.[3]?.toString().trim();
  if (result.status === 0 && key && /^[!-~]{1,4096}$/.test(key))
    process.env.DEEPSEEK_API_KEY = key;
}
const providers = new Providers(dir, db);
function register(p: Provider) {
  const alias = p.name === "DeepSeek" ? "大肥鱼" : p.name;
  agents.push(p.name);
  apiProfiles.set(p.name, { alias, role: p.role, style: "", limit: 0 });
  versions[p.name] = "API · " + p.model;
}
for (const p of providers.items.values()) register(p);
const available = agents.filter((a) => versions[a]);
const channel = (a: string): Channel | undefined =>
  builtin.find((b) => b === a) ??
  (deepSearch(providers.items.get(a)) ? "DeepSeek" : undefined);
const limits = new Limits();
const limited = limits.wrap((a, ...args) =>
  builtin.some((b) => b === a) ? run(a, ...args) : providers.run(a, ...args),
);
const portraits = existsSync(join(dir, "portraits.png"));
db.exec(
  "CREATE TABLE IF NOT EXISTS preferences(id INTEGER PRIMARY KEY,data TEXT)",
);
const fresh = () => {
  const room = createRoom(
    "新话题",
    available.filter((a) => !providers.items.has(a) || a === providers.envName),
  );
  room.free = true;
  const saved = db.prepare("SELECT data FROM preferences WHERE id=1").get();
  if (saved) room.profiles = restoreProfiles(JSON.parse(String(saved.data)));
  return room;
};

function restoreProfiles(saved: Room["profiles"]) {
  const profiles = defaults();
  for (const a of agents) if (saved[a]) profiles[a] = saved[a];
  return profiles;
}
function snapshot(remote = false) {
  return (
    "data: " +
    JSON.stringify({
      research: remote
        ? {}
        : Object.fromEntries(
            available.flatMap((a) => {
              const c = channel(a);
              return c ? [[a, specialties[c]]] : [];
            }),
          ),
      canSearch: !remote && !!process.env.AGENT_PUB_SEARCH_URL,
      versions: remote
        ? Object.fromEntries(
            Object.entries(versions).map(([a, v]) => [a, v ? "已检测" : null]),
          )
        : versions,
      api: remote
        ? Object.fromEntries([...providers.items.keys()].map((a) => [a, {}]))
        : providers.publicInfo(),
      presets,
      portraits,
      rooms: Array.from(rooms.values())
        .filter((t) => !remote || !t.r.work)
        .map(({ r }) => ({
          ...r,
          sessions: undefined,
          work: r.work ? { ...r.work, pending: undefined } : undefined,
        }))
        .sort((a, b) => b.updated - a.updated),
    }) +
    "\n\n"
  );
}
function broadcast() {
  const data = snapshot();
  let mobileData;
  for (const [client, remote] of clients)
    client.write(remote ? (mobileData ??= snapshot(true)) : data);
}
function add(r: Room, launch = false) {
  const save = () => {
    r.updated = Math.max(r.updated + 1, Date.now());
    put.run(r.id, JSON.stringify(r));
    broadcast();
  };
  r.profiles = restoreProfiles(r.profiles);
  r.members = r.members.filter((a) => agents.includes(a));
  if (!r.members.includes(r.next)) r.next = r.members[0] || "Codex";
  if (r.work && ["running", "paused"].includes(r.work.status) && !launch) {
    r.work.status = "paused";
    r.phase = "paused";
    r.note = "服务重启，任务已暂停";
    r.active = [];
    r.until = 0;
  }
  const t = new Table(r, limited, save);
  t.channel = channel;
  t.context = (a) => providers.items.get(a)?.context || 18000;
  rooms.set(r.id, t);
  if (r.work) {
    const job = new Workshop(t, limits);
    jobs.set(r.id, job);
    if (launch) void job.start();
  }
  if (!r.posts.length) save();
  return r.id;
}
for (const row of db.prepare("SELECT data FROM rooms").all())
  add({ ...createRoom("新话题"), ...JSON.parse(String(row.data)) });
if (![...rooms.values()].some((t) => !t.r.work)) add(fresh());
const heartbeat = setInterval(() => {
  for (const client of clients.keys()) client.write(": keep-alive\n\n");
}, 25000);
heartbeat.unref();
const files = new Map([
  ["/", "text/html"],
  ["/review.js", "text/javascript"],
  ["/app.js", "text/javascript"],
  ["/style.css", "text/css"],
]);
async function manage(
  req: import("node:http").IncomingMessage,
  res: ServerResponse,
) {
  res.setHeader("Cache-Control", "no-store");
  if (
    req.method !== "POST" ||
    req.headers.origin !== "http://" + host ||
    req.headers["content-type"] !== "application/json"
  )
    return res.writeHead(403).end();
  try {
    let raw = "";
    req.setEncoding("utf8");
    for await (const c of req) {
      raw += c;
      if (raw.length > 12000) throw Error();
    }
    const data = JSON.parse(raw);
    if (data.action === "remove") {
      const name = data.name;
      if (!providers.items.has(name) || name === providers.envName)
        throw Error();
      if (
        [...rooms.values()].some(
          (t) =>
            t.r.members.includes(name) &&
            (t.r.left ||
              ["paused", "running"].includes(t.r.work?.status ?? "")),
        )
      )
        return res.writeHead(409).end("请先结束相关话题的接力");
      const prev = providers.items.get(name)!;
      providers.items.delete(name);
      try {
        providers.save();
      } catch {
        providers.items.set(name, prev);
        throw Error();
      }
      agents.splice(agents.indexOf(name), 1);
      available.splice(available.indexOf(name), 1);
      apiProfiles.delete(name);
      delete versions[name];
      for (const t of rooms.values()) {
        const r = t.r;
        delete r.profiles[name];
        delete r.sessions[name];
        if (r.members.includes(name)) {
          r.members = r.members.filter((a) => a !== name);
          if (r.next === name) r.next = r.members[0] || "Codex";
          t.save();
        }
      }
      const saved = db.prepare("SELECT data FROM preferences WHERE id=1").get();
      if (saved)
        db.prepare("UPDATE preferences SET data=? WHERE id=1").run(
          JSON.stringify(restoreProfiles(JSON.parse(String(saved.data)))),
        );
    } else if (data.action === "add") {
      const p = parseProvider(data);
      const aliases = [
        p.name,
        ...(p.name === "DeepSeek" ? ["大肥鱼"] : []),
      ].map((s) => s.toLowerCase());
      if (
        agents.length >= 10 ||
        agents.some((a) => aliases.includes(a.toLowerCase())) ||
        [...rooms.values()].some((t) =>
          Object.values(t.r.profiles).some((x) =>
            aliases.includes(x.alias.toLowerCase()),
          ),
        )
      )
        return res.writeHead(400).end("成员名称已占用或已达 10 人上限");
      providers.items.set(p.name, p);
      try {
        providers.save();
      } catch {
        providers.items.delete(p.name);
        throw Error();
      }
      register(p);
      available.push(p.name);
      for (const t of rooms.values())
        t.r.profiles[p.name] = { ...apiProfiles.get(p.name)! };
    } else throw Error();
    broadcast();
    res.end("{}");
  } catch {
    res.writeHead(400).end("无法保存，请检查地址、名称、模型和用量设置");
  }
}
const handle: RequestListener = async (req, res) => {
  const remote = "encrypted" in req.socket;
  const path = req.url || "";
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  );
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  if (
    path === "/search" &&
    !remote &&
    req.method === "POST" &&
    req.headers.origin === "http://" + host &&
    req.headers["content-type"] === "application/json" &&
    process.env.AGENT_PUB_SEARCH_URL
  ) {
    try {
      let raw = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 1500) throw Error();
      }
      const hits = await search(
        process.env.AGENT_PUB_SEARCH_URL,
        JSON.parse(raw).q,
      );
      return res
        .writeHead(200, { "Content-Type": "application/json" })
        .end(JSON.stringify({ hits }));
    } catch {
      return res
        .writeHead(400)
        .end("搜索失败，请检查关键词及搜索服务的 JSON 设置");
    }
  }
  if (
    path === "/portraits.png" &&
    portraits &&
    req.method === "GET" &&
    existsSync(join(dir, "portraits.png"))
  )
    return res
      .writeHead(200, { "Content-Type": "image/png" })
      .end(readFileSync(join(dir, "portraits.png")));
  if (
    path === "/mobile" &&
    req.method === "POST" &&
    req.headers["content-type"] === "application/json"
  ) {
    const result = mobile?.command(
      req.headers["x-mode"] === "revoke" ? "revoke" : "pair",
    ) || {
      message:
        "远程访问未开启。请参照 README 配置私网 HTTPS，或在手机上用 SSH 本地转发到 127.0.0.1:" +
        port +
        "。",
    };
    return res.end(JSON.stringify(result));
  }
  if (req.method === "GET" && files.has(path)) {
    res.writeHead(200, { "Content-Type": files.get(path) + "; charset=utf-8" });
    return res.end(
      readFileSync(
        new URL(
          "../web" + (path === "/" ? "/index.html" : path),
          import.meta.url,
        ),
      ),
    );
  }
  if (req.method === "GET" && path === "/events") {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    clients.set(res, remote);
    res.write(snapshot(remote));
    res.on("close", () => clients.delete(res));
    return;
  }
  if (
    req.method !== "POST" ||
    path !== "/action" ||
    req.headers["content-type"] !== "application/json"
  )
    return res.writeHead(404).end();
  try {
    let data = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      data += chunk;
      if (data.length > 180000) throw Error();
    }
    const {
      id,
      action,
      text,
      budget,
      web,
      quote,
      guest,
      profiles,
      memory,
      members,
      index,
      asDefault,
      observed,
      work,
      judge,
      n,
      keep,
    } = JSON.parse(data);
    const table = rooms.get(id);
    let active = id;
    const job = jobs.get(id);
    const working =
      job && ["running", "paused"].includes(job.table.r.work!.status);
    if (
      remote &&
      (job ||
        ["work", "revision", "blind", "finalize", "handoff"].includes(action))
    )
      return res.writeHead(403).end();

    if (action === "new") active = add(fresh());
    else if (!table) throw Error();
    else if (
      observed !== undefined &&
      observed !== table.r.updated &&
      [
        "work",
        "revision",
        "finalize",
        "handoff",
        "blind",
        "configure",
        "send",
        "forget",
        "delete",
        "pin",
        "skip",
        "continue",
      ].includes(action)
    )
      return res.writeHead(409).end("群聊刚刚更新，请确认最新内容后重试");
    else if (action === "work" || action === "blind") {
      const spec =
        action === "blind"
          ? createBlind(table.r, n, judge)
          : createWork(table.r, work);
      const team = spec.seats.map((s) => s.who);
      if (!team.every((a) => available.includes(a)))
        throw Error("请先检查工作成员");
      const r = createRoom(
        (spec.blind
          ? "终审 · "
          : spec.solutions
            ? "方案 · "
            : spec.mode === "round"
              ? "圆桌 · "
              : "改稿 · ") + spec.title.slice(0, 38),
        team,
      );
      r.work = spec;
      r.profiles = structuredClone(table.r.profiles);
      r.posts.push({ who: "你", text: spec.goal, time: Date.now() });
      active = add(r, true);
    } else if ((action === "revision" || action === "finalize") && job)
      selectVersion(table, n, keep, action === "finalize");
    else if (action === "handoff" && job) saveHandoff(table, text);
    else if (working && action !== "delete") {
      if (action === "stop") job.stop();
      else if (action === "pause") job.pause();
      else if (action === "continue" && table.r.phase === "paused")
        void job.start();
      else if (action === "send") job.instruct(text);
      else if (action !== "freeze") throw Error("工作区 · 请先结束当前任务");
    } else if (action === "send" && typeof text === "string")
      table.send(text, budget, quote, guest, !remote && web === true);
    else if (action === "configure") {
      if (
        !Array.isArray(members) ||
        !members.length ||
        new Set(members).size !== members.length ||
        !members.every((a: Agent) => available.includes(a)) ||
        typeof memory !== "string" ||
        memory.length > 1600
      )
        throw Error();
      const checked = validateProfiles(profiles);
      if (asDefault === true)
        db.prepare("INSERT OR REPLACE INTO preferences VALUES (1,?)").run(
          JSON.stringify(checked),
        );
      table.configure(members, checked, memory);
    } else if (action === "forget")
      table.configure(table.r.members, table.r.profiles, "", true);
    else if (
      action === "pin" &&
      Number.isInteger(index) &&
      table.r.posts[index]
    ) {
      const r = table.r,
        p = r.posts[index];
      const note = [r.memory, (p.name || p.who) + "：" + p.text.slice(0, 360)]
        .filter(Boolean)
        .join("\n");
      if (note.length > 1600)
        return res.writeHead(400).end("群记忆已满，请先整理");
      table.configure(r.members, r.profiles, note);
    } else if (action === "skip" && table.r.left) table.skip();
    else if (action === "stop") table.end("已结束讨论");
    else if (action === "rename" && typeof text === "string" && text.trim()) {
      table.r.title = text.trim().slice(0, 54);
      table.save();
    } else if (action === "pause" && ["busy", "wait"].includes(table.r.phase))
      table.pause();
    else if (
      action === "freeze" &&
      (table.r.phase === "wait" || (table.r.free && table.r.phase === "busy"))
    )
      table.pause("正在输入，已暂停");
    else if (
      action === "continue" &&
      ["paused", "wait"].includes(table.r.phase)
    )
      void table.start();
    else if (action === "delete") {
      if (working) job!.stop();
      jobs.delete(id);
      table.cancel();
      db.prepare("DELETE FROM rooms WHERE id=?").run(id);
      rooms.delete(id);
      if (![...rooms.values()].some((t) => !t.r.work)) add(fresh());
      active =
        [...rooms.values()]
          .filter((t) => !remote || !t.r.work)
          .sort((a, b) => b.r.updated - a.r.updated)[0]?.r.id || add(fresh());
      broadcast();
    } else if (action !== "freeze") throw Error();
    res.end(JSON.stringify({ id: active }));
  } catch (err) {
    res
      .writeHead(400)
      .end(
        err instanceof Error && /^(工作区|请先|昵称|无效消息)/.test(err.message)
          ? err.message
          : "操作失败，请检查成员、消息或刷新页面",
      );
  }
};
const mobile = mobileGateway(handle);
const server = createServer((req, res) => {
  if (
    req.headers.host !== host ||
    ((req.method === "POST" || req.headers.origin !== undefined) &&
      req.headers.origin !== "http://" + host) ||
    (req.url === "/events" &&
      req.headers["sec-fetch-site"] &&
      req.headers["sec-fetch-site"] !== "same-origin")
  )
    return res.writeHead(403).end();
  if (req.url === "/providers") return void manage(req, res);
  handle(req, res);
});
server.listen(port, "127.0.0.1", () => {
  console.log("Agent Pub → http://" + host);
  if (desktop) {
    process.stdin.once("end", shutdown);
    process.stdin.resume();
  }
});
let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  if (desktop) process.stdin.destroy();
  for (const t of rooms.values())
    if (t.r.work?.status === "running") jobs.get(t.r.id)!.pause();
    else if (["busy", "wait"].includes(t.r.phase)) t.pause("服务停止，已暂停");
  for (const c of clients.keys()) c.end();
  mobile?.close();
  server.close();
  // An EventSource reconnect can arrive as the last stream is ending.
  setTimeout(() => server.closeAllConnections(), 1000).unref();
  db.close();
}
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, shutdown);
