import type { Runner } from "./room.ts";
import type { Agent } from "./profiles.ts";
export class Limits {
  active = new Map<Agent, { signal: AbortSignal; closed: Promise<void> }>();
  calls: number[] = [];
  blocked = new Map<Agent, number>();
  clock: () => number;
  constructor(now = Date.now) {
    this.clock = now;
  }
  waitForMinute() {
    const now = this.clock();
    const calls = this.calls.filter((t) => now - t < 60000);
    return calls.length >= 8 ? 60050 - (now - calls[0]) : 0;
  }
  wrap(run: Runner): Runner {
    return async (who, prompt, id, signal, maxTokens, web, image, progress) => {
      const previous = this.active.get(who);
      if (previous?.signal.aborted) await previous.closed;
      signal.throwIfAborted();
      const now = this.clock();
      this.calls = this.calls.filter((t) => now - t < 3600000);
      if (this.active.has(who))
        throw Error(who + " 正在其他话题发言，请稍后继续");
      if ((this.blocked.get(who) || 0) > now)
        throw Error(who + " 遇到限流，冷却中，请稍后再试");
      if (
        this.calls.length >= 36 ||
        this.calls.filter((t) => now - t < 60000).length >= 8
      )
        throw Error(
          "已达到本机调用上限（每分钟 8 次、每小时 36 次），请稍后继续",
        );
      const done = Promise.withResolvers<void>();
      this.active.set(who, { signal, closed: done.promise });
      this.calls.push(now);
      try {
        return await run(
          who,
          prompt,
          id,
          signal,
          maxTokens,
          web,
          image,
          progress,
        );
      } catch (error) {
        if (error instanceof Error && error.message.includes("用量受限"))
          this.blocked.set(who, this.clock() + 15 * 60000);
        throw error;
      } finally {
        this.active.delete(who);
        done.resolve();
      }
    };
  }
}
