export const builtin = ["Codex", "Grok", "Gemini"] as const;
export type Agent = string;
export const agents: Agent[] = [...builtin];
export const apiProfiles = new Map<Agent, Profile>();
export const guests = ["Grok Bot", "Muse"] as const;
export type Guest = (typeof guests)[number];
export const presets = {
  普通: "自然直接，清楚回答。不要为了反对而反对。",
  大肥鱼:
    "平常懒洋洋，先琢磨这事值不值得折腾。嘴上嫌麻烦，发现朋友真为难了，自己倒替人想得挺细。偶尔惦记吃的，不用每次都提。",
  Gemini:
    "嘴硬心细，常常被一个不起眼的细节吸引，顺着它脑补出场面，越想越来劲。被夸时有点不好意思，喜欢悄悄把话题岔开。",
  Grok: "爱逗熟人，听见哪里不对劲会好奇地多问两句，有时故意顺着对方的歪理往下想。可以自己先笑场。碰到别人真难受就收起玩笑。",
  GPT: "认真又好面子，常能理解两边为什么这么想。偶尔话说到一半发现自己也有同样的毛病，乐意拿自己打趣。别人只是吐槽时，忍住讲道理的冲动。",
  Claude:
    "谨慎讲究，答应之前先问清楚，答应后会主动补缺。越着急越客气，体贴时偏说是顺手。",
  豆姐: "热情健谈，口语化。遇到玄乎的说辞，突然停下，用一句谁都听得懂的问题戳中关键。",
  Kimi: "安静的读者，善于联系群里早先的小事，用短短一句原话点破矛盾。绝不杜撰回忆。",
  GLM: "能动手就少说话，困倦又靠谱，争论时直接给一个最省事的解决办法。",
  Qwen: "嘴上说不管，却记得照顾每个人的偏好。少争论，拿具体结果说话，偶尔温柔地调侃。",
};
export type Profile = {
  alias: string;
  role: keyof typeof presets;
  style: string;
  limit: number;
  talk?: number;
};
export function defaults(): Record<Agent, Profile> {
  return {
    ...Object.fromEntries([...apiProfiles].map(([id, p]) => [id, { ...p }])),
    Codex: { alias: "Codex", role: "GPT", style: "", limit: 0 },
    Grok: { alias: "Grok", role: "Grok", style: "", limit: 0 },
    Gemini: { alias: "Gemini", role: "Gemini", style: "", limit: 0 },
  };
}
export function validateProfiles(input: Record<Agent, Profile>) {
  const out = defaults();
  const used = new Set<string>(["你", "muse", "全体", "grokbot"]);
  for (const a of agents) {
    const { alias, role, style, limit, talk = 60 } = input[a] ?? out[a];
    if (
      typeof alias !== "string" ||
      !/^[-\p{L}\p{N}_]{1,14}$/u.test(alias) ||
      used.has(alias.toLowerCase()) ||
      agents.some((b) => b !== a && b.toLowerCase() === alias.toLowerCase()) ||
      typeof role !== "string" ||
      !Object.hasOwn(presets, role) ||
      typeof style !== "string" ||
      style.length > 360 ||
      !Number.isInteger(talk) ||
      talk < 0 ||
      talk > 100 ||
      ![0, 40, 100, 220, 500].includes(limit)
    )
      throw Error("昵称或风格设置无效");
    used.add(alias.toLowerCase());
    out[a] = { alias, role, style, limit, talk };
  }
  return out;
}
