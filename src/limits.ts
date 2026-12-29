import type { Runner } from "./room.ts";
import type { Agent } from "./profiles.ts";
export class Limits {
  active = new Map<Agent, { signal: AbortSignal; closed: Promise<void> }>();
  blocked = new Map<Agent, number>();
  clock: () => number;
  constructor(now = Date.now) {
    this.clock = now;
  }
  wrap(run: Runner): Runner {
    return async (
      who,
      prompt,
      id,
      signal,
      maxTokens,
      web,
      image,
      progress,
      frame,
    ) => {
      const previous = this.active.get(who);
      if (previous?.signal.aborted) await previous.closed;
      signal.throwIfAborted();
      const now = this.clock();
      if (this.active.has(who))
        throw Error(who + " 正在其他话题发言，请稍后继续");
      if ((this.blocked.get(who) || 0) > now)
        throw Error(who + " 遇到限流，冷却中，请稍后再试");
      const done = Promise.withResolvers<void>();
      this.active.set(who, { signal, closed: done.promise });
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
          frame,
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
