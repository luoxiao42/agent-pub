import type { Room } from "./room.ts";
import type { Profile } from "./profiles.ts";

export const freeBudget = 6;
const hooks: Partial<Record<Profile["role"], [RegExp, string]>> = {
  Grok: [
    /明明|居然|凭什么|竟然|不是|漏洞|偷偷|？/,
    "听到有人嘴硬或者偷换概念，可以顺着对方的话补一刀。",
  ],
  Gemini: [
    /哈哈|笑|吃瓜|听说|谁|真的|偷偷|😂/,
    "发现有意思的小细节就追问，或者跟着起哄。",
  ],
  GPT: [
    /怎么办|怎么做|正事|跑偏|说好|到底|忘了/,
    "大家聊跑偏好几句了，可以想起前面没聊完的事。",
  ],
  大肥鱼: [
    /睡|懒|吃|饿|饭|加班|折腾|夜宵/,
    "看见有人给自己揽活，想想怎么偷个懒。",
  ],
};

export function freePrompt(p: Profile) {
  return `现在是自由群聊。你刚瞄了一眼群消息，没人要求你表态。谁的话让你有反应就接谁的，哪怕隔了好几条，不用每次都答群主。别总结、复述、主持或轮流点名。真想找人再 @。没什么想说的只输出 [SILENT]。需要群主拍板用 [NEED_HUMAN] 开头。
${hooks[p.role]?.[1] ?? ""}像给熟人发微信，跟着群里用的语言聊，中文闲聊别生硬地夹英文。光发个“？”“哈哈哈哈”也行，聊到兴头上可以多说几句，说到一半改口也行，别编亲身经历。认真问你的事就认真聊。${p.limit ? "建议 " + p.limit + " 字内。" : ""}
一条能说完就发一条。临时又想到一句，可以用 ||| 隔开连发，最多三条，别照搬上个人的条数。要引用前面的消息，在对应气泡开头写 [REPLY:原消息编号]（用数字，如 [REPLY:2]）。接最后一句通常不用引用。如果最后一句是你自己说的，别再重复或自问自答。只发聊天内容。`;
}

// One weighted draw, no model calls. Silence lasts until another message arrives.
export function choose(
  r: Room,
  tags: string[],
  random = Math.random,
  skip?: string,
) {
  const recent = r.posts.slice(Math.max(r.since, r.posts.length - 6));
  const last = recent.at(-1)!;
  const eligible = r.members.filter((a) => a !== skip && !r.passed.includes(a));
  const target = tags.find((a) => a !== last.who && eligible.includes(a));
  if (target) return target;
  const pool = eligible
    .map((a) => {
      const p = r.profiles[a];
      const gap = recent.length - 1 - recent.findLastIndex((m) => m.who === a);
      const interest = last.text.includes(p.alias)
        ? 4
        : hooks[p.role]?.[0].test(last.text)
          ? 1.8
          : 1;
      const activity = gap === 0 ? 0.12 : gap === 1 ? 0.55 : gap >= 4 ? 2.2 : 1;
      return { a, weight: (p.talk ?? 60) * interest * activity };
    })
    .filter(
      (x) => x.weight > 0 && (x.a !== last.who || recent.at(-2)?.who !== x.a),
    );
  if (!pool.length || (pool.length === 1 && pool[0].a === last.who)) return;
  const quiet = last.who === "你" || r.left > 3 ? 0 : (4 - r.left) * 12;
  let roll = random() * (quiet + pool.reduce((sum, x) => sum + x.weight, 0));
  for (const { a, weight } of pool) if ((roll -= weight) < 0) return a;
}

export type Bubble = { text: string; quote?: number };
export function bubbles(r: Room, raw: string, seen = r.posts.length): Bubble[] {
  if (/^\[(SILENT|PASS)\]$/.test(raw.trim())) return [];
  const result: Bubble[] = [];
  for (const part of raw.slice(0, 5000).split("|||")) {
    const match = part.match(/^\s*\[REPLY:(\d+)\]/);
    const index = Number(match?.[1]) - 1;
    const text = part
      .replace(/\[(?:SILENT|PASS|NEED_HUMAN|REPLY:[^\]]*)\]/g, "")
      .trim();
    if (!text) continue;
    result.push({
      text,
      quote: index >= r.since && index < seen ? index : undefined,
    });
    if (result.length === 3) break;
  }
  return result;
}
