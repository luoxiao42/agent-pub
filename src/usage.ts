import type { DatabaseSync } from "node:sqlite";
import type { Runner } from "./room.ts";

export type TokenUsage = {
  input?: number;
  output?: number;
  total: number;
  cached?: number;
  reasoning?: number;
};

function count(n: unknown) {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n < 1e12
    ? n
    : undefined;
}

// Use only per-request counters. Cached/reasoning subtotals are not additive.
export function tokens(raw: unknown): TokenUsage | undefined {
  if (!raw || typeof raw !== "object") return;
  const u = raw as Record<string, unknown>;
  const input = count(
    u.input_tokens ??
      u.prompt_tokens ??
      u.inputTokens ??
      u.promptTokenCount ??
      u.prompt_token_count,
  );
  const output = count(
    u.output_tokens ??
      u.completion_tokens ??
      u.outputTokens ??
      u.candidatesTokenCount ??
      u.candidates_token_count,
  );
  const total =
    count(
      u.total_tokens ??
        u.totalTokens ??
        u.totalTokenCount ??
        u.total_token_count,
    ) ??
    (input !== undefined && output !== undefined ? input + output : undefined);
  if (!total || (input ?? 0) + (output ?? 0) > total) return;
  const result: TokenUsage = { input, output, total };
  const details = (value: unknown) =>
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  const cached = count(
    u.cached_input_tokens ??
      u.prompt_cache_hit_tokens ??
      details(u.prompt_tokens_details).cached_tokens ??
      details(u.input_tokens_details).cached_tokens ??
      u.cachedReadTokens ??
      u.cache_read_tokens ??
      u.cachedContentTokenCount ??
      u.cached_content_token_count,
  );
  const reasoning = count(
    u.reasoning_output_tokens ??
      u.reasoningTokens ??
      u.thinking_tokens ??
      details(u.completion_tokens_details).reasoning_tokens ??
      details(u.output_tokens_details).reasoning_tokens ??
      u.thoughtsTokenCount ??
      u.thoughts_token_count,
  );
  if (cached !== undefined && input !== undefined && cached <= input)
    result.cached = cached;
  // Gemini may include thinking in total but not in candidate output.
  if (reasoning !== undefined && reasoning <= total - (input ?? 0))
    result.reasoning = reasoning;
  return result;
}

// Codex exec resume reports cumulative thread usage on turn.completed.
// A missing baseline (e.g. an older saved room) must not bill the thread twice.
export function turnUsage(
  now: TokenUsage | undefined,
  before?: TokenUsage,
): TokenUsage | undefined {
  if (!now || !before || now.total <= before.total) return;
  const result: TokenUsage = { total: now.total - before.total };
  for (const key of ["input", "output", "cached", "reasoning"] as const) {
    const a = now[key],
      b = before[key];
    if (a !== undefined && b !== undefined && a >= b) result[key] = a - b;
  }
  if ((result.input ?? 0) + (result.output ?? 0) > result.total) return;
  if ((result.cached ?? 0) > (result.input ?? 0)) delete result.cached;
  if ((result.reasoning ?? 0) > (result.output ?? 0)) delete result.reasoning;
  return result;
}

// Rough fallback for visible text only, never mixed into reported totals.
function estimate(text: string) {
  const nonAscii = text.match(/[^\x00-\x7f]/gu)?.length ?? 0;
  return Math.ceil(nonAscii + (text.length - nonAscii) / 4);
}
export class Usage {
  db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(`CREATE TABLE IF NOT EXISTS token_usage(
   room TEXT, day TEXT, member TEXT, model TEXT, calls INTEGER, reported INTEGER,
   input INTEGER, output INTEGER, total INTEGER, estimated INTEGER, PRIMARY KEY(room,day,member,model))`);
    // A separate table keeps older builds' positional inserts compatible.
    db.exec(`CREATE TABLE IF NOT EXISTS token_details(
      room TEXT, day TEXT, member TEXT, model TEXT, cached INTEGER, cache_calls INTEGER,
      reasoning INTEGER, reasoning_calls INTEGER, PRIMARY KEY(room,day,member,model))`);
    db.exec(`CREATE TABLE IF NOT EXISTS token_incomplete(
      room TEXT, day TEXT, cancelled INTEGER, failed INTEGER, PRIMARY KEY(room,day))`);
  }
  // No estimate for an interrupted attempt. Some never reach the provider.
  incomplete(room: string, cancelled: boolean) {
    if (!this.db.isOpen) return;
    if (
      this.db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type='table' AND name='rooms'",
        )
        .get() &&
      !this.db.prepare("SELECT 1 FROM rooms WHERE id=?").get(room)
    )
      return;
    this.db
      .prepare(
        `INSERT INTO token_incomplete VALUES(?,date('now','localtime'),?,?)
      ON CONFLICT(room,day) DO UPDATE SET cancelled=cancelled+excluded.cancelled, failed=failed+excluded.failed`,
      )
      .run(room, Number(cancelled), Number(!cancelled));
    this.onUpdate();
  }
  onUpdate = () => {};
  track(room: string, run: Runner): Runner {
    return async (who, prompt, id, signal, ...args) => {
      const began = Date.now();
      let reply: Awaited<ReturnType<Runner>>;
      try {
        reply = await run(who, prompt, id, signal, ...args);
      } catch (error) {
        this.incomplete(room, signal.aborted);
        throw error;
      }
      if (signal.aborted) {
        this.incomplete(room, true);
        return reply;
      }
      if (reply.evidence) reply.evidence.elapsed = Date.now() - began;
      const day = String(
        this.db.prepare("SELECT date('now','localtime') AS d").get()!.d,
      );
      const record = (stats?: { usage?: TokenUsage; model?: string }) => {
        const u = stats?.usage ?? reply.usage;
        const model = (stats?.model ?? reply.model ?? "").slice(0, 140);
        this.db
          .prepare(
            `INSERT INTO token_usage VALUES(?,?,?,?,1,?,?,?,?,?)
   ON CONFLICT(room,day,member,model) DO UPDATE SET
    calls=calls+1,reported=reported+excluded.reported,input=input+excluded.input,
    output=output+excluded.output,total=total+excluded.total,estimated=estimated+excluded.estimated`,
          )
          .run(
            room,
            day,
            who,
            model,
            u ? 1 : 0,
            u ? (u.input ?? null) : 0,
            u ? (u.output ?? null) : 0,
            u?.total ?? 0,
            u ? 0 : estimate(prompt) + estimate(reply.text),
          );
        if (u?.cached !== undefined || u?.reasoning !== undefined)
          this.db
            .prepare(
              `INSERT INTO token_details VALUES(?,?,?,?,?,?,?,?)
            ON CONFLICT(room,day,member,model) DO UPDATE SET
            cached=cached+excluded.cached,cache_calls=cache_calls+excluded.cache_calls,
            reasoning=reasoning+excluded.reasoning,reasoning_calls=reasoning_calls+excluded.reasoning_calls`,
            )
            .run(
              room,
              day,
              who,
              model,
              u.cached ?? 0,
              Number(u.cached !== undefined),
              u.reasoning ?? 0,
              Number(u.reasoning !== undefined),
            );
      };
      if (reply.deferredUsage) {
        const pending = reply.deferredUsage;
        delete reply.deferredUsage;
        void pending
          .catch(() => undefined)
          .then((stats) => {
            if (
              !this.db.isOpen ||
              !this.db.prepare("SELECT 1 FROM rooms WHERE id=?").get(room)
            )
              return;
            record(stats);
            this.onUpdate();
          })
          .catch(() => {});
      } else record();
      return reply;
    };
  }
  summary(room: string) {
    const sql = `SELECT member,model,sum(calls) calls,sum(reported) reported,
   CASE WHEN count(input)=count(*) THEN sum(input) END AS input,
   CASE WHEN count(output)=count(*) THEN sum(output) END AS output,
   sum(cached) cached,sum(cache_calls) cacheCalls,sum(reasoning) reasoning,sum(reasoning_calls) reasoningCalls,
   sum(total) total,sum(estimated) estimated FROM token_usage
   LEFT JOIN token_details USING(room,day,member,model) `;
    const group =
      " GROUP BY member,model ORDER BY total DESC,estimated DESC,member";
    const attempts =
      "SELECT coalesce(sum(cancelled),0) cancelled, coalesce(sum(failed),0) failed FROM token_incomplete ";
    return {
      incomplete: {
        room: this.db.prepare(attempts + "WHERE room=?").get(room),
        today: this.db
          .prepare(attempts + "WHERE day=date('now','localtime')")
          .get(),
        all: this.db.prepare(attempts).get(),
      },
      room: this.db.prepare(sql + "WHERE room=?" + group).all(room),
      today: this.db
        .prepare(sql + "WHERE day=date('now','localtime')" + group)
        .all(),
      all: this.db.prepare(sql + group).all(),
    };
  }
  remove(room: string) {
    this.db.prepare("DELETE FROM token_incomplete WHERE room=?").run(room);
    this.db.prepare("DELETE FROM token_details WHERE room=?").run(room);
    this.db.prepare("DELETE FROM token_usage WHERE room=?").run(room);
  }
}
