const $ = (q) => document.querySelector(q);
const input = $("textarea"),
  feed = $("article"),
  state = $("#state");
let rooms = [],
  id = location.hash.slice(1),
  online = false,
  signature = "",
  freezing = false;
const drafts = new Map();
let editVersion,
  snapshot,
  quote,
  seenKey = "";
function portrait(a, role) {
  const i = el("i", a[0], a);
  const ix = Object.keys(snapshot.presets).indexOf(role) - 1;
  if (snapshot.portraits && ix >= 0) {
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
function setQuote(n) {
  quote = n;
  const box = $("#quote");
  box.replaceChildren();
  if (n === undefined) return;
  const p = current().posts[n];
  box.append(
    el("span", "回复 " + (p.name || p.who) + " · " + p.text.slice(0, 60)),
    btn("×", () => setQuote()),
  );
  input.focus();
}
function mention(a) {
  const tag = "@" + current().profiles[a].alias;
  input.value +=
    (input.value && !input.value.endsWith(" ") ? " " : "") + tag + " ";
  input.focus();
  freeze();
}
function members(r) {
  const key = r.id + JSON.stringify([r.members, r.profiles, snapshot.versions]);
  if (key === seenKey) return;
  seenKey = key;
  const people = $("#people"),
    mentions = $("#mentions");
  people.replaceChildren(el("small", "本机成员 · 点击设定人设"));
  mentions.replaceChildren();
  for (const [a, v] of Object.entries(snapshot.versions)) {
    const p = r.profiles[a],
      row = el("div", "");
    row.append(
      portrait(a, p.role),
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
    row.title = a + " · " + (v || "安装后重启服务") + " · " + p.role;
    row.onclick = settings;
    people.append(row);
    if (r.members.includes(a)) {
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
  if (id !== next) {
    modeKey = "";
    setQuote();
    for (const d of document.querySelectorAll("dialog[open]")) d.close();
  }
  drafts.set(id, input.value);
  id = next;
  history.replaceState(null, "", "#" + id);
  input.value = drafts.get(id) || "";
  document.body.classList.remove("open");
  render();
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
const events = new EventSource("/events");
events.onerror = () => {
  online = false;
  $("#online").textContent = "重连中";
  if (
    location.protocol === "https:" &&
    events.readyState === EventSource.CLOSED
  )
    location.replace("/");
  $("#send").disabled = true;
};
events.onmessage = (e) => {
  snapshot = JSON.parse(e.data);
  rooms = snapshot.rooms;
  online = true;
  $("#online").textContent =
    location.protocol === "https:" ? "● 手机已连接" : "● 本地已连接";
  $("#send").disabled = false;
  if (!current()) select(rooms[0].id);
  else render();
};
let modeKey = "";
function render() {
  const r = current();
  if (!r) return;
  if (modeKey !== r.id + r.free) {
    modeKey = r.id + r.free;
    $("#budget").value = r.free ? "free" : "group";
    hint();
  }
  members(r);
  workView(r);
  $("nav").replaceChildren(
    ...rooms.map((room) => {
      const b = el(
        "button",
        (["busy", "wait"].includes(room.phase) ? "●  " : "") + room.title,
        room === r ? "active" : "",
      );
      b.onclick = () => select(room.id);
      return b;
    }),
  );
  $("#title").textContent = r.title;
  const key =
    id +
    "/" +
    r.posts.length +
    "/" +
    r.since +
    "/" +
    working(r) +
    "/" +
    r.members.join(",");
  const scroll = $("section");
  const follow =
    !signature.startsWith(id + "/") ||
    scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 70 ||
    r.posts.at(-1)?.who === "你";
  if (key !== signature) {
    signature = key;
    feed.replaceChildren();
    if (!r.posts.length) {
      feed.append($("template").content.cloneNode(true));
      if (!r.members.some((a) => snapshot.versions[a])) {
        const title = feed.querySelector("h1");
        title.textContent = "先请一位 AI 入座吧";
        const local = location.protocol === "http:";
        title.nextElementSibling.textContent = local
          ? "有 API Key 就能直接添加成员。已安装并登录 CLI？退出 Agent Pub 后重新打开即可检测。"
          : "请先在电脑上配置成员。";
        const ideas = $("#ideas");
        ideas.replaceChildren();
        if (local)
          ideas.append(btn("＋ 添加 API 成员", () => $("#api").click()));
        if (Object.values(snapshot.versions).some(Boolean))
          ideas.append(btn("选择已有成员", settings));
      } else
        for (const b of document.querySelectorAll("#ideas button"))
          b.onclick = () => {
            input.value = b.textContent;
            input.focus();
          };
    }
    for (const [index, post] of r.posts.entries()) {
      const msg = el("div", "", "msg"),
        body = el("div", "");
      const head = el("b", post.name || post.who);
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
          (q.name || q.who) + " · " + q.text.slice(0, 100),
          () => {
            const source = feed.querySelectorAll(".msg")[post.quote];
            source.scrollIntoView({ block: "center" });
            source.animate(
              [
                { backgroundColor: "#f7e3b8" },
                { backgroundColor: "transparent" },
              ],
              1400,
            );
          },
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
      } else body.append(el("div", post.text, "text"));
      if (post.evidence?.used) body.append(sourceList(post.evidence));
      else if (post.evidence && r.work && post.text.startsWith("【独立思考】"))
        body.append(el("small", "未观察到搜索调用", "noLookup"));
      const controls = el("div", "", "messageTools");
      controls.append(
        btn("回复", () => setQuote(index)),
        btn("记住", async () => {
          if (
            confirm(
              "把这条消息的前 360 字加入本群记忆？这会结束当前接力，之后群成员都能看到。",
            )
          )
            await act("pin", { index });
        }),
      );
      if (r.members.includes(post.who))
        controls.append(
          btn("@" + r.profiles[post.who].alias, () => mention(post.who)),
        );
      if (!working(r)) body.append(controls);

      msg.append(
        portrait(post.who, post.role || r.profiles[post.who]?.role),
        body,
      );
      if (index === r.since && index)
        feed.append(el("small", "从这里开始新记忆", "divider"));
      feed.append(msg);
    }
    if (follow) {
      scroll.scrollTop = feed.scrollHeight;
      $("#latest").hidden = true;
    } else $("#latest").hidden = false;
  }
  statusBar();
  freeze();
}
function freeze() {
  if (
    input.value.trim() &&
    (current()?.phase === "wait" ||
      (current()?.free && current()?.phase === "busy")) &&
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
  const next = r.profiles[r.next]?.alias || r.next;
  const label =
    working(r) && phase === "busy"
      ? until > Date.now()
        ? "等待调用额度 · " + Math.ceil((until - Date.now()) / 1000) + " 秒"
        : r.work.stage +
          " · " +
          r.active.map((a) => r.profiles[a]?.alias || a).join("、")
      : phase === "busy"
        ? r.free
          ? (r.active ?? []).map((a) => r.profiles[a].alias).join("、") +
            " 正在输入…"
          : next +
            " 正在思考 · " +
            Math.max(0, Math.floor((Date.now() - r.updated) / 1000)) +
            " 秒"
        : phase === "wait"
          ? r.burst
            ? next + " 正在输入…"
            : next +
              " 将在 " +
              Math.max(0, Math.ceil((until - Date.now()) / 1000)) +
              " 秒后发言"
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
  if (phase === "busy" || phase === "wait") control("暂停", "pause");
  if (phase === "wait" || phase === "paused")
    control(phase === "wait" ? "立即发言" : "继续", "continue");
  if (left && r.members.length > 1)
    control(r.free ? "跳过 " + next : "跳过", "skip");
  if (left || working(r)) control("结束", "stop");
}
setInterval(() => {
  if (["wait", "busy"].includes(current()?.phase)) statusBar();
}, 1000);
// Some IMEs dispatch compositionend before the Enter keydown (notably Safari).
let composing = false,
  justCommitted = -Infinity;
let strict = localStorage.getItem("pub.shortcut") === "modifier";
const shortcut = $("#shortcut");
function showShortcut() {
  shortcut.textContent = strict ? "⌘ / Ctrl + 回车发送" : "回车发送";
  shortcut.title = "点击切换发送方式";
}
showShortcut();
shortcut.onclick = () => {
  strict = !strict;
  localStorage.setItem("pub.shortcut", strict ? "modifier" : "enter");
  showShortcut();
  input.focus();
};
input.oninput = freeze;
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
  if (working(current())) {
    $("#hint").textContent = current().work.blind
      ? "独立终审期间不接受补充要求"
      : "发送补充要求会重跑当前阶段";
    return;
  }
  const value = $("#budget").value;
  $("#hint").textContent =
    value === "free"
      ? "同时思考，谁快谁发，最多调用 6 次"
      : value === "group"
        ? "不点名全员各答一次，@ 谁就谁答"
        : value === "0"
          ? "本次不调用模型"
          : value === "1"
            ? "本次只请一位成员回复"
            : "本次最多 " + value + " 条回复";
}
$("#budget").onchange = hint;
$("form").onsubmit = async (e) => {
  e.preventDefault();
  if (composing) return;
  const text = input.value.trim();
  if (!text || !online || input.disabled) return;
  const target = id;
  const mode = $("#budget").value;
  input.disabled = true;
  input.value = "";
  try {
    await act("send", {
      text,
      web: !$("#chatLookup").hidden && $("#chatWeb").checked,
      budget: ["free", "group"].includes(mode) ? mode : Number(mode),
      quote,
    });
    if (id === target) {
      $("#chatWeb").checked = false;
      setQuote();
      $("#budget").value =
        mode === "free" || (mode === "0" && current()?.free) ? "free" : "group";
      hint();
    }
  } catch (err) {
    if (id === target) input.value = text;
    else drafts.set(target, text);
    throw err;
  } finally {
    input.disabled = false;
    input.focus();
  }
};
$("#new").onclick = async () => select(await act("new"));
$("#menu").onclick = () => document.body.classList.toggle("open");
$("#delete").onclick = async () => {
  if (confirm("删除此话题的本地记录？各 CLI 的会话记录会保留。"))
    select(await act("delete"));
};
$("#export").onclick = () => {
  const link = el("a", "");
  link.download = "agent-pub-" + id + ".txt";
  link.href = URL.createObjectURL(
    new Blob(
      [
        current()
          .posts.map(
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
};

function settings() {
  const r = current(),
    cards = $("#cards");
  editVersion = r.updated;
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
    check.disabled = !v;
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
    role.onchange = () => {
      desc.textContent = snapshot.presets[role.value];
      head.children[1].replaceWith(portrait(a, role.value));
      status.textContent = role.value;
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
    card.append(head, line, desc, style, label);
    cards.append(card);
  }
  $("#asDefault").checked = false;
  $("#memory").value = r.memory;
  $("#panel").showModal();
}
$("#settings").onclick = settings;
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
      "清空群记忆，结束接力，之后从空白会话开始？旧消息及厂商记录会保留。",
    )
  )
    return;
  await act("forget");
  $("#panel").close();
};
$("#summary").onclick = () => {
  if (input.value.trim() && !confirm("替换正在编辑的草稿？")) return;
  input.value = "请总结当前话题，分别列出共识、分歧和待办。没提到的不要编造。";
  $("#budget").value = "1";
  hint();
  freeze();
  input.focus();
};
$("#more").onclick = () => {
  $("#invitation").hidden = true;
  $("#answer").value = "";
  $("#tools").showModal();
};
$("#rename").onclick = async () => {
  const text = prompt("新话题名称", current().title);
  if (text?.trim()) await act("rename", { text });
  $("#tools").close();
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
$("#mobile").hidden = location.protocol === "https:";
$("#phone").onclose = () => {
  $("#phone pre").textContent = "";
};
$("#mobile").onclick = () => {
  $("#phone pre").textContent = "";
  $("#phone").showModal();
};
for (const mode of ["pair", "revoke"])
  $("#" + mode).onclick = async () => {
    const res = await fetch("/mobile", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Mode": mode },
      body: "{}",
    });
    $("#phone pre").textContent = (await res.json()).message;
  };

$("#latest").onclick = () => {
  $("section").scrollTop = feed.scrollHeight;
  $("#latest").hidden = true;
};
$("section").onscroll = () => {
  const s = $("section");
  if (s.scrollHeight - s.scrollTop - s.clientHeight < 70)
    $("#latest").hidden = true;
};

const apiForm = $("#apiForm");
$("#api").hidden = location.protocol === "https:";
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
      el("b", name + " · " + p.model),
      el(
        "p",
        "今日 " +
          p.calls +
          " / " +
          p.daily +
          " 次 · 已报告 " +
          p.tokens +
          " tokens · 上下文 " +
          p.context +
          " 字",
      ),
    );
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
  data.daily = Number(data.daily);
  data.context = Number(data.context);
  $("#addApi").disabled = true;
  try {
    await manageApi({ ...data, action: "add" });
    $("#providers").close();
    for (let i = 0; i < 30 && !snapshot.api?.[data.name]; i++)
      await new Promise((resolve) => setTimeout(resolve, 50));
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
$("#modes").hidden = location.protocol !== "http:";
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
function openBrief(mode) {
  // A jury is a single-reader snapshot. Start new group tasks at its source.
  const parent = current()?.work?.blind?.parent;
  if (parent && rooms.some((r) => r.id === parent)) select(parent);

  const r = current(),
    w = r.work,
    edit = mode === "edit";
  workMode = mode;
  $("#searchBox").hidden = true;
  $("#researchBox").hidden = edit;
  $("#researchWeb").checked = false;
  $("#kind").textContent = edit ? "协作改稿" : "圆桌讨论";
  $("#workTitle").value = w?.title || "";
  $("#goal").value =
    input.value.trim().slice(0, 2000) ||
    (edit
      ? "保留作者的立场和语气，修补论证断点，改善开头和段落衔接。不添加事实或经历。"
      : "");
  $("#goal").placeholder = "这次希望讨论什么？希望得到什么判断？";
  $("#source").value = w ? docVersion(w) : "";
  $("#sourceFile").value = "";
  $("#sourceLabel").textContent = edit ? "原稿" : "参考材料（可选）";
  const summary = w?.results.find((x) => x.stage === "圆桌纪要")?.text;
  $("#background").value = (
    summary ||
    r.posts
      .slice(r.since)
      .map((p) => (p.name || p.who) + " · " + p.text)
      .join("\n")
  ).slice(-8000);
  $("#include").checked = !!summary;
  $("#include").disabled = !$("#background").value;
  $("#background").hidden = !summary;
  $("#leaderLabel").textContent = edit ? "主编" : "主持人";
  $("#passes").hidden = !edit;
  $("#leader").replaceChildren();
  $("#seats").replaceChildren();
  for (const [i, who] of r.members.entries()) {
    const alias = r.profiles[who].alias;
    const roles = edit
      ? ["整体取舍和文风", "逻辑漏洞与反例", "叙事节奏与结构", "普通读者体验"]
      : ["核心论点与依据", "反例与隐含假设", "可行性与影响", "普通读者视角"];
    const row = el("div", "", "seat"),
      check = el("input", ""),
      label = el("label", ""),
      role = el("input", "");
    check.type = "checkbox";
    check.checked = i < 4;
    label.append(check, alias);
    role.value = roles[i] || "独立补充";
    role.setAttribute("aria-label", alias + " 分工");
    role.maxLength = 100;
    row.dataset.who = who;
    row.append(label, role);
    $("#seats").append(row);
  }
  estimate();
  document.body.classList.remove("open");
  $("#brief").showModal();
  $("#brief").scrollTop = 0;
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
    ? "所选成员暂不支持原生检索。"
    : $("#researchWeb").checked
      ? "首轮检索，讨论时按需补查。关键词可能来自所附材料，私密文稿请关闭。服务商可能计费。" +
        (available.length < n ? " 未支持的成员只参与讨论。" : "")
      : "只用现有材料。";
  const size = $("#source").value.length;
  $("#sourceCount").textContent = size.toLocaleString() + " / 30,000 字符";
  $("#background").hidden = !$("#include").checked;
  $("#estimate").textContent =
    (edit
      ? "独立审稿 → 主编合稿 → 交叉验收"
      : "独立思考 → 交叉讨论 → 圆桌纪要") +
    " · " +
    n +
    " 人 · 预计最多 " +
    (edit ? n - 1 + n * Number($("#passes").value) : n * 2 + 1) +
    " 次调用";
  const issue =
    n < 2 || n > 6
      ? "请选择 2–6 位成员"
      : !$("#goal").value.trim()
        ? "请填写目标"
        : edit && !$("#source").value.trim()
          ? "请导入或粘贴原稿"
          : size > 30000
            ? "材料超过 30,000 字符"
            : team.some((s) => !s.role)
              ? "请填写分工"
              : "";
  $("#runWork").disabled = !!issue;
  $("#runWork").textContent = issue || (edit ? "开始协作" : "开始圆桌");
}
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
$("#solutions").onclick = () => {
  openBrief("round");
  workMode = "solutions";
  $("#researchWeb").checked = true;
  $("#searchBox").hidden = !snapshot.canSearch;
  $("#searchBox").open = false;
  $("#searchBox").dataset.token = String(Date.now());
  $("#keywords").value = "";
  $("#lookup").textContent = "搜索并附上";
  $("#lookupNote").textContent = "另用配置的搜索服务补充最多六条摘要。";
  $("#kind").textContent = "找方案 · 圆桌";
  $("#goal").placeholder = "想解决什么问题？有哪些时间、预算或人手限制？";
  $("#sourceLabel").textContent = "补充材料（可选）";
  if (current().work) {
    $("#source").value = "";
    $("#workTitle").value = "";
  }
  $("#include").checked = false;
  const roles = [
    "寻找不同路径，比较成本和收益",
    "挑战假设，找出失败条件",
    "用最小试验验证可行性",
    "从使用者角度比较体验和代价",
  ];
  document
    .querySelectorAll(".seat")
    .forEach(
      (row, i) =>
        (row.lastChild.value =
          snapshot.research[row.dataset.who] || roles[i] || "补充替代方案"),
    );
  estimate();
};
$("#round").onclick = () => openBrief("round");
$("#edit").onclick = () => openBrief("edit");
$("#brief").oninput = (e) => {
  if (e.target !== $("#leader")) estimate();
};
$("#sourceFile").onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  if (file.size > 125000)
    return alert("文件太大，请使用不超过 30,000 字符的文本");
  const text = await file.text();
  if (text.includes("\u0000") || text.includes("\ufffd"))
    return alert("请使用 UTF-8 文本");
  $("#source").value = text;
  $("#workTitle").value = file.name.replace(/\.[^.]+$/, "").slice(0, 80);
  estimate();
};
$("#runWork").onclick = async () => {
  const goal = $("#goal").value.trim(),
    source = $("#source").value;
  const title =
    $("#workTitle").value.trim() ||
    (
      (workMode === "solutions" ? goal : source)
        .trim()
        .split("\n")[0]
        .replace(/^#+\s*/, "") || goal
    ).slice(0, 40);
  $("#runWork").disabled = true;
  try {
    const next = await act("work", {
      work: {
        mode: workMode === "solutions" ? "round" : workMode,
        goal,
        solutions: workMode === "solutions",
        web:
          !$("#researchBox").hidden &&
          !$("#researchWeb").disabled &&
          $("#researchWeb").checked,
        title,
        source,
        lead: $("#leader").value,
        seats: selectedSeats(),
        rounds: Number($("#passes").value),
        context: $("#include").checked ? $("#background").value : "",
      },
    });
    $("#brief").close();
    select(next);
  } finally {
    $("#runWork").disabled = false;
  }
};
$("#wideDesk").onclick = () => {
  const wide = $("#desk").classList.toggle("wide");
  $("#wideDesk").textContent = wide ? "还原" : "展开";
};
$("#hideDesk").onclick = () => ($("#desk").hidden = true);
$("#showDesk").onclick = () => ($("#desk").hidden = !$("#desk").hidden);
function workView(r) {
  const w = r.work,
    busy = working(r);
  if (deskId !== r.id) {
    deskId = r.id;
    $("#chatWeb").checked = false;
    $("#wideDesk").textContent = "展开";
    $("#desk").classList.remove("wide");
    docKey = "";
    $("#desk").hidden = !w || innerWidth < 980;
  }
  $("#showDesk").hidden = !w;
  $("#chatLookup").hidden = !!w || !r.members.some((a) => snapshot.research[a]);
  $("form").hidden = Boolean(w?.blind && busy);
  $("#summary").hidden = busy;
  $("#settings").hidden = busy;
  document.body.classList.toggle("inTask", busy);
  input.maxLength = busy ? 1500 : 3000;
  input.placeholder = busy
    ? "补充作者要求，发送后重跑当前阶段…"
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
  $("#progress").hidden = !busy;
  $("#progress").textContent =
    w.status === "paused"
      ? "已暂停 · 继续时保留已交结果"
      : w.blind
        ? "第 " + w.round + " / 2 次匿名评阅 · 两次完成后揭晓"
        : groupStage
          ? "已交 " +
            (total - r.active.length) +
            " / " +
            total +
            " 份 · 收齐后一起公开"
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
        " 轮\n\n" +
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
          openBrief("edit");
          if (!isNaN(Number(n)) || n === "final") $("#source").value = text;
          else if (n === "summary" && w.solutions) $("#source").value = text;
          estimate();
        }),
      );
  }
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
    const link = el("a", "");
    const label = full
      ? "全文对比"
      : preview
        ? "定稿预览"
        : $("#viewDoc").selectedOptions[0].text;
    link.download = w.title + "-" + label + (full ? ".html" : ".md");
    link.href = URL.createObjectURL(
      new Blob([full ? exportComparison(w.title) : download()], {
        type: full ? "text/html;charset=utf-8" : "text/markdown;charset=utf-8",
      }),
    );
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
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
