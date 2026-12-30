import {
  bubbles,
  choose,
  freeBudget,
  isReaction,
  type Bubble,
} from "./free.ts";
import {
  lookupIntent,
  preferredResearcher,
  type Evidence,
} from "./research.ts";
import { mentions, type Table } from "./room.ts";

type Task = {
  who: string;
  opening: boolean;
  seen: number;
  evidence?: Evidence;
  controller: AbortController;
  ready?: number;
  parts: Bubble[];
  timer?: NodeJS.Timeout;
  human?: boolean;
  truncated?: boolean;
  sent: number;
  error?: string;
  isolated?: boolean;
};

// Only the names of participants are public. Unsent text stays in memory.
export class Parallel {
  table: Table;
  tasks = new Map<string, Task>();
  attempted = new Map<string, number>();
  failed = new Set<string>();
  errors: string[] = [];
  waitingForPicture: string[] = [];
  order = 0;
  needsHuman = false;
  focused = false;
  researcher?: string;
  canAsk = false;
  lookedUp = false;
  constructor(table: Table) {
    this.table = table;
  }
  get r() {
    return this.table.r;
  }
  clear() {
    for (const task of this.tasks.values()) this.drop(task);
    this.waitingForPicture = [];
    this.r.active = [];
    this.attempted.clear();
    this.failed.clear();
    this.errors = [];
    this.needsHuman = false;
  }
  drop(task: Task) {
    this.tasks.delete(task.who);
    clearTimeout(task.timer);
    if (!task.isolated) delete this.r.sessions[task.who];
    task.controller.abort();
  }
  pause() {
    for (const task of this.tasks.values()) clearTimeout(task.timer);
  }
  resume() {
    const r = this.r;
    r.phase = "busy";
    r.note = "";
    const ready = [...this.tasks.values()]
      .filter((t) => t.ready)
      .sort((a, b) => a.ready! - b.ready!);
    for (const task of ready) {
      if (!this.current(task)) break;
      if (task.sent) this.later(task);
      else this.emit(task);
    }
    if (this.tasks.size) this.sync();
  }
  skip() {
    const task = this.tasks.get(this.r.next);
    if (!task) return;
    this.drop(task);
    this.failed.add(task.who);
    this.r.left--;
    this.advance();
  }
  current(task: Task) {
    return this.tasks.get(task.who) === task;
  }
  sync() {
    const r = this.r;
    r.active = [...this.tasks.keys()];
    r.next = r.active[0] ?? r.next;
    r.burst = [...this.tasks.values()].some((t) => t.sent > 0);
    this.table.save();
  }
  begin(targets: string[], all: boolean, opening = false) {
    const r = this.r;
    r.phase = "busy";
    r.note = "";
    r.until = 0;
    r.queue = [];
    // A group round has a fixed roster, even when someone mentions another member.
    const last = r.posts.at(-1)!;
    const photo = last.photo;
    this.focused =
      !opening &&
      !all &&
      !photo &&
      (targets.length > 0 || isReaction(last.text));
    this.researcher = undefined;
    this.canAsk = false;
    this.lookedUp = false;
    if (r.web && !photo && !r.work && !r.direct) {
      const intent = lookupIntent(last.text);
      if (intent === "off") r.web = false;
      else if (r.free) {
        const eligible =
          targets.length && !all
            ? targets
            : r.members.filter(
                (a) => r.profiles[a].talk !== 0 || targets.includes(a),
              );
        if (intent === "lookup") {
          this.researcher = preferredResearcher(last.text, eligible, (a) =>
            this.table.channel(a),
          );
          if (this.researcher && !targets.includes(this.researcher))
            targets = [...targets, this.researcher];
        } else this.canAsk = true;
      }
    }
    if (photo?.readers.length && !photo.ocr.trim()) {
      this.waitingForPicture = targets.filter(
        (a) => !photo.readers.includes(a),
      );
      for (const who of photo.readers) this.launch(who);
      return this.sync();
    }
    for (const who of targets) this.launch(who, opening);
    if (r.group || opening) return this.sync();
    const width = Math.min(
      r.left,
      all
        ? r.members.length
        : this.focused
          ? Math.max(1, targets.length)
          : /大家|你们|各位/.test(last.text)
            ? 3
            : 2,
    );
    while (this.tasks.size < width) {
      if (!this.pick([])) break;
    }
    if (!this.tasks.size) return this.table.end("大家都在潜水，试试 @ 点名");
    this.sync();
  }
  pick(tags: string[], invited = false) {
    const r = this.r;
    if (r.left <= this.tasks.size || r.phase === "paused") return false;
    const last = r.posts.at(-1)!;
    const members = r.members.filter(
      (a) =>
        a !== last.who &&
        (last.who === "你" || !this.focused || tags.includes(a)) &&
        !this.tasks.has(a) &&
        !this.failed.has(a) &&
        this.attempted.get(a) !== r.posts.length,
    );
    // Count in-flight requests too. Each new reply gets at most one
    // chance to wake another listener, including while bubbles interleave.
    const left = invited ? freeBudget : r.left - this.tasks.size;
    const who = choose({ ...r, members, left }, tags, this.table.random);
    if (!who) return false;
    this.launch(who);
    return true;
  }
  launch(who: string, opening = false) {
    const task: Task = {
      who,
      opening,
      seen: this.r.posts.length,
      controller: new AbortController(),
      parts: [],
      sent: 0,
    };
    this.tasks.set(who, task);
    // Register the whole opening set before a runner can throw synchronously.
    queueMicrotask(() => {
      if (this.current(task)) void this.think(task);
    });
  }
  async think(task: Task) {
    const { who, controller } = task;
    const { r, table } = this;
    // Other completions may have posted since this task was scheduled.
    let seen = (task.seen = r.posts.length);
    this.attempted.set(who, seen);
    try {
      const request = r.posts.findLast((p) => p.who === "你");
      const photo = request?.photo;
      const routed = r.web && r.free && !r.work && !photo;
      const lookup = routed && this.researcher === who && !this.lookedUp;
      task.isolated =
        !!photo || lookup || (r.group && r.web && !!table.channel(who));
      if (lookup) this.lookedUp = true;
      const ask =
        routed &&
        this.canAsk &&
        !this.lookedUp &&
        table.channel(who) &&
        r.left > this.tasks.size;
      let reply = await table.chat(
        who,
        controller.signal,
        !routed ? undefined : lookup ? "lookup" : ask ? "ask" : "offline",
      );
      if (!this.current(task)) return;
      // A model can request one isolated lookup, never supply its own query
      // or exceed the same turn budget. Two concurrent requests share one slot.
      if (routed && reply.text.trim() === "[NEED_WEB]") {
        if (
          ask &&
          !this.lookedUp &&
          r.left > this.tasks.size &&
          r.phase === "busy"
        ) {
          this.lookedUp = true;
          task.isolated = true;
          r.left--;
          if (reply.next) r.sessions[who] = { ...reply.next, read: seen };
          seen = task.seen = r.posts.length;
          reply = await table.chat(who, controller.signal, "lookup");
        } else reply = { ...reply, text: "[SILENT]" };
      }
      task.evidence = reply.evidence;
      task.truncated =
        reply.truncated ||
        (!!(r.direct || request?.studyTurn) && reply.text.length > 50000);
      if (!this.current(task)) return;
      const raw =
        reply.text.trim() === "[NEED_WEB]" ? "[SILENT]" : reply.text.trim();
      task.parts = r.group
        ? [
            {
              text:
                raw === "[PASS]" || raw === "[SILENT]"
                  ? "本轮跳过"
                  : r.direct || request?.studyTurn
                    ? raw.slice(0, 50000)
                    : raw
                        .replace(/^\[NEED_HUMAN\]\s*/, "")
                        .replaceAll("|||", "\n")
                        .trim()
                        .slice(0, 5000) || "请群主决定",
            },
          ]
        : bubbles(r, raw, seen);
      task.human = raw.startsWith("[NEED_HUMAN]");
      if (task.human && !r.group)
        task.parts = [
          { text: task.parts.map((p) => p.text).join("\n") || "请群主决定" },
        ];
      // Anything published during inference is still unread on the next call.
      if (reply.next) r.sessions[who] = { ...reply.next, read: seen };
    } catch (err) {
      if (!this.current(task)) return;
      task.error = err instanceof Error ? err.message : "调用失败";
    }
    task.ready = ++this.order;
    if (r.phase !== "paused") this.emit(task);
  }
  later(task: Task) {
    task.timer = setTimeout(() => this.emit(task), this.table.bubbleDelay());
  }
  emit(task: Task) {
    if (!this.current(task) || this.r.phase === "paused") return;
    const { who, seen } = task,
      r = this.r;
    const part = task.parts.shift();
    if (!part) {
      if (task.error) {
        if (!task.isolated) delete r.sessions[who];
        this.failed.add(who);
        this.errors.push(who + " · " + task.error);
      }
    } else {
      if (r.free && !task.sent && r.posts.length > seen)
        part.quote ??= seen - 1;
      if (r.posts.at(-1)?.who === who && r.posts.at(-1)?.text === part.text)
        return this.table.end("发言重复，本轮结束");
      const key = r.group
        ? r.posts.findLast((p) => p.who === "你")?.studyTurn?.key
        : undefined;
      r.posts.push({
        ...part,
        ...(key ? { writingKey: key } : {}),
        ...(task.truncated && !task.parts.length ? { truncated: true } : {}),
        ...(!task.sent && task.evidence ? { evidence: task.evidence } : {}),
        who,
        time: Date.now(),
        name: r.profiles[who].alias,
        role: r.profiles[who].role,
      });
      task.sent++;
      for (const member of this.waitingForPicture.splice(0))
        this.launch(member);
      if (task.human) {
        if (!r.group) return this.table.end("等待你决定");
        this.needsHuman = true;
      }
      if (task.parts.length) {
        this.table.stages.set(who, "正在输入");
        this.later(task);
      }
    }
    if (!task.parts.length) {
      this.tasks.delete(who);
      r.left--;
    }
    if (r.group) return this.advance();
    // Start a listener on the first bubble, without waiting for the rest.
    const tags = part ? mentions(r, part.text) : [];
    if (
      part &&
      !task.opening &&
      (task.sent === 1 || tags.length) &&
      [...this.tasks.values()].filter((t) => !t.ready).length < 3
    )
      this.pick(tags);
    // Listeners start together once the host has actually asked the question.
    if (part && task.opening && task.sent === 1) {
      while (this.tasks.size < 3 && this.pick(tags, true)) {}
    }
    this.advance();
  }
  advance() {
    const r = this.r;
    if (!this.tasks.size && this.waitingForPicture.length)
      return this.table.end(this.errors.join(" · ") || "没有收到图片描述");
    if (r.group && !this.tasks.size) {
      const note = this.needsHuman ? "等待你决定" : "本轮结束";
      return this.table.end([note, ...this.errors].join(" · "));
    }
    if (!this.tasks.size) {
      return this.table.end(
        this.errors.join(" · ") ||
          (r.left ? "大家暂时聊完了" : "自由群聊已达本轮上限"),
      );
    }
    this.sync();
  }
}
