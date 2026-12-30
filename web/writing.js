// Sharing and local reminders. The study owns all manuscript editing.
function initWriting() {
  function sync(r) {
    $("#notebook").hidden = !!r.direct;
    $("#budget option[value=light]").hidden = !!r.work;
    recall();
  }
  const sheet = $("#shareSheet"),
    group = $("#articleGroup"),
    reader = $("#articleReader"),
    cost = $("#articleCost"),
    send = $("#sendArticle");
  let destinations, attachment;
  function recipients() {
    const r = destinations.find((r) => r.id === group.value);
    reader.replaceChildren();
    if (r) {
      reader.add(new Option("全群各读一次（" + r.members.length + " 位）", ""));
      for (const a of r.members)
        reader.add(new Option("只请 " + r.profiles[a].alias, a));
    }
    price();
  }
  function price() {
    const r = destinations.find((r) => r.id === group.value);
    const team = r ? (reader.value ? [reader.value] : r.members) : [];
    send.disabled = !team.length || team.some((a) => !snapshot.versions[a]);
    cost.textContent = !r
      ? "请先选择空闲的普通群聊。"
      : send.disabled
        ? "请选一位已连接的成员。"
        : team.map((a) => r.profiles[a].alias).join("、") +
          " 将各收到 " +
          attachment.length.toLocaleString() +
          " 字符" +
          shareScope +
          "。共 " +
          team.length +
          " 次请求，不联网搜索。" +
          shareScope +
          "快照留在该群，仅本轮附送。";
  }
  group.onchange = recipients;
  reader.onchange = price;
  let onShared, shareScope;
  function share(text, done, scope = "全文") {
    shareScope = scope;
    send.textContent = "发送" + scope;
    onShared = done;
    attachment = text;
    const excerpt = $("#shareExcerpt");
    excerpt.hidden = scope !== "选段";
    excerpt.textContent = excerpt.hidden ? "" : text;
    destinations = rooms.filter(
      (r) =>
        !r.work &&
        !r.direct &&
        !r.archived &&
        r.phase === "idle" &&
        r.members.length,
    );
    group.replaceChildren(new Option("选择群聊", ""));
    for (const r of destinations)
      group.add(new Option((r.id === id ? "当前群 · " : "") + r.title, r.id));
    if (destinations.some((r) => r.id === id)) group.value = id;
    $("#articleQuestion").value =
      "读完觉得哪儿最打动你，哪儿没说服你？说说具体理由，先不用改稿。";
    recipients();
    sheet.showModal();
  }
  send.onclick = async () => {
    const target = destinations.find((r) => r.id === group.value),
      text = $("#articleQuestion").value.trim();
    if (!text) return $("#articleQuestion").focus();
    if (!target || send.disabled) return;
    send.disabled = true;
    try {
      await act("feedback", {
        id: target.id,
        observed: target.updated,
        article: attachment,
        reader: reader.value,
        text,
      });
      sheet.close();
      onShared?.(target.id);
      if (id !== target.id) select(target.id);
    } finally {
      send.disabled = false;
    }
  };

  // Local reminders are never injected into a model prompt. Insert only on click.
  function recall() {
    const box = $("#recall");
    box.replaceChildren();
    const normalize = (text) => text.normalize("NFKC").toLowerCase().trim();
    const value = normalize(input.value);
    if (!current()?.work && !current()?.direct && value) {
      const hits = new Map();
      for (const note of snapshot.notebook.notes) {
        const text = normalize(note.text);
        if (value.includes(text)) continue;
        const keys = normalize(note.key)
          .split(/[,、;|]+/)
          .map(normalize);
        const score = Math.max(
          0,
          ...keys.map((key) =>
            key && value.includes(key)
              ? key.length + (value === key ? 100 : 0)
              : 0,
          ),
        );
        if (score && score > (hits.get(text)?.score ?? 0))
          hits.set(text, { note, score });
      }
      const matches = [...hits.values()]
        .sort((a, b) => b.score - a.score)
        .slice(0, 2)
        .map((hit) => hit.note);
      if (matches.length) box.append(el("small", "备忘 · 点击填入"));
      for (const n of matches) {
        const b = btn(n.text.slice(0, 26), () => {
          const message = input.value + "\n" + n.text;
          if (message.length > input.maxLength)
            return alert("消息太长，无法插入备忘");
          input.value = message;
          input.dispatchEvent(new Event("input"));
          input.focus();
        });
        b.title = n.text;
        box.append(b);
      }
    }
    box.hidden = !box.childElementCount;
  }
  const list = $("#memoList"),
    memo = $("#memoSheet");
  let revision;
  function row(n = { key: "", text: "" }) {
    const item = el("div", ""),
      line = el("div", "", "deskLine"),
      key = el("input", ""),
      text = el("textarea", "");
    key.placeholder = "触发词，至少两个字";
    key.setAttribute("aria-label", "备忘关键词");
    key.maxLength = 32;
    key.value = n.key;
    text.maxLength = 240;
    text.rows = 2;
    text.value = n.text;
    text.setAttribute("aria-label", "备忘内容");
    text.placeholder = "只记一句有用的，下次自己选要不要发。";
    line.append(
      key,
      btn("移除", () => item.remove()),
    );
    item.append(line, text);
    list.append(item);
    return key;
  }
  function notebook(seed) {
    $("#preferencesPanel").close();
    revision = snapshot.notebook.revision;
    list.replaceChildren();
    snapshot.notebook.notes.forEach(row);
    const key =
      seed || !list.childElementCount
        ? row({ key: "", text: seed || "" })
        : null;
    memo.showModal();
    key?.focus();
  }
  $("#notebook").onclick = () => notebook();
  $("#addMemo").onclick = () => row().focus();
  $("#saveMemos").onclick = async () => {
    const notes = Array.from(list.children, (item) => ({
      key: item.querySelector("input").value.trim(),
      text: item.querySelector("textarea").value.trim(),
    })).filter((n) => n.key || n.text);
    await act("notebook", { revision, notes });
    memo.close();
  };
  function remember(r, post) {
    const sheet = $("#rememberSheet"),
      field = $("#rememberText");
    field.value = post.text.slice(0, 360);
    $("#toNotebook").hidden = !!r.direct;
    $("#rememberSheet p").textContent = r.direct
      ? "这条记忆只用于本次私聊，保存会结束当前任务。"
      : "记在本话题会结束当前接力，之后普通聊天会带上。存为本地备忘则只在输入关键词时提醒。";
    $("#toNotebook").onclick = () => {
      if (field.value.length > 240) return alert("请先精简到 240 字符内");
      sheet.close();
      notebook(field.value);
    };
    $("#rememberHere").textContent = r.direct ? "记在本次私聊" : "记在本话题";
    $("#rememberHere").onclick = async () => {
      if (!field.value.trim()) return field.focus();
      const memory = [
        r.memory,
        (post.name || post.who) + "：" + field.value.trim(),
      ]
        .filter(Boolean)
        .join("\n");
      if (memory.length > 1600)
        return alert("本话题记忆已满，请先在成员与人设中整理");
      await act("configure", {
        observed: r.updated,
        members: r.members,
        profiles: r.profiles,
        memory,
      });
      sheet.close();
    };
    sheet.showModal();
  }
  return { sync, remember, recall, share };
}
