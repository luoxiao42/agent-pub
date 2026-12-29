import { tokens as readTokens } from "./usage.ts";
import { existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { builtin, type Agent, type Profile, presets } from "./profiles.ts";
import { evidence } from "./research.ts";
import type { Runner } from "./room.ts";

export type Provider = {
  name: string;
  base: string;
  key: string;
  model: string;
  role: Profile["role"];
  daily: number;
  vision?: boolean;
  context: number;
};
export function parseProvider(input: Provider): Provider {
  const { name, base, key, model, role, daily, context } = input;
  if (
    typeof name !== "string" ||
    !/^[-\p{L}\p{N}_]{1,14}$/u.test(name) ||
    ["你", "muse", "grokbot", "全体", ...builtin].some(
      (s) => s.toLowerCase() === name.toLowerCase(),
    ) ||
    name in Object.prototype
  )
    throw Error("请换一个成员名称");
  if (
    typeof model !== "string" ||
    !model.trim() ||
    model.length > 150 ||
    typeof key !== "string" ||
    key.length > 4096 ||
    /[^!-~]/.test(key) ||
    typeof role !== "string" ||
    !Object.hasOwn(presets, role) ||
    !Number.isInteger(daily) ||
    daily < 0 ||
    daily > 1000 ||
    !Number.isInteger(context) ||
    context < 1000 ||
    context > 18000
  )
    throw Error("请检查模型、密钥和用量设置");
  const url = new URL(base);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))
    )
  )
    throw Error("请使用 HTTPS 或本机 HTTP 地址，不包含密钥和查询参数");
  return {
    name,
    base: url.href.replace(/\/+$/, "").replace(/\/chat\/completions$/, ""),
    model: model.trim(),
    ...(input.vision === true ? { vision: true } : {}),
    key,
    role,
    daily,
    context,
  };
}
export function deepSearch(p?: Provider) {
  return (
    p?.model === "deepseek-flash" &&
    new URL(p.base).origin === "https://api.deepseek.com"
  );
}
type DeepCall = { type?: string; status?: string; sources?: unknown[] };
export function deepEvidence(message: {
  content: string;
  annotations?: { url_citation?: unknown }[];
  server_tool_calls?: { calls?: DeepCall[] }[];
}) {
  const searches = (message.server_tool_calls ?? [])
    .flatMap((step) => step.calls ?? [])
    .filter(
      (c) => c.type === "deepseek_web_search" && c.status === "completed",
    );
  const citations = (message.annotations ?? [])
    .map((a) => a.url_citation)
    .filter(Boolean);
  return evidence(
    "DeepSeek 联网",
    searches.length > 0,
    message.content,
    [...citations, ...searches.flatMap((s) => s.sources ?? [])],
    searches.length,
  );
}
export class Providers {
  file: string;
  db: DatabaseSync;
  items = new Map<Agent, Provider>();
  envName = "";
  constructor(dir: string, db: DatabaseSync) {
    this.file = join(dir, "providers.json");
    this.db = db;
    db.exec(
      "CREATE TABLE IF NOT EXISTS daily_api(day TEXT,name TEXT,calls INTEGER,tokens INTEGER,PRIMARY KEY(day,name))",
    );
    if (existsSync(this.file))
      for (const p of JSON.parse(readFileSync(this.file, "utf8")))
        this.items.set(p.name, parseProvider(p));
    if (process.env.DEEPSEEK_API_KEY && !this.items.has("DeepSeek")) {
      this.envName = "DeepSeek";
      // Store only the local quota. Never serialize a key supplied by the environment.
      db.exec(
        "CREATE TABLE IF NOT EXISTS env_api_limits(name TEXT PRIMARY KEY,daily INTEGER NOT NULL)",
      );
      const limit = db
        .prepare("SELECT daily FROM env_api_limits WHERE name=?")
        .get(this.envName);
      this.items.set(
        "DeepSeek",
        parseProvider({
          name: "DeepSeek",
          base: "https://api.deepseek.com",
          model: "deepseek-flash",
          key: process.env.DEEPSEEK_API_KEY.trim(),
          role: "大肥鱼",
          daily: Number(limit?.daily ?? 30),
          context: 6000,
        }),
      );
    }
  }
  setDaily(name: string, daily: number) {
    const p = this.items.get(name);
    if (!p) throw Error("API 成员未配置");
    const updated = parseProvider({ ...p, daily });
    if (name === this.envName) {
      this.db
        .prepare("INSERT OR REPLACE INTO env_api_limits VALUES(?,?)")
        .run(name, daily);
      this.items.set(name, updated);
      return;
    }
    this.items.set(name, updated);
    try {
      this.save();
    } catch (err) {
      this.items.set(name, p);
      throw err;
    }
  }
  save() {
    const tmp = this.file + "." + randomUUID();
    writeFileSync(
      tmp,
      JSON.stringify(
        [...this.items.values()].filter((p) => p.name !== this.envName),
      ),
      { mode: 0o600, flag: "wx" },
    );
    renameSync(tmp, this.file);
  }
  usage(name: string) {
    const row = this.db
      .prepare(
        "SELECT calls,tokens FROM daily_api WHERE name=? AND day=date('now','localtime')",
      )
      .get(name);
    return { calls: Number(row?.calls || 0), tokens: Number(row?.tokens || 0) };
  }
  publicInfo() {
    return Object.fromEntries(
      [...this.items].map(([name, p]) => [
        name,
        {
          model: p.model,
          vision: p.vision === true,
          daily: p.daily,
          context: p.context,
          env: name === this.envName,
          ...this.usage(name),
        },
      ]),
    );
  }
  run: Runner = async (
    who,
    prompt,
    _id,
    signal,
    maxTokens,
    web,
    image,
    progress,
    frame,
  ) => {
    const p = this.items.get(who);
    if (!p) throw Error("API 成员未配置");
    if (image && !p.vision) throw Error("没有开启图片输入");
    const day = String(
      this.db.prepare("SELECT date('now','localtime') AS d").get()!.d,
    );
    const calls = this.usage(who).calls;
    if (p.daily && calls >= p.daily)
      throw Error(
        who +
          " 今日请求次数已达上限（本机 " +
          calls +
          "/" +
          p.daily +
          "），可在「＋ API 成员」调整",
      );
    this.db
      .prepare(
        "INSERT INTO daily_api VALUES(?,?,1,0) ON CONFLICT(day,name) DO UPDATE SET calls=calls+1",
      )
      .run(day, who);
    const ctrl = AbortSignal.any([signal, AbortSignal.timeout(90000)]);
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (p.key) headers.Authorization = "Bearer " + p.key;
    const allowSearch = web && deepSearch(p);
    const url = p.base + "/chat/completions";
    let response;
    try {
      response = await fetch(url, {
        method: "POST",
        signal: ctrl,
        headers,
        redirect: "error",
        body: JSON.stringify({
          model: p.model,
          messages: [
            ...(frame?.system
              ? [{ role: "system", content: frame.system }]
              : []),
            {
              role: "user",
              content: image
                ? [
                    { type: "text", text: prompt },
                    {
                      type: "image_url",
                      image_url: {
                        url:
                          "data:image/jpeg;base64," + image.toString("base64"),
                      },
                    },
                  ]
                : prompt,
            },
          ],
          stream: false,
          ...(allowSearch ? { tools: [{ type: "deepseek_web_search" }] } : {}),
          max_tokens: maxTokens ?? 1024,
          ...(new URL(url).origin === "https://api.deepseek.com"
            ? { thinking: { type: "disabled" } }
            : {}),
        }),
      });
    } catch {
      throw Error(
        who +
          (ctrl.aborted
            ? " · 超时或已取消"
            : " · 连接失败，请检查 API 地址及网络"),
      );
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw Error(
        who +
          " · " +
          ({
            401: "密钥无效",
            403: "无访问权限",
            402: "余额不足",
            429: "用量受限",
          }[response.status] || "请求失败") +
          " (HTTP " +
          response.status +
          ")",
      );
    }
    progress?.("正在输入");
    const reader = response.body?.getReader();
    let result;
    try {
      if (!reader) throw Error();
      const decoder = new TextDecoder();
      let data = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        data += decoder.decode(value, { stream: true });
        if (data.length > 1000000) {
          await reader.cancel();
          throw Error();
        }
      }
      result = JSON.parse(data + decoder.decode());
    } catch {
      throw Error(
        who + (ctrl.aborted ? " · 超时或已取消" : " · 响应过长或非 JSON 格式"),
      );
    }
    const truncated = result?.choices?.[0]?.finish_reason === "length";
    const text = result?.choices?.[0]?.message?.content;
    const usage = readTokens(result.usage);
    const tokens = usage?.total ?? 0;
    if (!signal.aborted && Number.isSafeInteger(tokens) && tokens > 0)
      this.db
        .prepare("UPDATE daily_api SET tokens=tokens+? WHERE day=? AND name=?")
        .run(tokens, day, who);
    if (
      truncated &&
      (maxTokens !== undefined || typeof text !== "string" || !text.trim())
    )
      throw Error(who + " · 输出被截断");
    if (typeof text !== "string" || !text.trim())
      throw Error(who + " · 没有收到 Chat Completions 文本回复");
    return {
      id: "",
      text: text.trim(),
      ...(truncated ? { truncated: true } : {}),
      usage,
      model: p.model,
      ...(allowSearch
        ? { evidence: deepEvidence(result.choices[0].message) }
        : {}),
    };
  };
}
