const $ = (q) => document.querySelector(q);
const input = $("textarea"),
  feed = $("article"),
  state = $("#state");
let rooms = [],
  id = location.hash.slice(1),
  online = false,
  signature = "",
  rendered = 0,
  firstPost = 0,
  mineIndex = -1,
  freezing = false;
const drafts = new Map(),
  photoDrafts = new Map();
let editVersion,
  snapshot,
  quote,
  seenKey = "";
function portrait(a, role) {
  const i = el("i", a[0], a);
  const ix = Object.keys(snapshot.presets).indexOf(role) - 1;
  if (a === "你") {
    i.className = "myPortrait";
    paintSelf(i, myAvatar);
    i.title = "更换我的头像";
    i.onclick = openAvatar;
  } else if (role === "大肥鱼") {
    i.classList.add("fishPortrait");
    i.textContent = "";
  } else if (snapshot.portraits && ix >= 0) {
    i.classList.add("portrait", "p" + ix);
    i.textContent = "";
  }
  return i;
}
function btn(text, fn) {
  const b = el("button", text);
  b.type = "button";
  b.onclick = fn;
  return b;
}
function shortQuote(text) {
  const t = text.trim();
  const first =
    t
      .match(/^[^。！？!?\n]*?(?:[。！？!?]+[”’」』]*|\.(?=\s|$)|\n|$)/u)?.[0]
      ?.trim() || t;
  const line = Array.from(first).slice(0, 48).join("");
  return line + (line.length < t.length ? "…" : "");
}
function foldedQuote(text) {
  const d = el("details", "", "shortQuote"),
    summary = el("summary", shortQuote(text));
  d.append(summary, el("div", text));
  d.ontoggle = () =>
    (summary.textContent = d.open ? "收起原文" : shortQuote(text));
  return d;
}
function appendReply(container, text) {
  for (const part of text.split(/((?:^> [^\n]*(?:\n|$))+)/gm)) {
    if (part.startsWith("> "))
      container.append(foldedQuote(part.replace(/^> /gm, "").trim()));
    else if (part) container.append(document.createTextNode(part));
  }
}
function setQuote(n) {
  quote = n;
  photoHint();
  const box = $("#quote");
  box.replaceChildren();
  if (n === undefined) return;
  const p = current().posts[n];
  box.append(
    el("span", "回复 " + (p.name || p.who) + " · " + shortQuote(p.text)),
    btn("×", () => setQuote()),
  );
  input.focus();
}
function mention(a) {
  const tag = "@" + current().profiles[a].alias;
  input.value +=
    (input.value && !input.value.endsWith(" ") ? " " : "") + tag + " ";
  input.focus();
  photoHint();
  freeze();
}
// The host owns the event stream. The side panel keeps its own DOM, drafts,
// attachments and current room, and only renders a requested direct conversation.
const inPanel =
  location.pathname === "/private-panel" && window.parent !== window;
let panel,
  sideId = "",
  toolsOnOpen = false;
if (inPanel) {
  document.body.classList.add("privateView");
  $("#closeDirect").hidden = false;
  $("#closeDirect").onclick = () => parent.closePrivate();
}
function closePrivate() {
  if (!panel || panel.hidden) return;
  window.study?.cancelDraft();
  panel.contentWindow?.privateView?.dismiss();
  panel.hidden = true;
  sideId = "";
  window.study?.privateClosed();
  toolsOnOpen = false;
  document.body.classList.remove("withPrivate");
  $("nav .sideActive")?.classList.remove("sideActive");
  apartmentSync();
  input.focus({ preventScroll: true });
}
function updatePrivate(focus = false) {
  if (!sideId || !panel?.contentWindow?.privateView) return;
  const selected = rooms.find((r) => r.id === sideId);
  if (!selected?.direct) {
    panel.inert = true;
    return;
  }
  panel.inert = false;
  panel.contentWindow.privateView.sync(
    { ...snapshot, rooms: [selected] },
    sideId,
    toolsOnOpen,
    focus,
  );
  toolsOnOpen = false;
}
function openPrivate(next, tools = false) {
  if (inPanel) return;
  if (sideId !== next) window.study?.cancelDraft();
  sideId = next;
  toolsOnOpen = tools;
  document.body.classList.remove("open");
  document.body.classList.add("withPrivate");
  $("#directPicker").close();
  if (!panel) {
    panel = el("iframe", "");
    panel.id = "privatePanel";
    panel.title = "私聊侧窗";
    panel.onload = () => updatePrivate(true);
    panel.src = "/private-panel";
    document.body.append(panel);
  }
  panel.hidden = false;
  for (const b of document.querySelectorAll("nav button"))
    b.classList.toggle("sideActive", b.dataset.room === next);
  updatePrivate(true);
  if (document.body.classList.contains("withStudy"))
    window.study?.chatControls();
  apartmentSync();
}
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.isComposing || $("dialog[open]")) return;
  if (inPanel) parent.closePrivate();
  else closePrivate();
});
function groupFor(who) {
  const r = current();
  return r && !r.direct && !r.work && r.members.includes(who) ? r.id : "";
}
function privateChat(a, button) {
  const recent = rooms
    .filter(
      (r) =>
        r.direct === a &&
        r.sourceGroup === groupFor(a) &&
        !r.archived &&
        r.members.includes(a),
    )
    .sort((x, y) => y.updated - x.updated)[0];
  if (recent) openPrivate(recent.id);
  else return startDirect(a, button);
}
function privateAvatar(a, icon, label) {
  const b = btn("", (e) => {
    e.stopPropagation();
    return privateChat(a, b);
  });
  b.title = "和 " + label + " 私聊";
  b.setAttribute("aria-label", b.title);
  b.className = "privateAvatar";
  b.append(icon);
  return b;
}
function members(r) {
  const key = r.id + JSON.stringify([r.members, r.profiles, snapshot.versions]);
  if (key === seenKey) return;
  seenKey = key;
  const people = $("#people"),
    mentions = $("#mentions");
  people.replaceChildren(el("small", "本机成员 · 点击私聊"));
  mentions.replaceChildren();
  for (const [a, v] of Object.entries(snapshot.versions)) {
    if (r.direct && a !== r.direct) continue;
    const p = r.profiles[a];
    const icon = portrait(a, p.role);
    const row =
      v && !r.direct ? privateAvatar(a, icon, p.alias) : el("div", "");
    if (!row.childElementCount) row.append(icon);
    row.append(
      el("b", p.alias),
      el(
        "span",
        !v
          ? "未找到"
          : !r.members.includes(a)
            ? "未入群"
            : snapshot.api?.[a]
              ? "API"
              : "已检测",
      ),
    );
    const status = row.querySelector("span");
    status.dataset.memberStatus = a;
    status.dataset.rest = status.textContent;
    if (!v) row.title = a + " · 安装后重启服务";
    people.append(row);
    if (!r.direct && r.members.includes(a)) {
      const b = btn("@" + p.alias, () => mention(a));
      b.dataset.name = a;
      mentions.append(b);
    }
  }
}

const current = () => rooms.find((r) => r.id === id);
function el(tag, txt, cls) {
  const e = document.createElement(tag);
  e.textContent = txt;
  if (cls) e.className = cls;
  return e;
}
function select(next) {
  if (!inPanel && rooms.find((r) => r.id === next)?.direct)
    return openPrivate(next);
  if (!inPanel) closePrivate();
  if (id !== next) {
    if (!inPanel) window.study?.cancelDraft();
    modeKey = "";
    quote = undefined;
    $("#quote").replaceChildren();
    for (const d of document.querySelectorAll("dialog[open]")) d.close();
  }
  if (current()) drafts.set(id, input.value);
  id = next;
  history.replaceState(null, "", "#" + id);
  input.value = drafts.get(id) || "";
  document.body.classList.remove("open");
  render();
  apartmentSync();
  renderPhoto();
  $("nav .active")?.scrollIntoView({ block: "nearest" });
}
async function act(action, more = {}) {
  const r = await fetch("/action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, id, observed: current()?.updated, ...more }),
  });
  if (!r.ok) throw Error(await r.text());
  return (await r.json()).id;
}
window.onunhandledrejection = (e) => alert(e.reason.message);
const events = inPanel ? new EventTarget() : new EventSource("/events");
if (inPanel)
  window.privateView = {
    refreshBookQuote,
    attachPhoto,
    sync(data, next, tools, focus) {
      if (tools) requestedPolicy = next;
      if ($("#usagePanel").open) refreshUsage();
      if (id && id !== next) drafts.set(id, input.value);
      snapshot = data;
      rooms = data.rooms;
      online = true;
      $("#online").textContent = "● 本地已连接";
      if (id !== next) select(next);
      else render();
      if (focus && !$("dialog[open]")) input.focus();
    },
    dismiss() {
      for (const d of document.querySelectorAll("dialog[open]")) d.close();
    },
    draft(key) {
      return hasDraft({ id: key });
    },
    drop(key) {
      drafts.delete(key);
      photoDrafts.delete(key);
      if (id === key) {
        rooms = [];
        snapshot = { ...snapshot, rooms: [] };
        input.value = "";
        id = "";
        feed.replaceChildren();
        for (const d of document.querySelectorAll("dialog[open]")) d.close();
      }
    },
    offline() {
      events.onerror();
    },
    event(kind, data) {
      events.dispatchEvent(new MessageEvent(kind, { data }));
    },
  };
events.addEventListener("stages", (event) => {
  const data = JSON.parse(event.data);
  if (sideId && data.id === sideId)
    panel?.contentWindow?.privateView?.event("stages", event.data);
  const r = rooms.find((room) => room.id === data.id);
  if (!r) return;
  r.stages = data.stages;
  if (id === r.id) statusBar();
});
events.addEventListener("usage", () => {
  if (sideId) panel?.contentWindow?.privateView?.event("usage", "");
  if ($("#usagePanel").open) refreshUsage();
});
events.onerror = () => {
  panel?.contentWindow?.privateView?.offline();
  online = false;
  apartmentSync();
  $("#online").textContent = "重连中";
  $("#send").disabled = true;
};
events.onmessage = (e) => {
  snapshot = JSON.parse(e.data);
  const previous = rooms;
  rooms = snapshot.rooms;
  const live = new Set(rooms.map((r) => r.id));
  for (const old of previous)
    if (old.direct && !live.has(old.id))
      panel?.contentWindow?.privateView?.drop(old.id);
  if (
    sideId &&
    previous.some((r) => r.id === sideId) &&
    (!live.has(sideId) ||
      (previous.some((r) => r.id === sideId && !r.archived) &&
        rooms.some((r) => r.id === sideId && r.archived)))
  )
    closePrivate();
  window.study?.observeReplies();
  updatePrivate();
  for (const key of photoDrafts.keys())
    if (!live.has(key)) photoDrafts.delete(key);
  for (const key of invitations.keys())
    if (!live.has(key)) invitations.delete(key);
  for (const key of drafts.keys()) if (!live.has(key)) drafts.delete(key);
  for (const key of selectedRooms.keys())
    if (!live.has(key)) selectedRooms.delete(key);
  if ($("#usagePanel").open) refreshUsage();
  online = true;
  $("#online").textContent = "● 本地已连接";
  $("#send").disabled = false;
  const visible = new Set(
    rooms.filter((r) => !r.archived && !r.direct).map((r) => r.id),
  );
  const linked = current()?.direct ? id : "";
  if (
    !current() ||
    linked ||
    (current().archived && previous.some((r) => r.id === id && !r.archived))
  ) {
    const index = previous.findIndex((r) => r.id === id);
    const next =
      previous.slice(index + 1).find((r) => visible.has(r.id)) ||
      previous
        .slice(0, index)
        .reverse()
        .find((r) => visible.has(r.id));
    select(next?.id || [...visible][0]);
    if (linked) openPrivate(linked);
  } else {
    render();
    if (manager.open) showHistory();
  }
  apartmentSync(previous);
};
// The room runs in an opaque sandbox. Send only motion cues, never a snapshot or text.
const apartmentButton = $("#apartmentButton"),
  apartmentDock = $("#apartmentDock");
let apartment;
function closeApartment() {
  if (!apartment) return;
  clearTimeout(apartment.timer);
  apartment.port?.close();
  apartment.frame.remove();
  if (apartment.restoreDesk === id) $("#desk").hidden = false;
  apartment = undefined;
  apartmentDock.hidden = true;
  apartmentButton.setAttribute("aria-expanded", "false");
  document.body.classList.remove("withApartment", "open");
}
function apartmentSync(previous = []) {
  if (inPanel) return;
  apartmentButton.hidden = !snapshot?.hasApartment || !!current()?.archived;
  if (!apartment) return;
  const r = current();
  if (!r || r.archived || !snapshot.hasApartment || !$("#desk").hidden)
    return closeApartment();
  const view = rooms.find((room) => room.id === sideId) || r;
  $("#apartmentNote").textContent = view.direct
    ? "正在和 " + view.direct + " 私聊"
    : "戳成员私聊 · 名字跟拍 · 点地面带路";
  const port = apartment.port;
  if (!port) return;
  if (apartment.chatId !== view.id) {
    port.postMessage("reset");
    apartment.chatId = view.id;
  }
  const before = previous.find((room) => room.id === view.id);
  for (const [id, who] of residentNames) {
    const watch =
      online &&
      snapshot.versions[who] &&
      !view.work &&
      view.members.includes(who);
    const cue =
      watch && view.phase === "busy" && view.active.includes(who)
        ? "thinking"
        : "quiet";
    port.postMessage({ id, cue });
    if (!watch || !before || view.posts.length <= before.posts.length) continue;
    const post = view.posts
      .slice(before.posts.length)
      .findLast(
        (p) => p.who === who && !p.manual && p.text.trim() !== "本轮跳过",
      );
    if (post)
      port.postMessage({
        id,
        cue: /[😂🤣！!]|哈哈/.test(post.text)
          ? "cheer"
          : /[?？]/.test(post.text)
            ? "question"
            : "reply",
      });
  }
}
// Match only the named seat. Never infer a private conversation from an alias or a model string.
const residentNames = new Map([
  ["gpt", "Codex"],
  ["gem", "Gemini"],
  ["fish", "DeepSeek"],
  ["grok", "Grok"],
  ["claude", "Claude"],
]);
async function residentChat(seat) {
  const active = apartment,
    who = residentNames.get(seat);
  if (!active || active.opening || !who || $("dialog[open]")) return;
  if (!online || !snapshot?.versions[who]) {
    active.port?.postMessage({ id: seat, cue: "offline" });
    return;
  }
  active.opening = true;
  try {
    if (sideId && rooms.find((r) => r.id === sideId)?.direct === who)
      updatePrivate(true);
    else await privateChat(who, apartmentButton);
  } finally {
    active.opening = false;
    apartmentSync();
  }
}
function openApartment() {
  if (apartment) return closeApartment();
  if (!snapshot?.hasApartment || inPanel || !current()) return;
  const frame = el("iframe", "");

  frame.title = "潮汐公寓 · 五人海景房";
  frame.setAttribute("sandbox", "allow-scripts");
  const notice = $("#apartmentLoad");
  notice.textContent = "正在搬家…";
  notice.hidden = false;
  const active = (apartment = {
    frame,
    restoreDesk: $("#desk").hidden ? null : id,
    opening: false,
  });
  $("#desk").hidden = true;
  const fail = () => {
    notice.hidden = false;
    notice.textContent =
      "公寓加载失败，请检查本地资源和 WebGL。仍可点成员头像私聊。";
  };
  active.timer = setTimeout(fail, 18000);
  frame.onload = () => {
    if (apartment !== active) return;
    const { port1, port2 } = new MessageChannel();
    active.port?.close();
    active.port = port1;
    port1.onmessage = ({ data }) => {
      if (apartment !== active) return;
      if (data === "ready") {
        clearTimeout(active.timer);
        notice.hidden = true;
        apartmentSync();
      } else if (data === "failed") fail();
      else if (notice.hidden && typeof data?.chat === "string")
        void residentChat(data.chat);
    };
    frame.contentWindow.postMessage("pub:room", "*", [port2]);
    apartmentSync();
  };
  frame.src = "/apartment";
  apartmentDock.hidden = false;
  apartmentDock.append(frame);
  apartmentButton.setAttribute("aria-expanded", "true");
  document.body.classList.remove("open");
  document.body.classList.add("withApartment");
  apartmentSync();
}
apartmentButton.onclick = openApartment;

$("#closeApartment").onclick = closeApartment;

const invitations = new Map();
const tableTalk = [
  [
    "半夜的烧烤摊",
    "凌晨两点谁把群名改成了「附近哪家烧烤还开着」？",
    "我说不吃，你们就真只买了四串啊？",
  ],
  [
    "带朋友回家吃饭",
    "我妈让我周末带你们回家吃饭。怎么办？",
    "我爸问你们几个谁最靠谱，我该指谁？",
  ],
  [
    "一夜之间变成小狗",
    "如果我变成一只小狗，你们谁养我？先说好，我要睡床。",
    "咱家小狗突然会说话了，第一句会告谁的状？",
  ],
  [
    "全家福",
    "咱们拍全家福，你们几个怎么站？",
    "给你们每人织件毛衣，都报一下尺寸。",
  ],
  [
    "家族群的红包",
    "咱妈刚发了两百块红包，你们各抢了多少？别串供。",
    "谁把我的压岁钱存成了十年定期？",
  ],
  [
    "冰箱里的最后一口",
    "谁把空奶盒放回冰箱的？我已经倒好麦片了。",
    "我在蛋糕上写了「别吃」，怎么就剩这两个字了？",
  ],
  [
    "偷偷养猫",
    "我捡了只猫，能跟我妈说这是新装的 AI 吗？",
    "猫刚踩了键盘，你们谁看懂了？",
  ],
  [
    "一起去旅行",
    "行李超重了，你们谁先压缩一下自己？",
    "民宿只剩一张床了。谁说自己睡云上就行的？",
  ],
  [
    "全家开店",
    "咱们合伙开家店，谁最容易把自己吃破产？",
    "开张第一天就来了个差评，怎么是自己人写的？",
  ],
  [
    "第一次上幼儿园",
    "幼儿园老师叫家长，今天谁去冒充我爸？",
    "你们几个上幼儿园，谁最晚被接走？",
  ],
  [
    "家务轮班",
    "我洗了碗，你们四个谁负责夸我？",
    "扫地机器人离家出走了，谁去楼下哄一下？",
  ],
  [
    "给家里人过生日",
    "我许的愿是明天不用上班，谁负责实现？",
    "你们四个凑钱给我买了啥？怎么还要我付尾款？",
  ],
];
function topicPeriod(now = new Date()) {
  return Math.floor(
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 259200000,
  );
}
function showIdeas(r, offset = 0) {
  const box = $("#ideas");
  const seats = r.members.filter((a) => snapshot.versions[a]);
  const period = topicPeriod();
  const turn = period + offset;
  const [theme, ...questions] = tableTalk[turn % tableTalk.length];
  const host = seats[turn % seats.length];
  const profile = r.profiles[host];
  const invitation =
    "@" +
    profile.alias +
    " 你先来，围绕「" +
    theme +
    "」给大家出个傻乎乎的问题，一句就好。";
  function draft(text) {
    if (input.value.trim() && !confirm("用这句话替换当前草稿？")) return;
    if (text === invitation) invitations.set(r.id, text);
    input.value = text;
    input.dispatchEvent(new Event("input"));
    input.focus();
  }
  box.dataset.period = String(period);

  const lead = btn("", () => draft(invitation));
  lead.className = "lead";
  lead.append(
    portrait(host, profile.role),
    el("span", "请 " + profile.alias + " 先聊聊「" + theme + "」"),
  );
  const shuffle = btn("换一组", () => showIdeas(r, offset + 1));
  shuffle.className = "shuffle";
  box.replaceChildren(
    lead,
    ...questions.map((q) => btn(q, () => draft(q))),
    shuffle,
  );
}
function refreshIdeas() {
  const box = $("#ideas");
  if (box?.dataset.period && Number(box.dataset.period) !== topicPeriod())
    showIdeas(current());
}
window.addEventListener("focus", refreshIdeas);
setInterval(refreshIdeas, 60000);
let modeKey = "";
function roomTitle(r) {
  if (!r.direct) return r.title;
  const who = r.profiles[r.direct]?.alias || r.direct;
  return "私聊 · " + who + (r.title === "新私聊" ? "" : " · " + r.title);
}
function render() {
  const r = current();
  if (!r) return;
  writing.sync(r);
  $("#labOpen").hidden = !!r.work;
  if (
    $("#lab").open &&
    ($("#lab").dataset.room !== r.id ||
      $("#lab").dataset.version !== String(r.updated))
  )
    $("#lab").close();

  if (modeKey !== r.id + r.free) {
    modeKey = r.id + r.free;
    $("#budget").value =
      r.light && !r.work ? "light" : r.free ? "free" : "group";
    $("#budget").dataset.chat = $("#budget").value;
    hint();
  }
  if (r.direct) hint();
  $("#budget").hidden = !!r.direct;
  $("#modes").hidden = !!r.direct;
  $("#guests").hidden = !!r.direct;
  $("#settings small").textContent = r.direct ? "本次私聊 ›" : "当前群聊 ›";
  input.setAttribute("aria-label", r.direct ? "私聊消息" : "群消息");
  $("#addPhoto").hidden = !!r.work;
  renderRights(r);
  if (!inPanel) members(r);
  workView(r);
  $("#archives").hidden = !rooms.some((room) => room.archived);
  if (!inPanel)
    $("nav").replaceChildren(
      ...rooms
        .filter((room) => !room.archived)
        .map((room) => {
          const b = el(
            "button",
            (room.permissions?.pending
              ? "待授权 · "
              : ["busy", "wait"].includes(room.phase)
                ? "●  "
                : "") + roomTitle(room),
            room === r ? "active" : "",
          );

          b.classList.toggle("pinned", !!room.pinned);
          b.title = room.title + (room.pinned ? " · 已置顶" : "");
          b.dataset.room = room.id;
          b.classList.toggle("sideActive", room.id === sideId);
          b.oncontextmenu = (e) => roomMenu(e, room);
          b.onclick = () => select(room.id);
          return b;
        }),
    );
  $("#title").textContent = (r.archived ? "已归档 · " : "") + roomTitle(r);
  $("#title").oncontextmenu = (e) => roomMenu(e, r);
  if (r.work) $("#docTitle").oncontextmenu = (e) => roomMenu(e, r);
  // Posts are append-only. Rebuild on room or presentation changes.
  const key = JSON.stringify([
    id,
    snapshot.versions,
    r.since,
    !!r.sourceTitle,
    working(r),
    r.members,
    r.profiles,
    r.direct ? r.posts.map((p) => p.activity?.length) : null,
    !!r.work?.blind,
  ]);
  const scroll = $("section");
  const switched = feed.dataset.room !== id;
  const follow =
    switched ||
    (mineIndex < 0 &&
      scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 70) ||
    (rendered < r.posts.length && r.posts.at(-1)?.who === "你");
  if (key !== signature || rendered !== r.posts.length) {
    if (switched || rendered > r.posts.length)
      firstPost = Math.max(0, r.posts.length - 100);
    const from =
      key === signature && rendered && rendered < r.posts.length
        ? rendered
        : firstPost;
    if (from === firstPost) {
      feed.dataset.room = id;
      feed.replaceChildren();
      if (firstPost)
        feed.append(
          btn("加载更早的消息", () =>
            loadEarlier(Math.max(0, firstPost - 100)),
          ),
        );
    }
    signature = key;
    const previousCount = rendered;
    rendered = r.posts.length;
    if (!r.posts.length) {
      feed.append($("template").content.cloneNode(true));
      if (
        !inPanel &&
        rooms.length === 1 &&
        !r.direct &&
        !r.work &&
        !localStorage.getItem("agentPubSetupDone")
      )
        showSetup(r);
      if (r.direct) {
        const title = feed.querySelector("h1");
        title.textContent =
          "和 " + (r.profiles[r.direct]?.alias || r.direct) + " 私聊";
        title.nextElementSibling.textContent =
          r.members.length && snapshot.versions[r.direct]
            ? (r.sourceTitle
                ? "可以接着群里的话聊。私聊不会传回群里。"
                : "只有这位成员回复。") + "消息和工具结果会发送给该模型服务。"
            : "原成员已不可用，历史记录仍可查看。";
        $("#ideas").replaceChildren();
      } else if (!r.members.some((a) => snapshot.versions[a])) {
        const title = feed.querySelector("h1");
        title.textContent = "先请一位 AI 入座吧";
        title.nextElementSibling.textContent =
          "有 API Key 就能直接添加成员。已安装并登录 CLI？退出 Agent Pub 后重新打开即可检测。";
        const ideas = $("#ideas");
        ideas.replaceChildren();
        ideas.append(btn("＋ 添加 API 成员", () => $("#api").click()));
        if (Object.values(snapshot.versions).some(Boolean))
          ideas.append(btn("选择已有成员", settings));
      } else if (!r.work) showIdeas(r);
    }
    for (let index = from; index < r.posts.length; index++) {
      const post = r.posts[index];
      const msg = el("div", "", "msg"),
        body = el("div", "");
      if (post.who === "你") msg.classList.add("mine");
      else if (r.work) msg.classList.add("report");
      else msg.dataset.speaker = post.role || post.who;
      const head = el("b", post.who === "你" ? "我" : post.name || post.who);
      if (post.manual) head.append(el("small", "  · 手动转入"));
      else if (post.name && post.name !== post.who)
        head.append(el("small", "  · " + post.who));
      if (post.role && post.role !== "普通" && post.role !== post.name)
        head.append(el("small", post.role, "badge"));

      head.append(
        el(
          "time",
          new Date(post.time).toLocaleTimeString("zh-CN", {
            hour: "2-digit",
            minute: "2-digit",
          }),
        ),
      );
      body.append(head);
      if (post.quote !== undefined) {
        const q = r.posts[post.quote];
        const excerpt = btn(
          (q.name || q.who) + " · " + shortQuote(q.text),
          () => locateMessage(post.quote),
        );
        excerpt.className = "excerpt";
        excerpt.title = "定位原消息";
        body.append(excerpt);
      }
      if (r.work && post.who !== "你") {
        const content = el("div", "", "text");
        const text = post.text.replace(/^【([^】]+)】\s*/, (_, stage) => {
          head.append(el("small", stage, "badge"));
          return "";
        });
        renderReview(
          content,
          r.work.blind ? text.replace(/^## /gm, "") : text,
          r.work,
        );
        body.append(content);
      } else if (post.who !== "你") {
        const content = el("div", "", "text");
        appendReply(content, post.text);
        body.append(content);
      } else body.append(el("div", post.text, "text"));
      if (post.studyTurn) {
        body.append(foldedQuote(post.article));
      } else if (post.article) {
        const link = btn(
          "查看稿件 · " + post.article.length.toLocaleString() + " 字符",
          () => {
            const preview = link.nextElementSibling;
            preview.hidden = !preview.hidden;
            link.textContent = preview.hidden
              ? "查看稿件 · " + post.article.length.toLocaleString() + " 字符"
              : "收起稿件";
          },
        );
        link.className = "articleLink";
        const preview = el("div", "", "articlePreview");
        preview.hidden = true;
        const edit = btn("用这版继续写", () =>
          window.study.newFrom(post.article, r.id),
        );
        preview.append(edit, el("div", post.article, "text"));
        body.append(link, preview);
      }
      if (post.photo) {
        const img = el("img", "", "postPhoto");
        img.src = "/photos/" + post.photo.key;
        img.alt = "聊天图片，点击查看";
        img.onclick = () => imageView(img.src);
        body.append(
          img,
          el(
            "small",
            post.photo.readers.length
              ? "收图 · " + post.photo.readers.join("、")
              : "图片仅存本机",
          ),
        );
        if (post.photo.ocr) {
          const details = el("details", "");
          details.append(
            el("summary", "识别文字"),
            el("div", post.photo.ocr, "text"),
          );
          body.append(details);
        }
      }
      if (post.activity?.length) {
        const log = el("details", "", "sources");
        log.append(
          el(
            "summary",
            "工具记录 · " +
              post.activity.length +
              " 次 · " +
              post.activity.at(-1).state,
          ),
        );
        for (const row of post.activity)
          log.append(
            el(
              "div",
              row.label +
                " · " +
                row.state +
                " · " +
                (row.ms / 1000).toFixed(1) +
                " 秒（含等待）",
            ),
          );
        body.append(log);
      }
      if (post.writingKey && !post.truncated && post.text !== "本轮跳过") {
        const accept = btn("采纳", () =>
          (inPanel ? parent : window).study?.adopt(post.writingKey, post.who),
        );
        accept.className = "adoptWriting";
        accept.dataset.key = post.writingKey;
        accept.dataset.who = post.who;
        body.append(accept);
      }
      if (post.truncated)
        body.append(el("small", "回复达到长度上限，已保留收到的部分", "badge"));
      if (post.evidence?.used || post.evidence?.failed)
        body.append(sourceList(post.evidence));
      else if (
        post.evidence &&
        (r.direct || (r.work && post.text.startsWith("【独立思考】")))
      )
        body.append(el("small", "未观察到搜索调用", "noLookup"));
      const controls = el("div", "", "messageTools");
      controls.append(
        btn("回复", () => setQuote(index)),
        btn("记住", () => writing.remember(r, post)),
      );
      if (!inPanel && !r.direct)
        controls.append(btn("带回书房", () => window.study.take(post)));
      if (!r.direct && r.members.includes(post.who))
        controls.append(
          btn("@" + r.profiles[post.who].alias, () => mention(post.who)),
        );
      if (post.photo)
        controls.append(
          btn("重新附图", async () => {
            const response = await fetch("/photos/" + post.photo.key);
            if (!response.ok) throw Error("图片已经不可用");
            const file = await response.blob();
            if (id === r.id) await attachPhoto(file, post.photo.ocr);
          }),
        );
      if (!working(r)) body.append(controls);

      const icon = portrait(post.who, post.role || r.profiles[post.who]?.role);
      msg.append(
        !r.direct && snapshot.versions[post.who]
          ? privateAvatar(post.who, icon, post.name || post.who)
          : icon,
        body,
      );
      if (index === r.since && index)
        feed.append(el("small", "从这里开始新记忆", "divider"));
      feed.append(msg);
    }
    if (follow) mineIndex = -1;
    else if (r.posts.length > previousCount)
      $("#latest").textContent = "↓ 新消息";
    updateNavigation();
    if (follow) scroll.scrollTop = scroll.scrollHeight;
    updateLatest();
  }
  if (inPanel) refreshBookQuote();
  else if (document.body.classList.contains("withStudy"))
    window.study?.chatControls();
  statusBar();
  freeze();
}

function showSetup(r) {
  const box = el("div", "", "welcomeSetup");
  box.append(
    el("h2", "先看看谁能来聊天"),
    el(
      "p",
      "启动时已检查本机 CLI。检测到程序不代表已登录，请先在对应工具里登录。勾选这次想邀请的成员：",
    ),
  );
  const choices = el("div", "", "welcomeChoices");
  for (const [name, version] of Object.entries(snapshot.versions)) {
    const row = el("label", "");
    const check = el("input", "");
    check.type = "checkbox";
    check.value = name;
    check.disabled = !version;
    check.checked = !!version && r.members.includes(name);
    const display =
      name === "Grok"
        ? "Grok Build"
        : name === "Gemini"
          ? "Gemini（Antigravity CLI）"
          : name;
    row.append(
      check,
      el("b", display),
      el(
        "small",
        version
          ? snapshot.api?.[name]
            ? "API 已配置"
            : "已检测到 CLI"
          : "未检测到 CLI",
      ),
    );
    choices.append(row);
  }
  const actions = el("div", "", "welcomeActions");
  const start = btn("确认成员", async () => {
    const selected = [...choices.querySelectorAll("input:checked")].map(
      (input) => input.value,
    );
    if (!selected.length)
      return alert("请先选择至少一位成员，或添加 API 成员。");
    start.disabled = true;
    try {
      await act("configure", {
        members: selected,
        profiles: r.profiles,
        memory: r.memory,
        asDefault: false,
      });
      localStorage.setItem("agentPubSetupDone", "1");
      feed.querySelector(".welcomeSetup")?.remove();
    } finally {
      start.disabled = false;
    }
  });
  actions.append(
    start,
    btn("＋ 添加 API 成员", () => $("#api").click()),
    btn("稍后设置", () => {
      localStorage.setItem("agentPubSetupDone", "1");
      box.remove();
    }),
  );
  box.append(
    choices,
    el(
      "p",
      "没安装？可以先添加 API 成员；安装 CLI 后退出并重开 Agent Pub 再检测。之后也可在设置 → 成员与人设中调整。",
    ),
    actions,
  );
  feed.prepend(box);
}
function loadEarlier(start) {
  const scroll = $("section"),
    top = scroll.scrollTop,
    height = scroll.scrollHeight;
  const previous = mineIndex;
  firstPost = start;
  signature = "";
  render();
  scroll.scrollTop = top + scroll.scrollHeight - height;
  mineIndex = previous;
  updateNavigation();
  updateLatest();
}
function freeze() {
  if (
    !current()?.direct &&
    !current()?.posts.findLast((p) => p.who === "你")?.studyTurn &&
    (input.value.trim() || photoDrafts.has(id)) &&
    (current()?.phase === "wait" ||
      ((current()?.free || current()?.group) && current()?.phase === "busy")) &&
    !freezing
  ) {
    freezing = true;
    act("freeze").finally(() => (freezing = false));
  }
}
function statusBar() {
  const r = current();
  if (!r) return;
  const { phase, left, until, note } = r;
  const stages = r.stages || {};
  for (const timer of document.querySelectorAll("[data-stage-start]"))
    timer.textContent = seconds(Date.now() - Number(timer.dataset.stageStart));
  for (const field of document.querySelectorAll("[data-member-status]")) {
    const who = field.dataset.memberStatus;
    const value =
      working(r) && phase === "busy" && r.active.includes(who)
        ? "工作中"
        : stages[who];
    field.textContent = value || field.dataset.rest;
    field.classList.toggle("live", !!value);
  }
  const groups = new Map();
  for (const [who, stage] of Object.entries(stages)) {
    if (!groups.has(stage)) groups.set(stage, []);
    groups.get(stage).push(r.profiles[who]?.alias || who);
  }
  const activities = [...groups]
    .map(([stage, names]) => names.join("、") + " " + stage)
    .join(" · ");
  const next = r.profiles[r.next]?.alias || r.next;
  const label =
    working(r) && phase === "busy"
      ? r.work.stage +
        " · " +
        r.active.map((a) => r.profiles[a]?.alias || a).join("、") +
        (r.work.mode === "edit" && r.work.stageStarted && r.active.length
          ? " · " + seconds(Date.now() - r.work.stageStarted)
          : "")
      : phase === "busy"
        ? (activities || next + " 正在思考") + "…"
        : phase === "wait"
          ? r.burst
            ? next + " 正在输入…"
            : next +
              " 将在 " +
              Math.max(0, Math.ceil((until - Date.now()) / 1000)) +
              " 秒后发言"
          : phase === "idle" &&
              r.work?.finalVersion &&
              r.work.finalVersion === r.work.versions.length &&
              note.includes("请作者")
            ? "已定稿 · V" + r.work.finalVersion
            : note;
  if (state.dataset.key === r.id + phase + r.updated) {
    state.firstChild.textContent = label;
    return;
  }
  state.dataset.key = r.id + phase + r.updated;
  state.replaceChildren(el("span", label));
  if (left && !r.burst)
    state.append(el("small", (r.free ? "最多 " : "剩余 ") + left + " 次"));
  function control(text, action) {
    const b = el("button", text);
    b.onclick = () => act(action);
    state.append(b);
  }
  if (!r.direct && (phase === "busy" || phase === "wait"))
    control("暂停", "pause");
  if (phase === "wait" || phase === "paused")
    control(phase === "wait" ? "立即发言" : "继续", "continue");
  if (left && r.members.length > 1)
    control(r.free || r.group ? "跳过 " + next : "跳过", "skip");
  if (left || working(r)) control("结束", "stop");
  if (
    phase === "idle" &&
    r.work?.mode === "edit" &&
    r.work.status === "stopped"
  )
    state.append(btn("重新改稿", () => openBrief("edit", { restart: true })));
}
setInterval(() => {
  if (["wait", "busy"].includes(current()?.phase)) statusBar();
}, 1000);
// Some IMEs dispatch compositionend before the Enter keydown (notably Safari).
let composing = false,
  justCommitted = -Infinity;
const chatWeb = $("#chatWeb");
chatWeb.checked = localStorage.getItem("pub.chatWeb") !== "off";
const lookupKey = () =>
  current()?.direct ? "pub.search." + id : "pub.chatWeb";
function networkHint() {
  $("#networkHint").textContent =
    $("#chatLookup").hidden || $("#budget").value === "light"
      ? ""
      : chatWeb.checked
        ? " · 按需联网"
        : " · 搜索已关";
}
chatWeb.onchange = () => {
  localStorage.setItem(lookupKey(), chatWeb.checked ? "auto" : "off");
  networkHint();
};
window.addEventListener("storage", (e) => {
  if (current() && (e.key === lookupKey() || e.key === "pub.chatWeb")) {
    renderRights(current());
    networkHint();
  }
});
let strict = localStorage.getItem("pub.shortcut") === "modifier";
function showShortcut() {
  $("#sendShortcut").value = strict ? "modifier" : "enter";
}
showShortcut();
window.addEventListener("storage", (e) => {
  if (e.key === "pub.shortcut") {
    strict = e.newValue === "modifier";
    showShortcut();
  }
});
const preferences = $("#preferencesPanel");
$("#preferences").onclick = () => {
  if (!current()) return;
  $("#preferencesTitle").textContent = inPanel
    ? "私聊设置 · " + current().direct
    : "设置";
  $("#chooseGemini").hidden = !snapshot.versions.Gemini;
  preferences.showModal();
  renderRights(current());
};
const geminiPanel = $("#geminiPanel");
$("#chooseGemini").onclick = () => {
  const rows = $("#geminiRows");
  rows.replaceChildren();
  for (const [key, label] of Object.entries({
    chat: "普通群聊与私聊",
    photo: "看图聊天",
    tools: "启用工具的私聊",
    edit: "读稿与协作改稿",
    round: "圆桌讨论",
    solutions: "找方案",
    blind: "独立终审",
  })) {
    const row = el("label", label),
      picker = el("select", "");
    picker.name = key;
    for (const model of snapshot.modelOptions) {
      const display = model
        .replace(/^gemini-helium-/, "Helium · ")
        .replace(/^gemini-4-neon-/, "Neon · ")
        .replace(
          /· (low|medium|high|xhigh)$/,
          (_, level) =>
            "· " +
            { low: "Low", medium: "Medium", high: "High", xhigh: "XHigh" }[
              level
            ],
        );
      picker.add(new Option(display, model));
    }
    picker.value = snapshot.geminiModels[key];
    row.append(picker);
    rows.append(row);
  }
  preferences.close();
  geminiPanel.showModal();
};
$("#saveGemini").onclick = async () => {
  const models = Object.fromEntries(
    [...geminiPanel.querySelectorAll("select")].map((s) => [s.name, s.value]),
  );
  $("#saveGemini").disabled = true;
  try {
    await manageApi({ action: "geminiModels", models });
    geminiPanel.close();
  } finally {
    $("#saveGemini").disabled = false;
  }
};
for (const link of preferences.querySelectorAll("[data-open]"))
  link.onclick = () => {
    preferences.close();
    $("#" + link.dataset.open).click();
  };
$("#privateTools").onclick = () => {
  preferences.close();
  if (current().direct) openRights();
  else pickDirect(true);
};
function setShortcut(modifier) {
  strict = modifier;
  localStorage.setItem("pub.shortcut", strict ? "modifier" : "enter");
  showShortcut();
}
$("#sendShortcut").onchange = (e) => setShortcut(e.target.value === "modifier");
let preparingRoom,
  preparedRoom,
  preparedAt = 0;
function prepareText() {
  const room = id;
  if (
    !room ||
    preparingRoom === room ||
    (preparedRoom === room && performance.now() - preparedAt < 30000)
  )
    return;
  preparingRoom = room;
  setTimeout(() => {
    if (preparingRoom !== room) return;
    preparingRoom = undefined;
    const r = current(),
      mode = $("#budget").value;
    if (
      id !== room ||
      !online ||
      document.hidden ||
      !r ||
      r.phase !== "idle" ||
      r.work ||
      r.sourceGroup ||
      input.disabled ||
      !input.value.trim() ||
      photoDrafts.has(room) ||
      studyHost()?.hasRequest(document, room) ||
      mode === "0" ||
      mode === "light"
    )
      return;
    const web = mode !== "free" && !$("#chatLookup").hidden && chatWeb.checked;
    const targets = r.members.filter((a) =>
      input.value.includes("@" + r.profiles[a].alias),
    );
    const members = (targets.length ? targets : r.members).filter(
      (a) =>
        ["Grok", "Codex", "Gemini"].includes(a) &&
        !(web && snapshot.research[a]),
    );
    if (!members.length) return;
    preparedRoom = room;
    preparedAt = performance.now();
    // No draft content crosses the boundary.
    act("prepareText", { members }).catch(() => {});
  }, 250);
}
input.oninput = () => {
  prepareText();
  writing.recall();
  freeze();
  photoHint();
};
input.addEventListener("compositionstart", () => {
  composing = true;
});
input.addEventListener("compositionend", () => {
  composing = false;
  justCommitted = performance.now();
});
input.addEventListener("keyup", (e) => {
  if (e.key === "Enter" || e.code === "Enter") justCommitted = -Infinity;
});
input.onkeydown = (e) => {
  if (e.key !== "Enter" || e.isComposing || composing || e.keyCode === 229)
    return;
  if (e.repeat || performance.now() - justCommitted < 180) {
    e.preventDefault();
    return;
  }
  if (
    e.shiftKey ||
    (!(e.metaKey || e.ctrlKey) &&
      (strict || matchMedia("(pointer: coarse)").matches))
  )
    return;
  e.preventDefault();
  $("form").requestSubmit();
};
function hint() {
  if (current()?.direct) {
    const r = current();
    const source = r.sourceTitle;
    $("#hint").textContent =
      "仅发给 " +
      r.direct +
      (source
        ? " · 带上群聊「" +
          (source.length > 12 ? source.slice(0, 12) + "…" : source) +
          "」近况"
        : " · 独立私聊");
    $("#hint").title = source
      ? "每次发送时附上「" + source + "」最近的群聊文字。私聊不会传回群里。"
      : "不附带群聊记录";
    return;
  }
  if (working(current())) {
    $("#hint").textContent = current().work.blind
      ? "独立终审期间不接受补充要求"
      : current().work.mode === "edit"
        ? current().work.versions.length
          ? "查看和下载不影响改稿进度"
          : "合稿完成后即可下载，审稿意见收齐后一起显示"
        : "发送补充要求会重跑当前阶段";
    return;
  }
  const value = $("#budget").value;
  const r = current();
  if (
    value !== "0" &&
    r?.work?.mode === "edit" &&
    !r.since &&
    r.members.every((a) => r.work.seats.some((s) => s.who === a))
  ) {
    $("#hint").textContent =
      "追问附上任务版本。手改的文稿需点「发群里听意见」。";
    return;
  }
  $("#hint").textContent =
    value === "light"
      ? "1 位回复 · 仅带近期约 2,000 字符 · 不联网搜索"
      : value === "free"
        ? "同时思考，谁快谁发，最多调用 6 次"
        : value === "group"
          ? "全群最多 " +
            (r?.members.length ?? 0) +
            " 次调用 · @ 或引用只请对应成员"
          : value === "0"
            ? "本次不调用模型"
            : value === "1"
              ? "本次只请一位成员回复"
              : "本次最多 " + value + " 条回复";
}
$("#budget").onchange = () => {
  const menu = $("#budget"),
    choice = menu.value;
  if (["round", "solutions"].includes(choice)) {
    menu.value = menu.dataset.chat || "group";
    openBrief(choice);
    return;
  }
  menu.dataset.chat = choice;
  networkHint();
  hint();
  photoHint();
};
function studyHost() {
  return (inPanel ? parent : window).study;
}
function refreshBookQuote() {
  studyHost()?.refreshComposer(document, id);
}
$("#bookQuote").onclick = () => studyHost()?.compose("聊聊", true);
$("#bookPlus").onclick = $("#bookMaterial").onclick = () =>
  studyHost()?.extras();
$("#cancelBookAsk").onclick = () => studyHost()?.cancelDraft();
$("form").onsubmit = async (e) => {
  e.preventDefault();
  if (composing || $("#send").disabled) return;
  const d = photoDrafts.get(id);
  if (d?.loading) {
    $("#photoHint").textContent = "正在压缩图片，请稍后发送";
    return;
  }
  if (d?.recognizing && !readersFor(d).length && $("#budget").value !== "0") {
    $("#photoHint").textContent = "本轮只发文字，识别完成后请检查并发送";
    return;
  }
  const draft = input.value.trim();
  if (studyHost()?.hasRequest(document, id)) {
    if (!online || input.disabled) return;
    if (d || quote !== undefined)
      return alert("请先移除聊天中的附图或消息引用，再提交写作请求");
    if (!draft) return input.focus();
    input.disabled = true;
    try {
      await studyHost().submitWriting(document, id, draft);
    } finally {
      input.disabled = false;
      writing.recall();
      input.focus();
    }
    return;
  }
  const text = draft || (d ? "看看这张图" : "");
  const photo = d
    ? {
        data: d.hd ? d.full : d.data,
        ocr: d.ocr.trim(),
        readers: readersFor(d),
      }
    : undefined;
  if (!text || !online || input.disabled) return;
  const target = id;
  const mode = $("#budget").value;
  input.disabled = true;
  input.value = "";
  photoDrafts.delete(target);
  renderPhoto();
  try {
    await act("send", {
      photo,
      text,
      opening: mode === "free" && text === invitations.get(target),
      web: !$("#chatLookup").hidden && chatWeb.checked,
      budget: ["free", "group", "light"].includes(mode) ? mode : Number(mode),
      quote,
    });
    invitations.delete(target);
    if (id === target) {
      setQuote();
      $("#budget").value =
        mode === "light"
          ? "light"
          : mode === "free" || (mode === "0" && current()?.free)
            ? "free"
            : "group";
      $("#budget").dataset.chat = $("#budget").value;
      hint();
    }
  } catch (err) {
    if (d && rooms.some((r) => r.id === target)) {
      photoDrafts.set(target, d);
      renderPhoto();
    }
    if (id === target) input.value = text;
    else drafts.set(target, text);
    throw err;
  } finally {
    input.disabled = false;
    writing.recall();
    networkHint();
    input.focus();
  }
};
const policyLabels = {
  list: "列出目录",
  read: "读取文本",
  edit: "修改或新建文本",
  page: "读取公开 HTTPS 网页",
  command: "执行命令",
  mcp: "本机 MCP · stdio",
};
let chooseFolder = false;
let requestedPolicy;
function renderRights(r) {
  const policy = r.permissions,
    pending = policy?.pending;
  chatWeb.checked =
    (localStorage.getItem(lookupKey()) ??
      localStorage.getItem("pub.chatWeb")) !== "off";
  $("#chatLookup span").textContent = r.direct
    ? "本次私聊按需联网"
    : "群聊按需联网";
  $("#chatLookup").title = r.direct
    ? "只影响这次私聊。按需搜索公开网页，可能额外计费。"
    : "自由群聊每轮最多请一位成员查资料。所有群聊共用此开关，搜索可能额外计费。";
  if (preferences.open) {
    const tools = $("#privateTools");
    const disabled =
      !snapshot.local || (r.direct && (!policy || r.phase !== "idle"));
    tools.disabled = !!disabled;
    tools.querySelector("small").textContent = !snapshot.local
      ? "仅 Mac 安装版"
      : !r.direct
        ? "新建私聊后设置 ›"
        : !policy
          ? "不可用"
          : disabled
            ? "本轮结束后设置"
            : Object.keys(policy.rules).length
              ? "已启用 " + Object.keys(policy.rules).length + " 项 ›"
              : "本次私聊 ›";
  }
  if (requestedPolicy === r.id) {
    requestedPolicy = undefined;
    if (policy && r.phase === "idle") openRights();
  }
  $("#approval").hidden = !pending;
  $("#approval b").textContent = pending
    ? r.direct + " 请求" + pending.label
    : "";
  if ($("#request").open && $("#request").dataset.key !== pending?.key)
    $("#request").close();
  $("#send").disabled =
    !online ||
    !!pending ||
    !!(r.direct && (!r.members.length || !snapshot.versions[r.direct]));
}
function openRights() {
  const r = current(),
    p = r.permissions;
  chooseFolder = false;
  $("#policyInfo").textContent =
    "仅限 " +
    r.direct +
    " 的本次私聊，退出应用后项目权限自动失效。联网搜索在设置中单独控制。";
  $("#folder").textContent = p.folder || "未授权目录";
  $("#ruleList").replaceChildren();
  for (const [key, label] of Object.entries(policyLabels)) {
    const row = el("label", label),
      s = el("select", "");
    s.dataset.rule = key;
    s.add(new Option("禁用", "deny"));
    s.add(new Option("每次询问", "ask"));
    if (key === "read" || key === "list")
      s.add(new Option("本次私聊允许", "allow"));
    s.value = p.rules[key] || "deny";
    if (key === "mcp") {
      s.onchange = () => ($("#mcpServer").hidden = s.value === "deny");
      s.onchange();
    }
    row.append(s);
    $("#ruleList").append(row);
  }
  $("#mcpArgs").value = p.mcp.length ? JSON.stringify(p.mcp) : "";
  $("#permissions").showModal();
}
$("#chooseRoot").onclick = () => {
  chooseFolder = true;
  $("#folder").textContent = "保存时选择项目目录";
};
$("#revoke").onclick = async () => {
  await act("permissions", { rules: {} });
  $("#permissions").close();
};
$("#saveRules").onclick = async () => {
  const rules = Object.fromEntries(
    [...document.querySelectorAll("[data-rule]")]
      .filter((s) => s.value !== "deny")
      .map((s) => [s.dataset.rule, s.value]),
  );
  let mcp;
  if (rules.mcp) {
    try {
      mcp = JSON.parse($("#mcpArgs").value);
      if (!Array.isArray(mcp) || !mcp.length) throw Error();
    } catch {
      return alert("请填写 MCP 启动参数数组");
    }
  }
  const project = Object.keys(rules).some((k) => k !== "page");
  $("#saveRules").disabled = true;
  try {
    await act("permissions", {
      rules,
      mcp,
      choose: project && (chooseFolder || !current().permissions.folder),
    });
    $("#permissions").close();
  } finally {
    $("#saveRules").disabled = false;
  }
};
$("#reviewAction").onclick = () => {
  const r = current(),
    req = r.permissions.pending;
  if (!req) return;
  $("#request h3").textContent = r.direct + " · " + req.label;
  $("#request").dataset.key = req.key;
  $("#actionDetail").textContent = req.detail.replace(
    /[\p{Cf}]/gu,
    (c) => "\\u" + c.codePointAt(0).toString(16),
  );
  const changes = $("#changes");
  changes.replaceChildren();
  if (req.before !== undefined) {
    const pair = highlightPair(req.before, req.after);
    changes.append(
      el("small", "修改前"),
      pair[0],
      el("small", "修改后"),
      pair[1],
    );
  }
  $("#request").showModal();
  $("#denyAction").focus();
};
for (const [selector, yes] of [
  ["#denyAction", false],
  ["#acceptAction", true],
])
  $(selector).onclick = async () => {
    const key = $("#request").dataset.key;
    $("#request").close();
    await act("approve", { key, yes });
  };
async function startDirect(who, button, tools = false) {
  button.disabled = true;
  try {
    const linkGroup =
      !!groupFor(who) && (!$("#directPicker").open || $("#linkGroup").checked);
    const from = id;
    const room = await act("direct", { text: who, linkGroup });
    if (id === from) openPrivate(room, tools);
  } finally {
    button.disabled = false;
  }
}
$("#direct").onclick = () => {
  $("#tools").close();
  pickDirect();
};
function pickDirect(tools = false) {
  $("#directPicker h3").textContent = tools
    ? "选一位成员，新建私聊并设置权限"
    : "新建私聊";
  $("#linkGroup").checked = !current().work;
  $("#linkGroup").parentElement.hidden = !!current().work;
  const list = $("#directList");
  list.replaceChildren();
  for (const [who, version] of Object.entries(snapshot.versions)) {
    const p = current().profiles[who];
    const b = btn("", () => startDirect(who, b, tools));
    b.dataset.who = who;
    b.disabled = !version;
    b.append(
      portrait(who, p.role),
      el("b", p.alias),
      el(
        "small",
        !version
          ? "未连接"
          : [
              who,
              snapshot.vision.includes(who) ? "看图" : "",
              snapshot.research[who] ? "联网" : "",
            ]
              .filter(Boolean)
              .join(" · "),
      ),
    );
    list.append(b);
  }
  $("#directPicker").showModal();
}
$("#new").onclick = async () => select(await act("new"));
$("#menu").onclick = () => document.body.classList.toggle("open");
const manager = $("#historyManager"),
  searchHistory = $("#historySearch"),
  allHistory = $("#historyAll"),
  historyRows = $("#historyRows");
const selectedRooms = new Map();
const hasDraft = (r) =>
  (r.direct && !inPanel && panel?.contentWindow?.privateView?.draft(r.id)) ||
  photoDrafts.has(r.id) ||
  !!(r.id === id ? input.value : drafts.get(r.id))?.trim();
const lockedRoom = (r) => r.phase !== "idle" || working(r);
const historyDate = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
function updateSelection() {
  const checks = [...historyRows.querySelectorAll("input:enabled")];
  allHistory.disabled = !checks.length;
  allHistory.checked = !!checks.length && checks.every((c) => c.checked);
  allHistory.indeterminate = !!selectedRooms.size && !allHistory.checked;
  $("#historySelected").textContent = "已选 " + selectedRooms.size + " 项";
  $("#historyDelete").disabled = !selectedRooms.size;
  $("#historyArchive").disabled = !selectedRooms.size;
}
function showHistory() {
  const query = searchHistory.value.trim().toLowerCase();
  const rows = [];
  const archived = $("#historyScope").value === "archived";
  $("#historyArchive").textContent = archived ? "恢复" : "归档";
  let changed = false,
    locked = false;
  for (const r of rooms) {
    if (
      selectedRooms.has(r.id) &&
      (selectedRooms.get(r.id) !== r.updated || lockedRoom(r))
    ) {
      selectedRooms.delete(r.id);
      changed = true;
    }
    if (!!r.archived !== archived) continue;
    const match =
      query && !roomTitle(r).toLowerCase().includes(query)
        ? r.posts.find((p) => p.text.toLowerCase().includes(query))
        : r.posts.at(-1);
    if (query && !match && !roomTitle(r).toLowerCase().includes(query))
      continue;
    const row = el("div", "", "historyRow"),
      label = el("label", ""),
      check = el("input", "");
    check.type = "checkbox";
    check.value = r.id;
    check.dataset.updated = r.updated;
    check.disabled = lockedRoom(r);
    locked ||= check.disabled;
    check.checked = selectedRooms.has(r.id);
    check.onchange = () => {
      if (check.checked) selectedRooms.set(r.id, r.updated);
      else selectedRooms.delete(r.id);
      updateSelection();
    };
    const info = el("div", "");
    info.append(
      el("b", roomTitle(r)),
      el(
        "small",
        [
          r.id === id ? "当前" : "",
          hasDraft(r) ? "有草稿" : "",
          check.disabled ? "未结束" : "",
          historyDate.format(r.updated),
          r.posts.length + " 条消息",
        ]
          .filter(Boolean)
          .join(" · "),
      ),
    );
    if (match) {
      const pos = query
        ? Math.max(0, match.text.toLowerCase().indexOf(query) - 12)
        : 0;
      info.append(
        el("span", (pos ? "…" : "") + match.text.slice(pos, pos + 100)),
      );
    }
    label.append(check, info);
    row.append(
      label,
      btn("打开", () => {
        manager.close();
        select(r.id);
      }),
    );
    if (!archived)
      row.insertBefore(
        btn(r.pinned ? "取消置顶" : "置顶", () => togglePin(r)),
        row.lastChild,
      );
    rows.push(row);
  }
  historyRows.replaceChildren(
    ...(rows.length ? rows : [el("p", "没有匹配的讨论")]),
  );
  $("#historyCount").textContent = rows.length + " 个话题";
  $("#historyTip").textContent = [
    changed ? "已取消选择有变化的话题。" : "",
    locked ? "请先结束进行中或已暂停的讨论。" : "",
  ].join("");
  updateSelection();
}
$("#manage").onclick = () => openHistory(false);
$("#archives").onclick = () => openHistory(true);
function openHistory(archived) {
  $("#historyScope").value = archived ? "archived" : "active";
  searchHistory.value = "";
  selectedRooms.clear();
  showHistory();
  manager.showModal();
  historyRows.scrollTop = 0;
}
manager.onclose = () => {
  selectedRooms.clear();
  historyRows.replaceChildren();
  searchHistory.value = "";
};
$("#historyScope").onchange = searchHistory.oninput = () => {
  selectedRooms.clear();
  showHistory();
  historyRows.scrollTop = 0;
};
allHistory.onchange = () => {
  const checked = allHistory.checked;
  selectedRooms.clear();
  for (const c of historyRows.querySelectorAll("input:enabled")) {
    c.checked = checked;
    if (checked) selectedRooms.set(c.value, Number(c.dataset.updated));
  }
  updateSelection();
};
function confirmRemoval(list) {
  const titles = list
    .slice(0, 5)
    .map((r) => "「" + r.title + "」")
    .join("\n");
  const count = list.filter(hasDraft).length;
  return confirm(
    [
      "永久删除 " + list.length + " 个话题？",
      titles,
      list.length > 5 ? "另有 " + (list.length - 5) + " 个话题" : "",
      count ? "其中 " + count + " 个话题有未发送的草稿，也会丢失。" : "",
      "书房里的文章会保留。",
      "本地记录和对应的 Token 统计将一起删除，无法撤销。独立终审副本、CLI 和服务商记录不受影响。",
    ]
      .filter(Boolean)
      .join("\n"),
  );
}
async function togglePin(r) {
  await act(r.pinned ? "unpinRoom" : "pinRoom", {
    id: r.id,
    observed: r.updated,
  });
}
$("#pinRoom").onclick = async () => {
  await togglePin(current());
  $("#tools").close();
  $("nav .active")?.scrollIntoView({ block: "nearest" });
};
$("#archiveRoom").onclick = async () => {
  const r = current();
  await act(r.archived ? "restore" : "archive", {
    items: [{ id: r.id, updated: r.updated }],
  });
  $("#tools").close();
};
$("#historyArchive").onclick = async () => {
  if (!selectedRooms.size) return;
  const items = Array.from(selectedRooms, ([id, updated]) => ({ id, updated }));
  await act($("#historyScope").value === "archived" ? "restore" : "archive", {
    items,
  });
  manager.close();
};
$("#historyDelete").onclick = async () => {
  const items = Array.from(selectedRooms, ([id, updated]) => ({ id, updated }));
  if (
    !items.length ||
    !confirmRemoval(rooms.filter((r) => selectedRooms.has(r.id)))
  )
    return;
  $("#historyDelete").disabled = true;
  try {
    await act("deleteMany", { items });
    manager.close();
  } catch (error) {
    selectedRooms.clear();
    showHistory();
    alert(error.message);
  }
};
$("#delete").onclick = async () => {
  if (confirmRemoval([current()])) {
    await act("delete");
    $("#tools").close();
  }
};
$("#export").onclick = () => exportRoom(current());
function exportRoom(room) {
  const link = el("a", "");
  link.download = "agent-pub-" + room.id + ".txt";
  link.href = URL.createObjectURL(
    new Blob(
      [
        room.posts
          .map(
            (p) =>
              (p.name || p.who) +
              (p.manual ? "（手动转入）" : "") +
              " · " +
              new Date(p.time).toLocaleString() +
              "\n" +
              p.text +
              (p.evidence?.used ? "\n" + sourceText(p.evidence) : ""),
          )
          .join("\n\n"),
      ],
      { type: "text/plain" },
    ),
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function settings() {
  const r = current(),
    cards = $("#cards");
  editVersion = r.updated;
  $("#panel h3").textContent = r.direct ? "私聊人设与记忆" : "成员与人设";
  $("#panel .default").hidden = !!r.direct;
  $("#memoryLabel").textContent = r.direct
    ? "私聊记忆 · 仅此对话"
    : "群记忆 · 仅本话题共享";
  $("#panel p").textContent = r.direct
    ? "固定由这位成员回复。保存会结束当前任务并重新读取近期消息。"
    : "保存会结束本轮，按新设定重新读取近期发言。每次发言都会带上人设和群记忆。仅勾选的成员参与接力。";
  cards.replaceChildren();
  for (const [a, v] of Object.entries(snapshot.versions)) {
    const p = r.profiles[a];
    const card = el("details", "");
    card.dataset.member = a;
    const head = el("summary", "");
    const avatar = portrait(a, p.role);
    const check = el("input", "");
    check.type = "checkbox";
    check.checked = r.members.includes(a) && !!v;
    check.disabled = !v || !!r.direct;
    card.hidden = !!r.direct && r.direct !== a;
    if (r.direct === a) card.open = true;
    check.setAttribute("aria-label", "邀请 " + a);
    const status = el(
      "small",
      v
        ? (snapshot.api?.[a] ? "API" : "已检测") + " · " + p.role
        : "找不到 " + { Gemini: "agy", Grok: "grok", Codex: "codex" }[a],
    );
    status.title = v || "安装并登录后重启聊天室";
    head.append(
      check,
      avatar,
      el("b", a === "Grok" ? "Grok Build" : a),
      status,
    );
    const name = el("input", "");
    name.value = p.alias;
    name.maxLength = 14;
    name.setAttribute("aria-label", "群昵称");
    const role = el("select", "");
    role.setAttribute("aria-label", "AI 娘人设");
    for (const key of Object.keys(snapshot.presets))
      role.add(new Option(key, key, false, key === p.role));
    const desc = el("p", snapshot.presets[p.role]);
    const preview = el("div", "", "voiceSample");
    const cue = el("small", ""),
      reply = el("div", "");
    let sample = 0;
    function showSample() {
      const examples = snapshot.voices?.[role.value];
      preview.hidden = !examples?.length;
      if (preview.hidden) return;
      const [line, answer] = examples[sample % examples.length];
      cue.textContent = "群友说　" + line;
      reply.textContent = answer;
    }
    preview.append(
      btn("换一句", () => {
        sample++;
        showSample();
      }),
      cue,
      reply,
    );
    showSample();
    role.onchange = () => {
      desc.textContent = snapshot.presets[role.value];
      head.children[1].replaceWith(portrait(a, role.value));
      status.textContent = role.value;
      sample = 0;
      showSample();
    };
    const style = el("textarea", "");
    style.value = p.style;
    style.placeholder = "自定义风格，例如用四川话，偶尔吐槽，别用表情。";
    style.rows = 2;
    style.maxLength = 360;
    const limit = el("select", "");
    limit.setAttribute("aria-label", "建议字数");
    limit.add(new Option("自然长短", "0", false, p.limit === 0));
    for (const n of [40, 100, 220, 500])
      limit.add(new Option(n + " 字内", n, false, p.limit === n));
    const line = el("div", "", "fields");
    line.append(name, role, limit);
    const talk = el("input", "");
    talk.type = "range";
    talk.value = String(p.talk ?? 60);
    const label = el("label", "", "talk");
    const value = el("span", "");
    talk.oninput = () =>
      (value.textContent = talk.value === "0" ? "仅点名" : talk.value);
    talk.dispatchEvent(new Event("input"));
    label.append("自由群聊 · 话痨度", talk, value);
    label.hidden = !!r.direct;
    card.append(head, line, desc, preview, style, label);
    cards.append(card);
  }
  $("#asDefault").checked = false;
  $("#memory").value = r.memory;
  $("#panel").showModal();
}
$("#settings").onclick = () => {
  preferences.close();
  settings();
};
$("#chatSettings").onclick = () => $("#preferences").click();
$("#apply").onclick = async () => {
  const members = [],
    profiles = {};
  for (const c of document.querySelectorAll("#cards details")) {
    const a = c.dataset.member;
    if (c.querySelector("input").checked) members.push(a);
    const [role, limit] = c.querySelectorAll("select");
    profiles[a] = {
      alias: c.querySelector(".fields input").value.trim(),
      style: c.querySelector("textarea").value,
      role: role.value,
      limit: Number(limit.value),
      talk: Number(c.querySelector(".talk input").value),
    };
  }
  if (!members.length) return alert("请至少选一位已安装的成员");
  await act("configure", {
    observed: editVersion,
    members,
    profiles,
    memory: $("#memory").value,
    asDefault: $("#asDefault").checked,
  });
  $("#panel").close();
};
$("#forget").onclick = async () => {
  if (
    !confirm(
      current().direct
        ? "清空私聊记忆，结束当前任务并开始新会话？旧消息仍会保留。"
        : "清空群记忆，结束接力，之后从空白会话开始？旧消息及厂商记录会保留。",
    )
  )
    return;
  await act("forget");
  $("#panel").close();
};
$("#summary").onclick = () => {
  if (input.value.trim() && !confirm("替换正在编辑的草稿？")) return;
  input.value = "请总结当前话题，分别列出共识、分歧和待办。没提到的不要编造。";
  $("#budget").value = $("#budget").dataset.chat = "1";
  hint();
  freeze();
  input.focus();
};
$("#more").onclick = () => {
  const r = current();
  $("#pinRoom").hidden = !!r.archived;
  $("#pinRoom").textContent = r.pinned ? "取消置顶" : "置顶";
  $("#archiveRoom").textContent = r.archived ? "恢复" : "归档";
  $("#archiveRoom").disabled = lockedRoom(r);
  $("#archiveRoom").title = lockedRoom(r) ? "先结束讨论再归档" : "";
  $("#invitation").hidden = true;
  $("#answer").value = "";
  $("#tools").showModal();
};
const menu = $("#roomMenu");
let renameId;
function renameRoom(r) {
  renameId = r.id;
  $("#roomName").value = r.title;
  $("#renameDialog").showModal();
  $("#roomName").select();
}
function roomMenu(e, r) {
  e.preventDefault();
  const item = (label, fn, disabled = false) => {
    const b = btn(label, () => {
      menu.close();
      return fn();
    });
    b.disabled = disabled;
    return b;
  };
  const items = [{ id: r.id, updated: r.updated }];
  menu.replaceChildren(
    ...(!r.archived
      ? [item(r.pinned ? "取消置顶" : "置顶", () => togglePin(r))]
      : []),
    item("重命名", () => renameRoom(r)),
    item("导出记录", () => exportRoom(r)),
    item(
      r.archived ? "恢复" : "归档",
      () => act(r.archived ? "restore" : "archive", { items }),
      lockedRoom(r),
    ),
    item(
      "删除话题",
      () => {
        if (confirmRemoval([r])) return act("deleteMany", { items });
      },
      lockedRoom(r),
    ),
  );
  menu.showModal();
  menu.style.left =
    Math.max(4, Math.min(innerWidth - menu.offsetWidth - 6, e.clientX)) + "px";
  menu.style.top =
    Math.max(4, Math.min(innerHeight - menu.offsetHeight - 6, e.clientY)) +
    "px";
}
menu.onclick = (e) => {
  if (e.target === menu) menu.close();
};
menu.onkeydown = (e) => {
  if (!["ArrowDown", "ArrowUp"].includes(e.key)) return;
  e.preventDefault();
  const choices = [...menu.querySelectorAll("button:enabled")];
  choices[
    (choices.indexOf(document.activeElement) +
      (e.key === "ArrowDown" ? 1 : -1) +
      choices.length) %
      choices.length
  ].focus();
};
$("#rename").onclick = () => {
  $("#tools").close();
  renameRoom(current());
};
$("#saveName").onclick = async () => {
  const text = $("#roomName").value.trim();
  if (!text) return $("#roomName").focus();
  await act("rename", { id: renameId, text });
  $("#renameDialog").close();
};
$("#roomName").onkeydown = (e) => {
  if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229)
    $("#saveName").click();
};
for (const b of document.querySelectorAll(".close"))
  b.onclick = () => b.closest("dialog").close();
$("#handoff").onclick = () => {
  const r = current(),
    field = $("#invitation");
  field.value =
    "邀请你以 " +
    $("#guest").value +
    " 的身份参与讨论，请只用文字回复，不执行任何工具。以下是聊天记录，供参考。\n" +
    r.posts
      .slice(Math.max(r.since, r.posts.length - 6))
      .map((p) => (p.name || p.who) + "：" + p.text.slice(0, 500))
      .join("\n");
  field.hidden = false;
  field.focus();
  field.select();
};
$("#import").onclick = async () => {
  const text = $("#answer").value.trim();
  if (!text) return;
  await act("send", { guest: $("#guest").value, budget: 0, text });
  $("#tools").close();
};
const scroller = $("section");
function updateLatest() {
  const latest = $("#latest");
  const atEnd =
    scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 8;
  if (atEnd) latest.textContent = "↓ 最新";
  latest.hidden = atEnd;
}
function updateNavigation() {
  const posts = current().posts;
  const mine = $("#jumpMine");
  const last = posts.findLastIndex((p) => p.who === "你");
  mine.hidden = last < 0;
  const previous =
    mineIndex > 0
      ? posts.findLastIndex((p, i) => i < mineIndex && p.who === "你")
      : -1;
  mine.dataset.target = previous < 0 ? last : previous;
  mine.textContent =
    previous >= 0
      ? "↑ 我的上一条"
      : mineIndex >= 0 && mineIndex < last
        ? "↓ 我的最新一条"
        : "↑ 我的消息";
}
function locateMessage(index, own = false) {
  if (index < 0) return;
  if (index < firstPost) loadEarlier(index);
  const row = feed.querySelectorAll(".msg")[index - firstPost];
  if (!row) return;
  mineIndex = own ? index : -1;
  updateNavigation();
  const target = row.querySelector(".text");
  row.scrollIntoView({
    block: row.offsetHeight > scroller.clientHeight ? "start" : "center",
  });
  target.animate(
    [
      { boxShadow: "0 0 0 3px #39916f" },
      { boxShadow: "0 0 0 3px transparent" },
    ],
    1500,
  );
  updateLatest();
}
$("#jumpMine").onclick = () =>
  locateMessage(Number($("#jumpMine").dataset.target), true);
$("#latest").onclick = () => {
  mineIndex = -1;
  updateNavigation();
  scroller.scrollTop = scroller.scrollHeight;
  updateLatest();
};
scroller.onscroll = () => {
  const wasReading = !$("#latest").hidden;
  updateLatest();
  if (wasReading && $("#latest").hidden && mineIndex >= 0 && current()) {
    mineIndex = -1;
    updateNavigation();
  }
};
const resizeMessages = new ResizeObserver(updateLatest);
resizeMessages.observe(scroller);
resizeMessages.observe(feed);

const apiForm = $("#apiForm");
async function manageApi(data) {
  const res = await fetch("/providers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw Error(await res.text());
}
function listApis() {
  const box = $("#accounts");
  box.replaceChildren();
  for (const [name, p] of Object.entries(snapshot.api || {})) {
    const row = el("div", "", "account");
    const info = el("div", "");
    info.append(
      el("b", name + " · " + p.model + (p.vision ? " · 可看图" : "")),
      el(
        "p",
        "今日 " +
          p.calls +
          " / " +
          (p.daily || "不限") +
          " 次 · 已报告 " +
          p.tokens +
          " tokens · 上下文 " +
          p.context +
          " 字",
      ),
    );
    const limit = el("input", "");
    limit.type = "number";
    limit.min = "0";
    limit.max = "1000";
    limit.required = true;
    limit.value = String(p.daily);
    limit.setAttribute("aria-label", name + " 每日上限");
    const controls = el("div", "", "quota");
    const save = btn("保存上限", async () => {
      if (!limit.reportValidity()) return;
      const daily = limit.valueAsNumber;
      if (
        !daily &&
        !confirm("取消 " + name + " 的本机每日请求上限？服务商可能收取费用。")
      )
        return;
      save.disabled = true;
      try {
        await manageApi({ action: "limit", name, daily });
        info.querySelector("p").textContent =
          "已保存 · 今日已请求 " +
          p.calls +
          " 次 · 每日上限 " +
          (daily || "不限");
      } catch (err) {
        alert(err.message);
      } finally {
        save.disabled = false;
      }
    });
    controls.append("每日上限", limit, save);
    info.append(controls);
    row.append(info);
    if (p.env) row.append(el("small", "环境变量"));
    else
      row.append(
        btn("移除", async () => {
          if (
            !confirm("从本机移除 " + name + " 和它的密钥？历史消息仍会保留。")
          )
            return;
          await manageApi({ action: "remove", name });
          row.remove();
        }),
      );
    box.append(row);
  }
}
$("#api").onclick = () => {
  apiForm.reset();
  $("#addApi").textContent = current().direct
    ? "保存为可用成员"
    : "保存并选择群成员";
  $("#apiForm p").textContent =
    "仅填可信地址。密钥以本机用户可读的明文文件保存。" +
    (current().direct
      ? "新增成员不会加入本次私聊。可以另开私聊，或在群设置里邀请。"
      : "添加后请在群设置勾选成员，发言时会向该服务发送本群的近期内容和群记忆。");
  listApis();
  apiForm.elements.role.replaceChildren(
    ...Object.keys(snapshot.presets).map((k) => new Option(k, k)),
  );
  $("#providers").showModal();
};
$("#providers").onclose = () => {
  apiForm.elements.key.value = "";
};
apiForm.onsubmit = async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(apiForm));
  data.vision = apiForm.elements.vision.checked;
  data.daily = Number(data.daily);
  data.context = Number(data.context);
  const originRoom = id;
  $("#addApi").disabled = true;
  try {
    await manageApi({ ...data, action: "add" });
    apiForm.elements.key.value = "";
    for (let i = 0; i < 30 && !snapshot.api?.[data.name]; i++)
      await new Promise((resolve) => setTimeout(resolve, 50));
    if (id !== originRoom || !$("#providers").open) return;
    if (current()?.direct) {
      apiForm.reset();
      listApis();
      $("#providers").scrollTop = 0;
      return;
    }
    $("#providers").close();
    settings();
    const added = [...document.querySelectorAll("#cards details")].find(
      (el) => el.dataset.member === data.name,
    );
    if (added) {
      added.open = true;
      added.querySelector("input").checked = true;
      added.scrollIntoView({ block: "center" });
    }
  } finally {
    $("#addApi").disabled = false;
  }
};

// Desktop workspaces use new rooms so a task never replaces its source chat.
const working = (r) => ["running", "paused"].includes(r?.work?.status);
$("#modes").hidden = false;
let deskId = "",
  docKey = "",
  workMode;
function renderReview(container, text, w, jump = true) {
  const src = w.source.split("\n");
  for (const [i, part] of text.split("**").entries()) {
    const block = i % 2 ? el("b", "", "emphasis") : container;
    if (i % 2) container.append(block);
    const pattern = /(L[1-9]\d{0,4})/g;
    for (const word of jump ? part.split(pattern) : [part]) {
      if (
        /^L[1-9]\d*$/.test(word) &&
        src[Number(word.slice(1)) - 1]?.trim() &&
        jump
      ) {
        const link = btn(word, () => {
          $("#desk").hidden = false;
          $("#viewDoc").value =
            w.blind && w.results[0]?.text.includes("## " + word + " ·")
              ? "verdict"
              : "0";
          showDocument();
          const target = $(
            "#paper [data-line=" + word + "],#paper [data-ref=" + word + "]",
          );
          if (!target) return;
          target.scrollIntoView({ block: "center" });
          target.animate(
            [{ background: "#ffdfb4" }, { background: "transparent" }],
            2400,
          );
        });
        link.className = "lineRef";
        link.title = (w.blind ? "查看对照 · " : "定位原稿 · ") + word;
        block.append(link);
      } else block.append(word);
    }
  }
}

const docVersion = (w, n = w.versions.length) => {
  const lines = w.source.split("\n");
  for (const v of w.versions.slice(0, n))
    for (const e of v.edits) lines[e.line - 1] = e.text;
  return lines.join("\n");
};
const briefs = {
  round: {
    title: "圆桌讨论",
    intro: "大家先各自回答，再互相讨论。主持人会把共识和分歧整理成纪要。",
    question: "想聊什么？",
    example: "比如，AI 帮我们省下了这么多时间，为什么下班反而更晚了？",
    action: "开始讨论",
    fallback: "围绕参考材料里的核心问题展开讨论，说明各自的判断和理由。",
    roles: ["核心论点与依据", "反例与隐含假设", "可行性与影响", "普通读者视角"],
  },
  solutions: {
    title: "找方案",
    intro: "大家分别找办法，比较成本和风险，最后给出建议和第一步。",
    question: "想解决什么问题？",
    example:
      "比如，两个人想做一个离线记账工具，手机和电脑怎么同步最省心？预算每月 50 元。",
    action: "开始找方案",
    fallback: "针对参考材料里的问题提出可行方案，比较成本、风险和实施步骤。",
    roles: [
      "寻找不同路径，比较成本和收益",
      "挑战假设，找出失败条件",
      "用最小试验验证可行性",
      "从使用者角度比较体验和代价",
    ],
  },
  edit: {
    title: "全文审稿",
    intro: "大家先审稿，主编再合稿。你可以逐处对比、决定采纳哪些修改。",
    question: "想怎么改？（选填）",
    example:
      "比如，开头写得像聊天，结尾一字不动。留空就保留原意和语气，理顺表达。",
    action: "开始改稿",
    fallback: "保留作者的立场和语气，理顺表达和段落衔接。不添加事实或经历。",
    roles: [
      "整体取舍和文风",
      "逻辑漏洞与反例",
      "叙事节奏与结构",
      "普通读者体验",
    ],
  },
};
let reviewingBook;
function openBrief(
  mode,
  { restart = false, carry = false, manuscript = "", origin } = {},
) {
  // A jury is a single-reader snapshot. Start new group tasks at its source.
  const parent = current()?.work?.blind?.parent;
  if (parent && rooms.some((r) => r.id === parent)) select(parent);

  const r = current(),
    w = r.work,
    edit = mode === "edit",
    solutions = mode === "solutions",
    config = briefs[mode];
  reviewingBook = origin;
  workMode = mode;
  $("#brief").classList.toggle("editing", edit);
  $("#kind").textContent = config.title;
  $("#briefIntro").textContent = config.intro;
  $("#runWork").textContent = config.action;
  $("#goalLabel").textContent = config.question;
  $("#goal").placeholder = config.example;
  $("#goal").value = restart ? w.goal : "";
  // Keep keyboard focus order aligned with the first field in each mode.
  $("#briefBody").prepend(edit ? $("#sourceBlock") : $("#questionBlock"));
  $("#passes").value = restart ? String(w.rounds) : "2";
  $("#ownDraft").hidden = !edit || r.archived;
  $("#researchBox").hidden = edit;
  $("#researchWeb").checked = solutions;
  $("#searchBox").hidden = !solutions || !snapshot.canSearch;
  $("#searchBox").open = false;
  $("#searchBox").dataset.token = String(Date.now());
  $("#keywords").value = "";
  $("#lookupNote").textContent = "另用配置的搜索服务补充最多六条摘要。";
  $("#source").value =
    manuscript || ((restart || carry) && w ? docVersion(w) : "");
  $("#sourceFile").value = "";
  $("#sourceLabel").textContent = edit ? "原稿" : "参考材料";
  $("#source").placeholder = edit
    ? "把稿子粘贴到这里，也可以拖入 TXT 或 Markdown 文件。"
    : "粘贴文章、笔记或其他资料，也可以直接拖入文件。";
  showSource(edit);
  showRoles(false);
  const summary = w?.results.find((x) => x.stage === "圆桌纪要")?.text;
  $("#contextLabel").textContent = origin
    ? "参考本文读者意见"
    : restart
      ? "参考上次改稿要求"
      : summary
        ? "参考圆桌纪要"
        : "参考当前聊天";
  $("#background").value = origin
    ? origin.notes
    : (
        summary ||
        r.posts
          .slice(r.since)
          .map((p) => (p.name || p.who) + " · " + p.text)
          .join("\n")
      ).slice(-8000);
  $("#include").checked = !origin && carry && !!summary;
  $("#source").readOnly = !!origin;
  $("#loadFile").hidden = !!origin;
  if (origin) {
    $("#ownDraft").hidden = true;
    $("#briefIntro").textContent =
      "按段审阅正文，不发送配图和素材。确认采纳后可带回原文，保留旧版。";
  }
  $("#include").disabled = !$("#background").value;

  if (restart) {
    const previous = [w.context, ...w.instructions].filter(Boolean).join("\n");
    $("#background").value = previous;
    $("#include").disabled = !previous;
    $("#include").checked = !!previous;
  }
  $("#leaderLabel").textContent = edit ? "主编" : "主持人";
  $("#passes").hidden = !edit;
  $("#leader").replaceChildren();
  $("#seats").replaceChildren();
  for (const [i, who] of r.members.entries()) {
    const alias = r.profiles[who].alias;
    const row = el("div", "", "seat"),
      check = el("input", ""),
      label = el("label", ""),
      role = el("input", "");
    check.type = "checkbox";
    const old = restart && w.seats.find((s) => s.who === who);
    const api = snapshot.api?.[who];
    const exhausted = api?.daily && api.calls >= api.daily;
    check.checked = !exhausted && (restart ? !!old : i < 4);
    check.disabled = !!exhausted;
    label.append(
      check,
      alias +
        (exhausted
          ? "（今日 " +
            api.calls +
            "/" +
            api.daily +
            "，请在「＋ API 成员」调额）"
          : ""),
    );
    role.value =
      old?.role ||
      (solutions && snapshot.research[who]) ||
      config.roles[i] ||
      (solutions ? "补充替代方案" : "独立补充");
    role.setAttribute("aria-label", alias + " 分工");
    role.maxLength = 100;
    row.dataset.who = who;
    row.append(label, role);
    $("#seats").append(row);
  }
  estimate();
  if (restart && selectedSeats().some((s) => s.who === w.lead))
    $("#leader").value = w.lead;
  document.body.classList.remove("open");
  $("#brief").showModal();
  $(".briefGrid").scrollTop =
    $(".briefOptions").scrollTop =
    $("#briefBody").scrollTop =
      0;
  const primary = edit && !origin ? $("#source") : $("#goal");
  primary.focus({ preventScroll: true });
  primary.setSelectionRange(0, 0);
  primary.scrollTop = 0;
}
function selectedSeats() {
  return [...document.querySelectorAll(".seat")]
    .filter((d) => d.firstChild.firstChild.checked)
    .map((d) => ({ who: d.dataset.who, role: d.lastChild.value.trim() }));
}
function estimate() {
  const edit = workMode === "edit",
    team = selectedSeats(),
    n = team.length,
    lead = $("#leader"),
    old = lead.value;
  lead.replaceChildren(
    ...team.map(
      (s) =>
        new Option(
          current().profiles[s.who].alias,
          s.who,
          false,
          s.who === old,
        ),
    ),
  );
  const available = team.filter((s) => snapshot.research[s.who]);
  $("#researchWeb").disabled = !available.length;
  $("#researchNote").textContent = !available.length
    ? "所选成员暂不支持联网检索。"
    : $("#researchWeb").checked
      ? "搜索词可能来自材料，含隐私时请关闭。" +
        (available.length < n ? " 部分成员仅参与讨论。" : "")
      : "仅使用现有资料。";
  const size = $("#source").value.length,
    question = $("#goal").value.trim();
  if (size && $("#source").hidden) showSource(true);
  $("#useManuscript").hidden = !!size || !!reviewingBook;
  $("#sourceCount").textContent = size.toLocaleString() + " / 30,000";
  $("#moveMaterial").hidden =
    edit ||
    question.length <= 2000 ||
    $("#goal").value.length + size + (size ? 2 : 0) > 30000;
  $("#goalCount").textContent = question.length.toLocaleString() + " / 2,000";
  $("#useInput").hidden = edit || !input.value.trim() || !!$("#goal").value;
  $("#priorDiscussion").hidden = $("#include").disabled;
  $("#background").hidden = !$("#include").checked;
  const calls = edit
    ? Math.max(0, n - 1 + n * Number($("#passes").value))
    : n * 2 + 1;
  const search = !edit && available.length && $("#researchWeb").checked;
  $("#estimate").textContent =
    n +
    " 人参与 · 预计最多 " +
    calls +
    " 次调用" +
    (search ? " · 允许联网" : "");
  const issue =
    n < 2 || n > 6
      ? "请选择 2–6 位成员"
      : question.length > 2000
        ? edit
          ? "改稿要求限 2,000 字符"
          : "问题限 2,000 字符，长文可放进参考材料"
        : size > 30000
          ? "材料超过 30,000 字符"
          : $("#include").checked && $("#background").value.length > 8000
            ? "前序讨论超过 8,000 字符，请精简"
            : team.some((s) => !s.role)
              ? "请补全成员分工"
              : "";
  $("#briefIssue").textContent = issue;
  $("#estimate").hidden = !!issue;
  $("#runWork").disabled =
    !!issue || (!$("#source").value.trim() && (edit || !question));
}
function showSource(visible) {
  $("#source").hidden =
    $("#sourceLabel").hidden =
    $("#sourceCount").hidden =
      !visible;
  $("#addSource").hidden = visible;
  $("#addSource").setAttribute("aria-expanded", String(visible));
}
$("#addSource").onclick = () => {
  showSource(true);
  $("#source").focus();
};
$("#moveMaterial").onclick = () => {
  $("#source").value = [$("#goal").value, $("#source").value]
    .filter(Boolean)
    .join("\n\n");
  $("#goal").value = "";
  estimate();
  $("#goal").focus();
};
$("#useInput").onclick = () => {
  $("#goal").value = input.value.trim();
  estimate();
  $("#goal").focus();
};
function showRoles(visible) {
  $("#seats").classList.toggle("roles", visible);
  $("#assignRoles").setAttribute("aria-expanded", String(visible));
  $("#assignRoles").textContent = visible ? "收起分工" : "调整分工";
}
$("#assignRoles").onclick = () =>
  showRoles(!$("#seats").classList.contains("roles"));
$("#lookup").onclick = async () => {
  const q = $("#keywords").value.trim();
  if (!q) return $("#keywords").focus();
  if (!snapshot.canSearch) return;
  const box = $("#searchBox"),
    note = $("#lookupNote");
  const token = box.dataset.token;
  $("#lookup").disabled = true;
  note.textContent = "检索中…";
  try {
    const res = await fetch("/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q }),
    });
    if (!res.ok) throw Error(await res.text());
    const { hits } = await res.json();
    if (box.dataset.token !== token || box.hidden) return;
    if (!hits) throw Error("未搜到资料，试试其他关键词");
    const value = [$("#source").value, "检索摘要 · " + q, hits]
      .filter(Boolean)
      .join("\n\n");
    if (value.length > 30000) throw Error("材料过长，请删减后再搜");
    $("#source").value = value;
    estimate();
    note.textContent = "已附上搜索摘要和链接。请核实来源，可删除无关条目。";
  } catch (e) {
    note.textContent = e.message;
  } finally {
    $("#lookup").disabled = false;
  }
};
$("#loadFile").onclick = () => $("#sourceFile").click();
$("#useManuscript").onclick = () =>
  window.study.pick((text) => {
    $("#source").value = text;
    showSource(true);
    estimate();
    $("#source").focus();
  });
$("#ownDraft").onclick = () => {
  $("#brief").close();
  window.study.newFrom($("#source").value, id);
};
$("#brief").oninput = (e) => {
  if (e.target !== $("#leader")) estimate();
};
document.addEventListener("keydown", (e) => {
  if (
    e.target.closest?.("#study") ||
    !(e.metaKey || e.ctrlKey) ||
    e.isComposing ||
    e.altKey ||
    e.shiftKey ||
    $("dialog[open]")
  )
    return;
  if (e.key.toLowerCase() === "j" && !$("#jumpMine").hidden && !composing) {
    e.preventDefault();
    if (!e.repeat) $("#jumpMine").click();
    return;
  }
  const target = { n: $("#new"), l: input }[e.key.toLowerCase()];
  if (!target) return;
  e.preventDefault();
  if (target === input) input.focus();
  else if (!e.repeat && online) target.click();
});
function imageView(src) {
  $("#largePhoto").src = src;
  $("#photoViewer").showModal();
}
$("#photoViewer").onclose = () => $("#largePhoto").removeAttribute("src");
function readersFor(d) {
  const r = current();
  if ($("#budget").value === "0" || d.mode === "text") return [];
  if (d.mode === "auto") {
    const tags = Array.from(
      input.value.matchAll(/(?<![\w.])@([\p{L}\p{N}_-]+)/gu),
      (m) => m[1].toLowerCase(),
    );
    const tagged = r.members.filter((a) =>
      [a, r.profiles[a].alias].some((n) =>
        tags.some(
          (t) =>
            t === n.toLowerCase() ||
            (t.startsWith(n.toLowerCase()) &&
              /^[\p{Script=Han}]/u.test(t.slice(n.length))),
        ),
      ),
    );
    if (
      !tagged.length &&
      quote !== undefined &&
      r.members.includes(r.posts[quote]?.who)
    )
      tagged.push(r.posts[quote].who);
    return d.candidates
      .filter((a) => !tagged.length || tagged.includes(a))
      .slice(
        0,
        { free: 6, group: d.candidates.length }[$("#budget").value] ?? 1,
      );
  }
  return d.mode === "all" ? d.candidates : [d.mode.slice(4)];
}
function photoHint() {
  const d = photoDrafts.get(id);
  if (!d || d.loading) return;
  const names = readersFor(d).map((a) => current().profiles[a]?.alias || a);
  $("#photoHint").textContent =
    $("#budget").value === "0"
      ? "只存本机，本轮不调用成员"
      : (names.length
          ? (names.length > 1 && ["group", "free"].includes($("#budget").value)
              ? "并发收图 · "
              : "收图 · ") + names.join("、")
          : d.ocr || d.recognizing
            ? "仅发送识别文字"
            : "没有收图人，请填识别文字或指定看图成员") +
        (d.recognizing
          ? names.length
            ? " · 正在识字，现在发送将跳过识字"
            : " · 请等待本机识字"
          : d.ocr
            ? current()?.direct
              ? " · 附带识别文字"
              : " · 群内可见识别文字"
            : d.failed
              ? " · 识字失败，可手动填写"
              : " · 无识别文字") +
        " · 本轮关闭搜索";
}
function renderPhoto() {
  const d = photoDrafts.get(id);
  $("#photoTray").hidden = !d;
  $("#photoTray details").open = false;
  $("#photoThumb").removeAttribute("src");
  $("#photoText").value = "";
  if (!d) return;
  $("#highQuality").checked = !!d.hd;
  $("#qualityLabel").hidden = !d.full || d.full === d.data;
  if (d.data)
    $("#photoThumb").src = "data:image/jpeg;base64," + (d.hd ? d.full : d.data);
  $("#photoMode").disabled = d.loading;
  $("#photoText").disabled = d.loading || d.recognizing;
  $("#photoHint").textContent = "正在本机处理图片…";
  $("#photoMode").replaceChildren(
    new Option("跟随发言成员", "auto"),
    new Option("只发文字", "text"),
    ...d.candidates.map(
      (a) =>
        new Option(
          "只给 " + (current().profiles[a]?.alias || a) + " 看图",
          "one:" + a,
        ),
    ),
  );
  if (d.candidates.length > 1)
    $("#photoMode").add(new Option("全部看图成员", "all"));
  $("#photoMode").value = d.mode;
  $("#photoText").value = d.ocr;
  photoHint();
}
async function attachPhoto(file, savedText) {
  if (!file) return;
  const r = current();
  if (!r || r.work || $("dialog[open]")) return alert("请在普通群聊中添加图片");
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 16000000)
    return alert("请选择 16 MB 以内的 PNG、JPEG 或 WebP");
  if (photoDrafts.has(id) && !confirm("替换当前图片？")) return;
  const key = id,
    d = {
      loading: true,
      ocr: "",
      mode: "auto",
      candidates: (snapshot.vision || []).filter((a) => r.members.includes(a)),
    };
  photoDrafts.set(key, d);
  if (
    $("#budget").value !== "0" &&
    d.candidates.some((a) => a === "Grok" || a === "Gemini")
  )
    void act("warm").catch(() => {});
  renderPhoto();
  freeze();
  input.focus();
  try {
    const bitmap = await createImageBitmap(file);
    function encode(limit, quality) {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, limit / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d", { alpha: false });
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", quality).split(",")[1];
    }
    try {
      d.data = encode(1280, 0.8);
      d.full = encode(2048, 0.9);
      if (d.full.length > 3300000) d.full = encode(2048, 0.72);
      if (d.full.length > 3300000) d.full = d.data;
      if (d.data.length > 3300000) throw Error();
    } finally {
      bitmap.close();
    }
    if (photoDrafts.get(key) !== d) return;
    d.loading = false;
    if (typeof savedText === "string") d.ocr = savedText;
    else if (snapshot.canOCR) {
      d.recognizing = true;
      if (id === key) renderPhoto();
      const response = await fetch("/ocr", {
        method: "POST",
        headers: { "Content-Type": "image/jpeg" },
        body: d.full,
      });
      if (!response.ok) throw Error();
      d.ocr = await response.text();
    }
  } catch {
    if (photoDrafts.get(key) !== d) return;
    if (d.recognizing) d.failed = true;
    if (d.loading) {
      photoDrafts.delete(key);
      if (id === key) renderPhoto();
      alert("无法处理图片，请缩小后重试");
    }
  } finally {
    d.recognizing = false;
    if (id === key && photoDrafts.get(key) === d) {
      const expanded = $("#photoTray details").open;
      renderPhoto();
      $("#photoTray details").open = expanded;
    }
  }
}
$("#highQuality").onchange = (e) => {
  const d = photoDrafts.get(id);
  d.hd = e.target.checked;
  $("#photoThumb").src = "data:image/jpeg;base64," + (d.hd ? d.full : d.data);
};
$("#photoMode").onchange = (e) => {
  photoDrafts.get(id).mode = e.target.value;
  photoHint();
};
$("#photoText").oninput = (e) => {
  photoDrafts.get(id).ocr = e.target.value;
  photoHint();
};
$("#removePhoto").onclick = () => {
  photoDrafts.delete(id);
  renderPhoto();
  input.focus();
};
$("#photoThumb").onclick = () => {
  if ($("#photoThumb").getAttribute("src")) imageView($("#photoThumb").src);
};
const avatarKey = "pub.myAvatar.1",
  editor = $("#avatarEditor");
let myAvatar = localStorage.getItem(avatarKey) || "",
  avatarDraft = "",
  avatarBitmap,
  avatarRevision = 0;
function paintSelf(icon, data) {
  const valid = /^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(data);
  icon.textContent = valid ? "" : "我";
  icon.style.backgroundImage = valid ? 'url("' + data + '")' : "";
}
function updateSelf() {
  for (const icon of document.querySelectorAll(".myPortrait"))
    paintSelf(icon, myAvatar);
}
updateSelf();
window.addEventListener("storage", (e) => {
  if (e.key === avatarKey) {
    myAvatar = e.newValue || "";
    updateSelf();
  }
});
function openAvatar() {
  avatarDraft = myAvatar;
  paintSelf($("#avatarPreview"), avatarDraft);
  $("#avatarCrop").hidden = true;
  $("#saveAvatar").disabled = false;
  editor.showModal();
}
$("#self").onclick = () => {
  $("#preferencesPanel").close();
  openAvatar();
};
function releaseAvatar() {
  avatarRevision++;
  avatarBitmap?.close();
  avatarBitmap = undefined;
  $("#avatarCrop").hidden = true;
  $("#saveAvatar").disabled = false;
}
editor.onclose = () => {
  releaseAvatar();
  avatarDraft = "";
  paintSelf($("#avatarPreview"), "");
};
function drawAvatar() {
  if (!avatarBitmap) return;
  const { width: w, height: h } = avatarBitmap;
  const side = (Math.min(w, h) * 100) / Number($("#avatarZoom").value);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fffefa";
  ctx.fillRect(0, 0, 256, 256);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    avatarBitmap,
    ((w - side) * Number($("#avatarX").value)) / 100,
    ((h - side) * Number($("#avatarY").value)) / 100,
    side,
    side,
    0,
    0,
    256,
    256,
  );
  avatarDraft = canvas.toDataURL("image/jpeg", 0.9);
  paintSelf($("#avatarPreview"), avatarDraft);
}
for (const slider of document.querySelectorAll("#avatarCrop input"))
  slider.oninput = drawAvatar;
async function loadAvatar(file) {
  if (!editor.open || !file) return;
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 16000000)
    return alert("请选择 16 MB 以内的 JPEG、PNG 或 WebP 图片");
  releaseAvatar();
  const rev = avatarRevision;
  $("#saveAvatar").disabled = true;
  try {
    const bitmap = await createImageBitmap(file);
    if (!editor.open || rev !== avatarRevision) {
      bitmap.close();
      return;
    }
    avatarBitmap = bitmap;
    $("#avatarZoom").value = "100";
    $("#avatarX").value = $("#avatarY").value = "50";
    $("#avatarCrop").hidden = false;
    drawAvatar();
  } catch {
    if (rev === avatarRevision) alert("无法读取这张图片，请换一张试试");
  } finally {
    if (rev === avatarRevision) $("#saveAvatar").disabled = false;
  }
}
$("#pickAvatar").onclick = () => $("#avatarFile").click();
$("#avatarFile").onchange = (e) => {
  loadAvatar(e.target.files[0]);
  e.target.value = "";
};
document.addEventListener(
  "paste",
  (e) => {
    if (!editor.open) return;
    const file = [...e.clipboardData.files].find((f) =>
      f.type.startsWith("image/"),
    );
    if (file) {
      e.preventDefault();
      e.stopPropagation();
      loadAvatar(file);
    }
  },
  true,
);
$("#clearAvatar").onclick = () => {
  releaseAvatar();
  avatarDraft = "";
  paintSelf($("#avatarPreview"), "");
};
$("#saveAvatar").onclick = () => {
  try {
    if (avatarDraft) localStorage.setItem(avatarKey, avatarDraft);
    else localStorage.removeItem(avatarKey);
  } catch {
    return alert("本机存储不足，头像未保存");
  }
  myAvatar = avatarDraft;
  updateSelf();
  editor.close();
};
$("#addPhoto").onclick = () => $("#photoFile").click();
$("#photoFile").onchange = (e) => {
  attachPhoto(e.target.files[0]);
  e.target.value = "";
};
input.addEventListener("paste", (e) => {
  const file = [...e.clipboardData.files].find((f) =>
    f.type.startsWith("image/"),
  );
  if (file) {
    e.preventDefault();
    attachPhoto(file);
  }
});
document.addEventListener("dragover", (e) => {
  if (e.dataTransfer.types.includes("Files")) e.preventDefault();
});
document.addEventListener("drop", (e) => {
  if (!e.dataTransfer.types.includes("Files")) return;
  e.preventDefault();
  if (e.target.closest?.("#study")) return;
  if (editor.open) return loadAvatar(e.dataTransfer.files[0]);
  if (!online || $("dialog[open]:not(#brief)") || !$("#brief")) return;
  const files = e.dataTransfer.files;
  if ([...files].some((file) => file.type.startsWith("image/")))
    return files.length === 1 ? attachPhoto(files[0]) : alert("一次请发一张图");
  if (files.length !== 1 || !/[.](txt|md|markdown)$/i.test(files[0].name))
    return alert("请拖入一个 TXT 或 Markdown 文件");
  if (inPanel) return alert("请将稿件拖到群聊区");

  importText(files[0], true);
});
$("#sourceFile").onchange = (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  return importText(file);
};
async function importText(file, dropped = false) {
  if (!file) return;
  if (file.size > 125000)
    return alert("文件太大，请使用不超过 30,000 字符的文本");
  const room = id,
    token = $("#searchBox").dataset.token,
    wasOpen = $("#brief").open;
  const text = await file.text();
  if (
    id !== room ||
    token !== $("#searchBox").dataset.token ||
    wasOpen !== $("#brief").open
  )
    return;
  if (text.includes("\u0000") || text.includes("\ufffd"))
    return alert("请使用 UTF-8 文本");
  if (text.length > 30000) return alert("请使用不超过 30,000 字符的文本");
  if (dropped && !$("#brief").open)
    return window.study.newFrom(text, id, /\.md$/i.test(file.name));
  if (reviewingBook) return;
  if ($("#source").value && !confirm("替换当前材料？")) return;
  $("#source").value = text;

  estimate();
}
$("#runWork").onclick = async () => {
  const goal = $("#goal").value.trim(),
    source = $("#source").value;
  $("#runWork").disabled = true;
  try {
    const next = await act("work", {
      work: {
        ...(reviewingBook
          ? { book: { id: reviewingBook.id, rev: reviewingBook.rev } }
          : {}),
        mode: workMode === "solutions" ? "round" : workMode,
        goal: goal || briefs[workMode].fallback,
        ...(!goal && workMode !== "edit"
          ? {
              title: Array.from(source.trim().split(/\r?\n/)[0])
                .slice(0, 36)
                .join(""),
            }
          : {}),
        solutions: workMode === "solutions",
        web:
          !$("#researchBox").hidden &&
          !$("#researchWeb").disabled &&
          $("#researchWeb").checked,
        source,
        lead: $("#leader").value,
        seats: selectedSeats(),
        rounds: Number($("#passes").value),
        context: $("#include").checked ? $("#background").value : "",
      },
    });
    $("#brief").close();
    window.study?.leave();
    select(next);
  } finally {
    if ($("#brief").open) estimate();
  }
};
$("#wideDesk").onclick = () => {
  const wide = $("#desk").classList.toggle("wide");
  $("#wideDesk").textContent = wide ? "还原" : "展开";
};
$("#hideDesk").onclick = () => ($("#desk").hidden = true);
$("#showDesk").onclick = () => {
  if (apartment) {
    closeApartment();
    $("#desk").hidden = false;
  } else $("#desk").hidden = !$("#desk").hidden;
};
function seconds(ms) {
  return Math.max(0, Math.round(ms / 1000)) + " 秒";
}
$("#addRequest").onclick = () => {
  const r = current(),
    w = r.work,
    dialog = $("#requestDialog");
  $("#requestWarning").textContent =
    "将取消本阶段未完成的请求，清除本阶段暂存的意见，" +
    (w.stage === "交叉验收"
      ? "返回主编重新合稿，再次验收。"
      : "重新开始" + w.stage + "。");
  $("#requestText").value = "";
  $("#applyRequest").onclick = async () => {
    const text = $("#requestText").value.trim();
    if (!text) return $("#requestText").focus();
    if (
      id !== r.id ||
      !working(current()) ||
      current().work.stage !== w.stage ||
      current().work.round !== w.round
    ) {
      $("#requestWarning").textContent =
        "任务进度已变化，请复制要求并关闭窗口，查看最新进度。";
      return;
    }
    $("#applyRequest").disabled = true;
    try {
      await act("instruct", { text });
      dialog.close();
    } finally {
      $("#applyRequest").disabled = false;
    }
  };
  dialog.showModal();
  $("#requestText").focus();
};
$("#cancelRequest").onclick = () => $("#requestDialog").close();
function workView(r) {
  const w = r.work,
    busy = working(r);
  if (deskId !== r.id) {
    deskId = r.id;
    $("#wideDesk").textContent = "展开";
    $("#desk").classList.remove("wide");
    docKey = "";
    $("#desk").hidden = !w || innerWidth < 980;
  }
  $("#showDesk").hidden = !w;
  $("#chatLookup").hidden = !!w || !r.members.some((a) => snapshot.research[a]);
  networkHint();
  const editing = w?.mode === "edit";
  $("form").hidden = Boolean((w?.blind || editing) && busy);
  $("#editBar").hidden = !editing;
  $("#addRequest").hidden = !busy;
  $("#getDraft").hidden = !w?.versions.length;
  const final = w?.finalVersion && w.finalVersion === w.versions.length;
  $("#getDraft").textContent = final
    ? "下载定稿"
    : busy
      ? "下载当前合稿"
      : "下载所选全文";
  $("#readDraft").textContent = !w?.versions.length
    ? "查看原稿"
    : final
      ? "查看定稿"
      : "预览全文";
  $("#readDraft").onclick = () => {
    closeApartment();
    $("#desk").hidden = false;
    if (w.versions.length && !final) reviewDraft(w).view = "preview";
    $("#viewDoc").value = final ? "final" : w.versions.length ? "diff" : "0";
    showDocument();
  };
  const copyDraft = $("#copyDraft");
  copyDraft.hidden = !w?.versions.length;
  copyDraft.textContent = final ? "复制定稿" : "复制全文";
  copyDraft.onclick = async () => {
    await navigator.clipboard.writeText(
      final ? docVersion(w) : selectedText(w),
    );
    if (current()?.work !== w) return;
    copyDraft.textContent = "已复制";
    setTimeout(() => {
      if (current()?.work === w)
        copyDraft.textContent = final ? "复制定稿" : "复制全文";
    }, 1400);
  };
  $("#getDraft").onclick = () => {
    const text = final ? docVersion(w) : selectedText(w);
    downloadDocument(
      w.title +
        "-" +
        (final ? "定稿" : "合稿") +
        "-V" +
        w.versions.length +
        ".md",
      text,
      false,
    );
  };
  $("#summary").hidden = busy;
  $("#settings").hidden = busy;
  document.body.classList.toggle("inTask", busy);
  input.maxLength = busy ? 1500 : 3000;
  input.placeholder = busy
    ? "补充作者要求，发送后重跑当前阶段…"
    : editing
      ? "追问成员，不会自动修改正文…"
      : r.direct
        ? "发消息给 " + r.direct + "…"
        : "抛出一个话题，或用 @ 指定谁先说…";
  if (!w) return;
  const edit = w.mode === "edit";
  $("#docTitle").textContent = w.title;
  $("#deskKind").textContent =
    (w.blind
      ? "独立终审"
      : edit
        ? "协作改稿 · 第 " + w.round + " 轮"
        : w.solutions
          ? "找方案"
          : "圆桌讨论") +
    "　/　已调用 " +
    w.calls +
    " 次";
  const groupStage = ["独立思考", "独立审稿", "交叉验收", "交叉讨论"].includes(
    w.stage,
  );
  const total = groupStage ? w.seats.length - (edit ? 1 : 0) : 1;
  const failures = w.failures || [];
  const missing = failures.filter(
    (x) => x.stage === w.stage && x.round === w.round,
  ).length;
  $("#workFailures").hidden = !failures.length;
  $("#workFailures").textContent = failures
    .map(
      (x) =>
        (r.profiles[x.who]?.alias || x.who) +
        " · 第" +
        x.round +
        "轮" +
        x.stage +
        "：" +
        x.reason,
    )
    .join("；");
  $("#progress").hidden = !busy;
  $("#progress").textContent =
    w.status === "paused"
      ? "已暂停 · 继续时保留已交结果"
      : w.blind
        ? "第 " + w.round + " / 2 次匿名评阅 · 两次完成后揭晓"
        : groupStage
          ? "已交 " +
            (total - r.active.length - missing) +
            " / " +
            total +
            (missing ? " 份 · " + missing + " 份未交" : " 份 · 收齐后一起公开")
          : edit
            ? "正在逐行合并修改"
            : "正在梳理共识、分歧和待验证项";
  const steps = w.blind
    ? ["匿名初评", "换序复评", "揭晓"]
    : edit
      ? ["独立审稿", "主编合稿", "交叉验收"]
      : ["独立思考", "交叉讨论", "圆桌纪要"];
  const step = w.blind ? steps[w.status === "done" ? 2 : w.round - 1] : w.stage;
  $("#stages").replaceChildren(
    ...steps.map((s, i) =>
      el(
        "span",
        (i < steps.indexOf(step) || w.status === "done" ? "✓ " : "") + s,
        s === step ? "now" : "",
      ),
    ),
  );
  $("#assignments").replaceChildren(
    ...w.seats.map((s) => {
      const label = el(
        "span",
        (r.profiles[s.who]?.alias || s.who) +
          (w.blind
            ? " · 评审"
            : s.who === w.lead
              ? edit
                ? " · 主编"
                : " · 主持"
              : ""),
        r.active.includes(s.who) && busy ? "thinking" : "",
      );
      if (edit) {
        const submitted = w.submitted?.find((x) => x.who === s.who);
        const last = w.results.findLast((x) => x.who === s.who);
        if (busy && r.active.includes(s.who) && w.stageStarted) {
          const timer = el("span", seconds(Date.now() - w.stageStarted));
          timer.dataset.stageStart = w.stageStarted;
          label.append(" · ", timer);
        } else if (
          failures.some(
            (x) =>
              x.who === s.who && x.stage === w.stage && x.round === w.round,
          )
        ) {
          label.append(" · 未交");
        } else if (
          submitted ||
          (!busy && last && (last.stage === w.stage || s.who === w.lead))
        ) {
          const ms = (submitted || last).elapsedMs;
          label.append(" · 已交" + (ms == null ? "" : " " + seconds(ms)));
        }
      }
      label.title = s.role;
      return label;
    }),
  );
  const key = [
    r.id,
    w.status,
    w.results.length,
    w.versions.length,
    w.instructions.length,
    w.finalVersion,
  ].join("/");
  if (docKey === key) return;
  docKey = key;
  hint();
  const select = $("#viewDoc"),
    summary = w.results.some((x) => x.stage === "圆桌纪要");
  select.replaceChildren();
  if (summary) {
    select.add(new Option("圆桌纪要", "summary"));
    if (w.status === "done") select.add(new Option("开发提示词", "handoff"));
  }
  if (w.results.some((x) => x.evidence?.used))
    select.add(new Option("检索来源", "sources"));
  if (w.finalVersion)
    select.add(new Option("定稿 · V" + w.finalVersion, "final"));
  if (w.blind && w.results.length) {
    select.add(new Option("终审报告", "verdict"));
    if (w.blind.reads) select.add(new Option("两次评审原文", "reads"));
  }
  if (w.versions.length && !w.blind)
    select.add(new Option("逐条对比原稿", "diff"));
  w.versions.forEach((v, i) =>
    select.add(
      new Option(
        w.blind ? v.label : "V" + (i + 1) + " · " + v.label,
        String(i + 1),
      ),
    ),
  );
  if (w.source)
    select.add(new Option(edit || w.blind ? "原稿" : "参考原文", "0"));
  select.add(new Option("分工与工作记录", "report"));
  if (w.finalVersion && w.finalVersion !== w.versions.length)
    select.value = "diff";
  showDocument();
}
function report(w) {
  return [
    "# " + w.title,
    w.goal,
    ...w.instructions,
    ...w.seats.map((s) => s.who + " · " + s.role),
    w.context,
    ...w.results.map(
      (x) =>
        "## " +
        x.stage +
        " · " +
        x.who +
        " · 第 " +
        x.round +
        " 轮" +
        (x.elapsedMs == null ? "" : " · " + seconds(x.elapsedMs)) +
        "\n\n" +
        x.text +
        (x.evidence?.used ? "\n\n" + sourceText(x.evidence) : ""),
    ),
  ]
    .filter(Boolean)
    .join("\n\n");
}
function showDocument() {
  const w = current().work,
    n = $("#viewDoc").value,
    paper = $("#paper"),
    actions = $("#docActions");
  paper.replaceChildren();
  paper.onchange = null;
  $("#reviewTools").replaceChildren();
  $("#reviewTools").hidden = true;
  actions.replaceChildren();
  paper.scrollTop = 0;
  const diffs = n === "diff",
    latest = w.versions.length;
  const text =
    n === "sources"
      ? sourceReport(w)
      : n === "handoff"
        ? ""
        : n === "final"
          ? docVersion(w, w.finalVersion)
          : n === "reads"
            ? w.blind.reads
                .map((s, i) => "## 第 " + (i + 1) + " 次\n\n" + s)
                .join("\n\n")
            : n === "verdict"
              ? w.results[0].text
              : n === "summary"
                ? w.results.find((x) => x.stage === "圆桌纪要").text
                : n === "report"
                  ? report(w)
                  : docVersion(w, diffs ? latest : Number(n));
  let download = () => text;
  const view = (key) => {
    $("#viewDoc").value = key;
    showDocument();
  };
  if (n === "sources") {
    for (const x of w.results)
      if (x.evidence?.used)
        paper.append(
          el("h4", x.who + " · " + x.stage),
          sourceList(x.evidence, true),
        );
  } else if (n === "handoff") download = renderHandoff(w);
  else if (n === "verdict") {
    const orig = w.source.split("\n"),
      other = docVersion(w).split("\n");
    const [intro, ...sections] = text.split("\n\n## ");
    paper.append(el("p", intro, "blindSummary"));
    for (const section of sections) {
      const [title, ...body] = section.split("\n\n");
      const detail = body.join("\n\n");
      const card = el("div", "", "change");
      card.append(el("b", title));
      const idx = Number(title.match(/^L(\d+)/)?.[1]) - 1;
      if (Number.isInteger(idx)) {
        card.append(...highlightPair(orig[idx], other[idx]));
        card.dataset.ref = "L" + (idx + 1);
      }
      card.append(el("small", detail));
      paper.append(card);
    }
  } else if (diffs) {
    download = reviewDiff(w);
  } else {
    const lines = text.split("\n");
    for (const [i, line] of lines.entries()) {
      if (!line.trim()) continue;
      if (n === "final") {
        paper.append(readLine(line, i + 1));
        continue;
      }
      const heading = /^#{1,4}\s/.test(line);
      const p = el(heading ? "h4" : "p", "");
      renderReview(p, line.replace(/^#{1,4}\s/, ""), w, isNaN(Number(n)));
      if (!isNaN(Number(n))) p.dataset.line = "L" + (i + 1);
      paper.append(p);
    }
    if (!w.blind && !working(current()) && Number(n) < latest)
      actions.append(
        btn("恢复此版为新版", () => act("revision", { n: Number(n) })),
      );
  }
  if (w.blind) {
    if (rooms.some((r) => r.id === w.blind.parent))
      actions.append(btn("回到协作改稿", () => select(w.blind.parent)));
  } else if (!working(current())) {
    if (n === "summary") {
      if (w.results.some((x) => x.evidence?.used))
        actions.append(btn("检索来源", () => view("sources")));
      actions.append(btn("开发提示词", () => view("handoff")));
    }
    if (n === "final")
      actions.append(
        btn("查看改动", () => {
          reviewDraft(w).view = "changes";
          view("diff");
        }),
        el("small", "定稿已保存在本机，原稿未改动。"),
      );
    if (w.mode === "edit" && latest && n !== "final")
      actions.append(btn("独立终审", () => jury(w, Number(n) || latest)));
    if (n !== "handoff" && n !== "sources" && !diffs)
      actions.append(
        btn(w.mode === "round" ? "带入协作改稿" : "在此基础上再改", () => {
          openBrief("edit", { carry: true });
          if (!isNaN(Number(n)) || n === "final") $("#source").value = text;
          else if (n === "summary" && w.solutions) $("#source").value = text;
          estimate();
        }),
      );
  }
  const editDoc = $("#editDoc");
  editDoc.hidden =
    !!w.blind ||
    current().archived ||
    !(diffs || n === "final" || n === "summary" || /^\d+$/.test(n));
  editDoc.textContent = "带回书房";
  editDoc.onclick = () =>
    window.study.bringBack(id, w, diffs ? selectedText(w) : text);
  const save = $("#saveDoc"),
    copy = $("#copyDoc");
  const preview = diffs && reviewDraft(w).view === "preview";
  const full = diffs && reviewDraft(w).view === "full";
  save.textContent =
    n === "final"
      ? "下载定稿"
      : preview
        ? "下载预览"
        : diffs
          ? "下载对照"
          : "下载";
  copy.textContent = "复制";
  copy.onclick = async () => {
    await navigator.clipboard.writeText(download());
    copy.textContent = "已复制";
    setTimeout(() => (copy.textContent = "复制"), 1400);
  };
  save.onclick = () => {
    const label = full
      ? "全文对比"
      : preview
        ? "定稿预览"
        : $("#viewDoc").selectedOptions[0].text;
    downloadDocument(
      w.title + "-" + label + (full ? ".html" : ".md"),
      full ? exportComparison(w.title) : download(),
      full,
    );
  };
}
function downloadDocument(filename, text, full) {
  const link = el("a", "");
  link.download = filename;
  link.href = URL.createObjectURL(
    new Blob([text], {
      type: full ? "text/html;charset=utf-8" : "text/markdown;charset=utf-8",
    }),
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
function jury(w, n) {
  const people = Object.keys(snapshot.versions).filter(
    (a) => snapshot.versions[a],
  );
  const used = (a) => w.seats.some((s) => s.who === a);
  people.sort((a, b) => Number(used(a)) - Number(used(b)));
  const picker = $("#judge"),
    candidate = $("#candidate"),
    run = $("#runBlind");
  picker.replaceChildren(
    ...people.map(
      (a) => new Option(a + (used(a) ? " · 参与过改稿" : " · 未参与改稿"), a),
    ),
  );
  candidate.replaceChildren(
    ...w.versions.map(
      (v, i) =>
        new Option("V" + (i + 1) + " · " + v.label, i + 1, false, i + 1 === n),
    ),
  );
  const update = () => {
    const same = docVersion(w, Number(candidate.value)) === w.source;
    run.disabled = same || !people.length;
    run.textContent = same
      ? "两版相同，无需盲评"
      : people.length
        ? "开始盲评 · 2 次调用"
        : "暂无可用评审";
  };
  update();
  candidate.onchange = update;
  const observed = current().updated;
  run.onclick = async () => {
    run.disabled = true;
    try {
      select(
        await act("blind", {
          n: Number(candidate.value),
          judge: picker.value,
          observed,
        }),
      );
    } finally {
      update();
    }
  };
  $("#jury").showModal();
}
$("#viewDoc").onchange = showDocument;

const usagePanel = $("#usagePanel");
let usageRange = "today",
  usageRequest = 0;
$("#usage").onclick = () => {
  if (!current()) return;
  usagePanel.showModal();
  refreshUsage();
};
for (const tab of usagePanel.querySelectorAll("[data-range]"))
  tab.onclick = () => {
    usageRange = tab.dataset.range;
    refreshUsage();
  };
async function refreshUsage() {
  const request = ++usageRequest,
    body = $("#usageBody");
  for (const tab of usagePanel.querySelectorAll("[data-range]"))
    tab.setAttribute("aria-pressed", String(tab.dataset.range === usageRange));
  try {
    const res = await fetch("/usage?room=" + encodeURIComponent(id));
    if (!res.ok) throw Error();
    const data = await res.json();
    const rows = data[usageRange];
    const incomplete = data.incomplete?.[usageRange];
    if (request !== usageRequest || !usagePanel.open) return;
    const sum = (key) => rows.reduce((s, r) => s + r[key], 0);
    const fmt = (n) => (n == null ? "—" : n.toLocaleString("zh-CN"));
    const total = sum("total"),
      known = sum("reported"),
      count = sum("calls"),
      estimated = sum("estimated");
    const summary = el("div", "", "usageSummary");
    summary.append(
      el("strong", known ? fmt(total) : "—"),
      el("span", "已报告 tokens"),
      el("small", known + " / " + count + " 次有用量"),
    );
    body.replaceChildren(summary);
    if (incomplete?.cancelled || incomplete?.failed) {
      body.append(
        el(
          "p",
          `另有 ${incomplete.cancelled} 次取消、${incomplete.failed} 次失败。含本机拦截，未计入总量，已发给服务商的请求可能计费。`,
        ),
      );
      if (!count) return;
    }
    if (!count) {
      body.append(el("p", "这个范围暂时没有记录。聊几句再来看吧。"));
      return;
    }
    const table = el("table", "");
    const heading = table.createTHead().insertRow();
    for (const h of [
      "成员 / 型号",
      "调用",
      "输入",
      "输出",
      "已报告",
      "次均",
      "另估",
    ])
      heading.append(el("th", h));
    const list = table.createTBody();
    for (const r of rows) {
      const row = list.insertRow(),
        name = row.insertCell();
      name.append(el("b", r.member), el("small", r.model || "型号未返回"));
      for (const [label, amount, calls] of [
        ["缓存读取", r.cached, r.cacheCalls],
        ["推理", r.reasoning, r.reasoningCalls],
      ]) {
        if (calls)
          name.append(
            el(
              "small",
              label +
                " " +
                fmt(amount) +
                (calls < r.calls ? "（" + calls + " 次有明细）" : ""),
            ),
          );
      }
      if (
        r.cacheCalls &&
        r.cacheCalls === r.reported &&
        r.input > 0 &&
        r.cached <= r.input
      )
        name.append(
          el(
            "small",
            "未缓存输入 " +
              fmt(r.input - r.cached) +
              " · 命中 " +
              ((100 * r.cached) / r.input).toFixed(1) +
              "%",
          ),
        );
      const values = [
        r.calls,
        r.reported ? r.input : null,
        r.reported ? r.output : null,
        r.reported ? r.total : null,
        r.reported ? Math.round(r.total / r.reported) : null,
        r.estimated || null,
      ];
      for (const v of values) row.insertCell().textContent = fmt(v);
      if (r.calls > r.reported)
        name.append(el("small", r.calls - r.reported + " 次未报告"));
    }
    const scroller = el("div", "", "usageScroll");
    scroller.append(table);
    body.append(scroller);
    if (estimated)
      body.append(
        el(
          "p",
          "另有 " +
            (count - known) +
            " 次未报告，按可见文本粗估约 " +
            fmt(estimated) +
            " tokens，未计入已报告总量。实际消耗可能更高。",
        ),
      );
    body.append(
      el(
        "p",
        "想省一点？普通群聊可选「省量单答」。只请一位、缩短聊天历史、关闭搜索。选「只记录」不调用模型。",
      ),
    );
  } catch {
    if (request === usageRequest) body.textContent = "暂时读不到用量，请重试。";
  }
}

const writing = initWriting();

$("#labOpen").onclick = () => {
  const r = current(),
    panel = $("#lab"),
    form = $("#labForm"),
    cards = $("#labCards"),
    source = $("#labSource"),
    who = $("#labWho");
  if (!r || r.work) return;
  if (r.phase !== "idle" || r.archived) return alert("请先回到空闲对话");
  preferences.close();
  form.reset();
  panel.dataset.room = r.id;
  panel.dataset.version = String(r.updated);
  $("#labHint").textContent =
    !$("#chatLookup").hidden && chatWeb.checked
      ? "按需联网已打开，聊天卡暂停。请在设置中关闭按需联网后试用。"
      : "聊天卡可用于普通文字对话。书房卡仅用于向此房间请教。";
  $("#labTitle").textContent = r.title + " · " + (r.direct || "群聊");
  who.replaceChildren(
    new Option("全体成员", ""),
    ...r.members.map((a) => new Option(a, a)),
  );
  if (r.direct) who.value = r.direct;
  const recent = r.posts
    .slice(r.since)
    .filter((p) => !p.photo && !p.studyTurn && !p.article && p.text)
    .slice(-20)
    .reverse();
  source.replaceChildren(
    new Option("手写卡片，或选取最近的发言…", ""),
    ...recent.map((p, i) => new Option(p.who + " · " + p.text.slice(0, 38), i)),
  );
  source.onchange = () => {
    const p = recent[source.value];
    if (!p) return;
    $("#labBody").value = p.text.slice(0, 160);
    $("#labWhy").value = ("摘自 " + p.who + " 的发言").slice(0, 56);
    $("#labOn").checked = false;
    if (r.members.includes(p.who)) who.value = p.who;
  };
  async function change(ledgerEdit) {
    if (id !== r.id || r.updated !== current()?.updated || !panel.open) return;
    await act("ledger", { ledgerEdit, observed: r.updated });
    panel.close();
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    change({
      op: "add",
      who: who.value,
      key: $("#labKey").value,
      body: $("#labBody").value,
      reason: $("#labWhy").value,
      kind: $("#labKind").value,
      lane: $("#labLane").value,
      on: $("#labOn").checked,
    });
  };
  cards.replaceChildren();
  const n = r.posts.slice(r.since).filter((p) => p.who === "你").length;
  for (const a of r.ledger || []) {
    const d = el("section"),
      on = a.state === "on";
    d.append(
      el(
        "small",
        [
          a.who || "全体",
          a.lane === "chat" ? "聊天" : "书房",
          a.kind,
          "随成功请求发送 " + (a.uses || 0) + " 次",
          on
            ? "启用 · 剩 " + Math.max(0, 12 - n + a.start) + " 次"
            : a.state === "old"
              ? "旧版"
              : "休眠",
        ].join(" / "),
      ),
      el("h4", a.key),
      el("div", a.body),
    );
    if (a.reason) d.append(el("p", a.reason));
    if (a.state !== "old")
      d.append(
        btn(on ? "休眠" : "启用", () => {
          if (on || confirm("允许向所选模型发送这张卡？回答可被本房间看到。"))
            change({ op: on ? "sleep" : "wake", id: a.id });
        }),
      );
    d.append(
      btn("改写", () => {
        if (a.who && !r.members.includes(a.who))
          return alert("原成员已离开，请复制后另选收件人。");
        who.value = a.who;
        $("#labKind").value = a.kind;
        $("#labLane").value = a.lane;
        $("#labKey").value = a.key;
        $("#labBody").value = a.body;
        $("#labWhy").value = a.reason;
        $("#labOn").checked = false;
        $("#labBody").focus();
      }),
      btn("复制", () => navigator.clipboard.writeText(a.body)),
      btn("删除", () => {
        if (confirm("删除这张卡？旧版不会自动恢复。"))
          change({ op: "remove", id: a.id });
      }),
    );
    cards.append(d);
  }
  if (!cards.childElementCount) cards.textContent = "这个房间还没有记忆卡。";
  panel.showModal();
};
