import type { DatabaseSync } from "node:sqlite";
import type { Runner } from "./room.ts";

export type TokenUsage = { input?: number; output?: number; total: number };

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
  return { input, output, total };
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
  }
  onUpdate = () => {};
  track(room: string, run: Runner): Runner {
    return async (who, prompt, id, signal, ...args) => {
      const began = Date.now();
      const reply = await run(who, prompt, id, signal, ...args);
      if (signal.aborted) return reply;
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
   sum(total) total,sum(estimated) estimated FROM token_usage `;
    const group =
      " GROUP BY member,model ORDER BY total DESC,estimated DESC,member";
    return {
      room: this.db.prepare(sql + "WHERE room=?" + group).all(room),
      today: this.db
        .prepare(sql + "WHERE day=date('now','localtime')" + group)
        .all(),
      all: this.db.prepare(sql + group).all(),
    };
  }
  remove(room: string) {
    this.db.prepare("DELETE FROM token_usage WHERE room=?").run(room);
  }
}
