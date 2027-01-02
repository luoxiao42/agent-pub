import { edit as editLedger } from "./ledger.ts";
import { canPrepare } from "./keepalive.ts";
import { Study } from "./study.ts";
import { canContinue, closeProcesses } from "./chat-process.ts";
import { closeChat } from "./gemini-stream.ts";
import { apartment, resolveApartment } from "./apartment.ts";
import { Toolbox } from "./tools.ts";
import { randomUUID } from "node:crypto";
import { closeImages } from "./acp.ts";
import { Photos, canOCR, recognize, decodePhoto } from "./photos.ts";
import { Usage } from "./usage.ts";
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
import {
  agents,
  validateProfiles,
  presets,
  voices,
  type Agent,
} from "./profiles.ts";
import { Limits } from "./limits.ts";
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
import {
  chatModel,
  taskModel,
  run,
  version,
  warmText,
  warmPicture,
} from "./cli.ts";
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
const study = new Study(db);
const photos = new Photos(db);
const put = db.prepare("INSERT OR REPLACE INTO rooms VALUES(?,?)");
const rooms = new Map<string, Table>();
const hasApartment = !!resolveApartment(home);
const desktopKey = process.env.AGENT_PUB_WINDOW_KEY;
delete process.env.AGENT_PUB_WINDOW_KEY;
const local = !!(desktopKey && process.send && process.platform === "darwin");
const boxes = new Map<string, Toolbox>();
let picker: { key: string; finish: (path: string) => void } | undefined;
process.on("message", (m: { key: string; path: string }) => {
  if (picker && m?.key === picker.key) picker.finish(m.path);
});
function pick() {
  if (!local || picker) throw Error("请先关闭其他选择窗口");
  const key = randomUUID();
  return new Promise<string>((resolve) => {
    const timer = setTimeout(() => finish(""), 120000);
    function finish(path: string) {
      clearTimeout(timer);
      picker = undefined;
      resolve(path);
    }
    picker = { key, finish };
    process.send!({ kind: "choose", key });
  });
}
const clients = new Set<ServerResponse>();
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
const vision = () =>
  available.filter(
    (a) =>
      builtin.some((b) => b === a) || providers.items.get(a)?.vision === true,
  );
const limits = new Limits();
const usage = new Usage(db);
const limited = limits.wrap((a, ...args) =>
  builtin.some((b) => b === a) ? run(a, ...args) : providers.run(a, ...args),
);
const portraits = existsSync(join(dir, "portraits.png"));
db.exec(
  "CREATE TABLE IF NOT EXISTS preferences(id INTEGER PRIMARY KEY,data TEXT)",
);
const modelDefaults = {
  chat: chatModel,
  photo: chatModel,
  edit: taskModel,
  round: taskModel,
  solutions: taskModel,
  blind: taskModel,
  tools: taskModel,
};
const modelOptions = ["gemini-helium", "gemini-4-neon"].flatMap((base) =>
  ["low", "medium", "high", "xhigh"].map((level) => base + "-" + level),
);
if (!modelOptions.includes(chatModel)) modelOptions.push(chatModel);
const modelRow = db.prepare("SELECT data FROM preferences WHERE id=3").get();
let geminiModels: typeof modelDefaults = {
  ...modelDefaults,
  ...(modelRow ? JSON.parse(String(modelRow.data)) : {}),
};
type Memo = { key: string; text: string };
const memoRow = db.prepare("SELECT data FROM preferences WHERE id=2").get();
let notebook: { revision: number; notes: Memo[] } = memoRow
  ? JSON.parse(String(memoRow.data))
  : { revision: 0, notes: [] };
const fresh = (source?: Room) => {
  // A workshop can have a reduced roster. Keep the built-in DeepSeek
  // connection in new topics, without inviting unrelated saved providers.
  const members =
    source && !source.direct
      ? source.members.filter((a) => available.includes(a))
      : available.filter((a) => !providers.items.has(a));
  const fish = providers.envName;
  if (fish && !members.includes(fish)) members.push(fish);
  const room = createRoom("新话题", members);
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
function snapshot() {
  return (
    "data: " +
    JSON.stringify({
      local,
      research: Object.fromEntries(
        available.flatMap((a) => {
          const c = channel(a);
          return c ? [[a, specialties[c]]] : [];
        }),
      ),
      hasApartment,
      geminiModels,
      modelOptions,
      notebook,
      canSearch: !!process.env.AGENT_PUB_SEARCH_URL,
      versions,
      api: providers.publicInfo(),
      presets,
      voices,
      portraits,
      vision: vision(),
      canOCR,
      rooms: Array.from(rooms.values())

        .map((table) => {
          const r = table.r;
          return {
            ...r,
            sourceTitle: table.sourceGroup()?.title,
            permissions: boxes.get(r.id)?.view(),
            stages: table.status(),
            sessions: undefined,
            work: r.work
              ? {
                  ...r.work,
                  pending: undefined,
                  submitted:
                    r.work.mode === "edit"
                      ? r.work.pending.map(({ who, elapsedMs }) => ({
                          who,
                          elapsedMs,
                        }))
                      : undefined,
                }
              : undefined,
          };
        })
        .sort(
          (a, b) =>
            Number(a.archived) - Number(b.archived) ||
            Number(b.pinned) - Number(a.pinned) ||
            b.updated - a.updated,
        ),
    }) +
    "\n\n"
  );
}
function publish(data: string) {
  for (const client of clients) {
    if (client.destroyed || client.writableEnded) {
      clients.delete(client);
      continue;
    }
    try {
      client.write(data);
    } catch {
      clients.delete(client);
      client.destroy();
    }
  }
}
function broadcast() {
  if (clients.size) publish(snapshot());
}
usage.onUpdate = () => publish("event: usage\ndata: {}\n\n");
function changeHistory(
  ids: Set<string>,
  operation: "deleteMany" | "archive" | "restore" = "deleteMany",
) {
  const changes = new Map<string, Room>();
  if (operation !== "deleteMany")
    for (const key of ids) {
      const r = rooms.get(key)!.r;
      changes.set(key, {
        ...r,
        archived: operation === "archive",
        updated: Math.max(Date.now(), r.updated + 1),
      });
    }
  const replacement = [...rooms.values()].some(
    ({ r }) =>
      !r.direct &&
      !r.work &&
      (ids.has(r.id) ? operation === "restore" : !r.archived),
  )
    ? undefined
    : fresh();
  const remove = db.prepare("DELETE FROM rooms WHERE id=?");
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const key of ids) {
      const change = changes.get(key);
      if (change) {
        put.run(key, JSON.stringify(change));
        continue;
      }
      remove.run(key);
      db.prepare("DELETE FROM book_links WHERE room=?").run(key);
      usage.remove(key);
      photos.remove(key);
    }
    if (replacement) put.run(replacement.id, JSON.stringify(replacement));
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  for (const key of ids) {
    const change = changes.get(key);
    if (change) {
      if (operation === "archive") boxes.get(key)?.revoke();
      Object.assign(rooms.get(key)!.r, change);
      continue;
    }
    rooms.get(key)?.cancel();
    jobs.delete(key);
    boxes.delete(key);
    rooms.delete(key);
  }
  if (replacement) add(replacement, false, true);
  broadcast();
  return [...rooms.values()].sort((a, b) => b.r.updated - a.r.updated)[0].r.id;
}
function add(r: Room, launch = false, persisted = false) {
  let savedCount = r.posts.length;
  const save = () => {
    r.updated = Math.max(r.updated + 1, Date.now());
    put.run(r.id, JSON.stringify(r));
    if (desktop && r.posts.length > savedCount && r.posts.at(-1)?.who !== "你")
      console.log("reply");
    savedCount = r.posts.length;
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
  const runner = usage.track(r.id, limited);
  const box =
    r.direct && local && r.members.includes(r.direct)
      ? new Toolbox()
      : undefined;
  if (box) {
    boxes.set(r.id, box);
    box.notify = () => {
      if (db.isOpen && rooms.has(r.id)) save();
    };
  }
  const t = new Table(r, box ? box.wrap(r, runner) : runner, save);
  t.notify = () =>
    publish(
      "event: stages\ndata: " +
        JSON.stringify({ id: r.id, stages: t.status() }) +
        "\n\n",
    );
  t.sourceGroup = () => {
    if (!r.direct || !r.sourceGroup || !r.members.includes(r.direct)) return;
    const source = rooms.get(r.sourceGroup)?.r;
    if (
      source &&
      !source.work &&
      !source.direct &&
      source.members.includes(r.direct)
    )
      return source;
  };
  t.selectGemini = (kind) =>
    geminiModels[kind === "chat" && box?.enabled ? "tools" : kind];
  t.channel = channel;
  t.toolsEnabled = () => !!box?.enabled;
  t.photoData = (key) => photos.get(key);
  t.context = (a) => providers.items.get(a)?.context || 18000;
  rooms.set(r.id, t);
  if (r.work) {
    const job = new Workshop(t);
    jobs.set(r.id, job);
    if (launch) void job.start();
  }
  if (!persisted && !r.posts.length) save();
  return r.id;
}
for (const row of db.prepare("SELECT data FROM rooms").all())
  add({ ...createRoom("新话题"), ...JSON.parse(String(row.data)) });
for (const { r } of rooms.values()) {
  if (r.manuscript?.text && !r.direct)
    study.importDraft(
      r.id,
      r.manuscript.text,
      r.manuscript.revision,
      r.updated,
    );
}
if (![...rooms.values()].some((t) => !t.r.direct && !t.r.work && !t.r.archived))
  add(fresh());
const heartbeat = setInterval(() => {
  publish(": keep-alive\n\n");
}, 25000);
heartbeat.unref();
const files = new Map([
  ["/", "text/html"],
  ["/private-panel", "text/html"],
  ["/brand.png", "image/png"],
  ["/fish.jpg", "image/jpeg"],
  ["/review.js", "text/javascript"],
  ["/rich.js", "text/javascript"],
  ["/study.js", "text/javascript"],
  ["/writing.js", "text/javascript"],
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
    if (data.action === "geminiModels") {
      const next = { ...geminiModels };
      for (const key of Object.keys(
        modelDefaults,
      ) as (keyof typeof modelDefaults)[]) {
        const value = data.models?.[key];
        if (!modelOptions.includes(value)) throw Error();
        next[key] = value;
      }
      db.prepare("INSERT OR REPLACE INTO preferences VALUES(3,?)").run(
        JSON.stringify(next),
      );
      geminiModels = next;
    } else if (data.action === "limit")
      providers.setDaily(data.name, data.daily);
    else if (data.action === "remove") {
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
        if (r.direct === name) {
          boxes.get(r.id)?.revoke();
          boxes.delete(r.id);
        }
        if (r.members.includes(name)) {
          for (const e of r.ledger ?? [])
            if (e.state === "on") e.state = "sleep";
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
  const path = req.url || "";
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; " +
      (path === "/private-panel"
        ? "frame-ancestors 'self'; frame-src 'none'"
        : "frame-ancestors 'none'"),
  );
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  if (path === "/study" || path.startsWith("/book-image/"))
    return study.handle(
      req,
      res,
      usage.track("study", limited),
      available,
      vision(),
      geminiModels.edit,
      !!(desktopKey && process.send),
    );
  if (req.method === "GET" && /^\/photos\/[a-f0-9-]{36}$/.test(path)) {
    const bytes = photos.get(path.slice(8));
    if (!bytes) return res.writeHead(404).end();
    return res.writeHead(200, { "Content-Type": "image/jpeg" }).end(bytes);
  }
  if (
    req.method === "POST" &&
    path === "/ocr" &&
    canOCR &&
    req.headers["content-type"] === "image/jpeg"
  ) {
    try {
      let raw = "";
      req.setEncoding("ascii");
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 3300000) throw Error();
      }
      return res
        .writeHead(200, { "Content-Type": "text/plain;charset=utf-8" })
        .end(await recognize(decodePhoto(raw)));
    } catch {
      return res.writeHead(400).end();
    }
  }
  if (req.method === "GET" && path.startsWith("/usage?")) {
    const room = new URLSearchParams(path.slice(7)).get("room");
    if (!room || !rooms.has(room)) return res.writeHead(404).end();
    return res
      .writeHead(200, { "Content-Type": "application/json" })
      .end(JSON.stringify(usage.summary(room)));
  }
  if (
    path === "/search" &&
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
  if (req.method === "GET" && path === "/apartment") {
    await apartment(home, res);
    return;
  }
  if (req.method === "GET" && files.has(path)) {
    res.writeHead(200, { "Content-Type": files.get(path) + "; charset=utf-8" });
    return res.end(
      readFileSync(
        new URL(
          "../web" +
            (path === "/" || path === "/private-panel" ? "/index.html" : path),
          import.meta.url,
        ),
      ),
    );
  }
  if (req.method === "GET" && path === "/events") {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.on("error", () => clients.delete(res));
    clients.add(res);
    res.write(snapshot());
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
      if (data.length > 3500000) throw Error();
    }
    const {
      id,
      action,
      revision,
      notes,
      article,
      studyTurn,
      reader,
      text,
      budget,
      opening,
      web,
      quote,
      guest,
      profiles,
      memory,
      members,
      index,
      linkGroup,
      asDefault,
      items,
      observed,
      ledgerEdit,
      photo,
      work,
      judge,
      n,
      keep,
      rules,
      mcp,
      choose,
      key,
      yes,
    } = JSON.parse(data);
    const table = rooms.get(id);
    let active = id;
    const job = jobs.get(id);
    const working =
      job && ["running", "paused"].includes(job.table.r.work!.status);
    if (photo && (action !== "send" || guest || table?.r.work))
      throw Error("请先切换到普通聊天发送图片");
    const box = boxes.get(id);
    if (box && table && action === "permissions") {
      if (table.r.phase !== "idle") throw Error("请先结束本轮再更改权限");
      const root = choose
        ? await pick()
        : Object.keys(rules).some((x) => x !== "page")
          ? box.root
          : "";
      if (choose && !root) throw Error("请先选择一个项目目录");
      if (
        rooms.get(id) !== table ||
        boxes.get(id) !== box ||
        table.r.phase !== "idle" ||
        table.r.updated !== observed
      )
        throw Error("请先重新打开权限设置");
      box.configure(root, rules, mcp);
      table.r.sessions = {};
      table.save();
    } else if (box && table && action === "approve") {
      if (table.r.phase !== "busy") throw Error("请先确认本轮仍在进行");
      box.decide(key, yes);
    } else if (action === "prepareText" && table) {
      const r = table.r;
      const valid = () =>
        !closing &&
        rooms.get(id) === table &&
        r.updated === observed &&
        !r.work &&
        !r.archived &&
        !r.sourceGroup &&
        !box?.enabled &&
        r.phase === "idle";
      if (valid() && Array.isArray(members)) {
        for (const who of r.members) {
          const old = r.sessions[who];
          const eligible = () =>
            valid() &&
            available.includes(who) &&
            !limits.active.has(who) &&
            (limits.blocked.get(who) || 0) <= Date.now();
          if (
            members.includes(who) &&
            eligible() &&
            (!old || !canContinue(who, old.id, id))
          )
            void warmText(who, id, table.geminiModel(), eligible).catch(() => {
              /* Optional. Sending still works cold. */
            });
        }
      }
    } else if (action === "warm" && table && !table.r.work) {
      if ((await canPrepare("image")) && !closing && rooms.get(id) === table)
        for (const who of table.r.members)
          if (
            available.includes(who) &&
            !limits.active.has(who) &&
            (limits.blocked.get(who) || 0) <= Date.now()
          )
            warmPicture(who);
    } else if (action === "direct") {
      if (!available.includes(text)) throw Error("请先连接这位成员");
      const r = fresh();
      if (linkGroup === true) {
        if (
          !table ||
          table.r.direct ||
          table.r.work ||
          !table.r.members.includes(text)
        )
          throw Error("该成员不在当前群聊中");
        r.sourceGroup = table.r.id;
      }
      r.direct = text;
      r.members = [text];
      r.next = text;
      r.free = false;
      r.title = "新私聊";
      active = add(r);
    } else if (action === "new") active = add(fresh(table?.r));
    else if (
      action === "deleteMany" ||
      action === "archive" ||
      action === "restore"
    ) {
      if (!Array.isArray(items) || !items.length) throw Error();
      const keys = new Set<string>();
      for (const item of items) {
        if (typeof item?.id !== "string" || keys.has(item.id)) throw Error();
        const r = rooms.get(item.id)?.r;
        if (
          !r ||
          item.updated !== r.updated ||
          (action === "archive" && r.archived) ||
          (action === "restore" && !r.archived) ||
          r.phase !== "idle" ||
          (r.work && ["running", "paused"].includes(r.work.status))
        ) {
          res
            .writeHead(409)
            .end("有话题已变化或尚未结束，本次没有修改任何记录。请重新选择。");
          return;
        }
        keys.add(item.id);
      }
      const fallback = changeHistory(keys, action);
      active = rooms.has(id) ? id : fallback;
    } else if (!table) throw Error();
    else if (action === "ledger") {
      if (observed !== table.r.updated || box?.pending)
        throw Error("请先刷新并确认对话");
      editLedger(table.r, ledgerEdit);
      table.save();
    } else if (action === "manuscript") {
      const r = table.r;
      if (
        r.direct ||
        r.archived ||
        typeof text !== "string" ||
        text.length > 40000
      )
        throw Error("工作区 · 请检查文稿，最多 40,000 字符");
      if (revision !== (r.manuscript?.revision ?? 0))
        return res.writeHead(409).end("另一窗口已改稿，请先下载这份草稿再刷新");
      study.importDraft(r.id, text, revision + 1, Date.now());
      r.manuscript = { text, revision: revision + 1 };
      if (!r.posts.length && r.title === "新话题" && text.trim())
        r.title =
          "文稿 · " +
          Array.from(text.trim().split("\n")[0]).slice(0, 24).join("");
      table.save();
    } else if (action === "notebook") {
      if (revision !== notebook.revision)
        return res.writeHead(409).end("备忘有更新，请重新打开");
      if (!Array.isArray(notes) || notes.length > 40)
        throw Error("请先整理备忘，最多 40 条");
      const clean = notes.map((n) => {
        if (
          typeof n?.text !== "string" ||
          !n.text.trim() ||
          n.text.length > 240 ||
          typeof n.key !== "string" ||
          n.key.trim().length < 2 ||
          n.key.length > 32
        )
          throw Error("请先填写关键词和备忘内容");
        return { key: n.key.trim(), text: n.text.trim() };
      });
      const next = { revision: revision + 1, notes: clean };
      db.prepare("INSERT OR REPLACE INTO preferences VALUES(2,?)").run(
        JSON.stringify(next),
      );
      notebook = next;
      broadcast();
    } else if (action === "studyChat") {
      if (
        observed !== table.r.updated ||
        box?.pending ||
        !table.r.members.length ||
        !table.r.members.every((a) => available.includes(a))
      )
        throw Error("请重新确认聊天和收稿成员");
      if (
        typeof studyTurn?.key !== "string" ||
        !/^[a-f0-9-]{36}$/.test(studyTurn.key) ||
        !["聊聊", "润色", "改写", "帮写"].includes(studyTurn.kind)
      )
        throw Error("无效的书房请求");
      table.send(text, "group", undefined, undefined, false, undefined, false, {
        article,
        reader: "",
        studyTurn: { key: studyTurn.key, kind: studyTurn.kind },
      });
    } else if (action === "feedback") {
      if (
        observed !== table.r.updated ||
        !table.r.members.length ||
        !table.r.members.every(
          (a) => available.includes(a) || (reader && a !== reader),
        )
      )
        return res.writeHead(409).end("请重新确认群聊和收稿成员");
      table.send(text, "group", undefined, undefined, false, undefined, false, {
        article,
        reader,
      });
    } else if (
      observed !== undefined &&
      observed !== table.r.updated &&
      [
        "work",
        "instruct",
        "revision",
        "finalize",
        "handoff",
        "blind",
        "configure",
        "send",
        "forget",
        "delete",
        "pin",
        "pinRoom",
        "unpinRoom",
        "skip",
        "continue",
      ].includes(action)
    )
      return res.writeHead(409).end("群聊刚刚更新，请确认最新内容后重试");
    else if (action === "pinRoom" || action === "unpinRoom") {
      table.r.pinned = action === "pinRoom";
      table.save();
    } else if (action === "rename" && typeof text === "string" && text.trim()) {
      table.r.title = Array.from(text.trim()).slice(0, 54).join("");
      if (table.r.work) table.r.work.title = table.r.title;
      table.save();
    } else if (action === "work" || action === "blind") {
      if (table.r.direct) throw Error("请先切换到群聊");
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
      if (action === "work" && spec.mode === "edit" && work.book) {
        const { id: bookId, rev } = work.book;
        if (
          typeof bookId !== "string" ||
          !Number.isInteger(rev) ||
          !db
            .prepare(
              "SELECT 1 FROM books WHERE id=? AND rev=? AND flag!='trash'",
            )
            .get(bookId, rev)
        )
          throw Error("书房原稿已变化，请重新打开全文审稿");
        study.link(r.id, bookId, rev);
      }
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
      else if (
        action === "instruct" ||
        (action === "send" && table.r.work?.mode !== "edit")
      )
        job.instruct(text);
      else if (action === "send")
        throw Error("请点「补充改稿要求」，确认后再重新处理");
      else if (action !== "freeze") throw Error("工作区 · 请先结束当前任务");
    } else if (action === "send" && typeof text === "string") {
      if (box?.pending) throw Error("请先处理权限请求");
      if (table.r.direct && (!available.includes(table.r.direct) || guest))
        throw Error("请先确认私聊成员可用");
      if (photo)
        photos.attach(table.r, photo, vision(), (attachment) =>
          table.send(text, budget, quote, undefined, false, attachment),
        );
      else
        table.send(
          text,
          budget,
          quote,
          guest,
          web === true,
          undefined,
          opening === true,
        );
    } else if (action === "configure") {
      if (
        !Array.isArray(members) ||
        !members.length ||
        new Set(members).size !== members.length ||
        !members.every((a: Agent) => available.includes(a)) ||
        typeof memory !== "string" ||
        memory.length > 1600
      )
        throw Error();
      if (
        table.r.direct &&
        (asDefault ||
          members.length !== 1 ||
          members[0] !== table.r.direct ||
          !table.r.members.length)
      )
        throw Error("请先另开私聊");
      const checked = validateProfiles(profiles);
      if (asDefault === true)
        db.prepare("INSERT OR REPLACE INTO preferences VALUES (1,?)").run(
          JSON.stringify(checked),
        );
      table.configure(members, checked, memory);
    } else if (action === "forget") {
      table.configure(table.r.members, table.r.profiles, "", true);
      if (box) {
        box.revoke();
        broadcast();
      }
    } else if (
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
    else if (action === "pause" && ["busy", "wait"].includes(table.r.phase))
      table.pause();
    else if (
      action === "freeze" &&
      (table.r.phase === "wait" ||
        ((table.r.free || table.r.group) && table.r.phase === "busy"))
    )
      table.pause("正在输入，已暂停");
    else if (
      action === "continue" &&
      ["paused", "wait"].includes(table.r.phase)
    )
      void table.start();
    else if (action === "delete") {
      if (working) job!.stop();
      active = changeHistory(new Set([id]));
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
  if (
    desktopKey &&
    req.headers["x-agent-pub-window"] !== desktopKey &&
    (req.method !== "GET" || !files.has(req.url || ""))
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
  closeImages();
  closeChat();
  closeProcesses();
  if (desktop) process.stdin.destroy();
  for (const t of rooms.values())
    if (t.r.work?.status === "running") jobs.get(t.r.id)!.pause();
    else if (t.r.direct && t.r.phase !== "idle") t.end("服务已停止");
    else if (["busy", "wait"].includes(t.r.phase)) t.pause("服务停止，已暂停");
  for (const c of clients.keys()) c.end();
  server.close();
  // An EventSource reconnect can arrive as the last stream is ending.
  setTimeout(() => server.closeAllConnections(), 1000).unref();
  db.close();
  if (process.connected) process.disconnect();
}
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, shutdown);
