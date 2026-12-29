// One local draft per topic, separate from the engine's line-based revision history.
function initWriting() {
  const panel = $("#writer"),
    body = $("#articleText"),
    disk = $("#writingStatus");
  const files = new Map();
  let opened;
  function status(f) {
    if (f !== opened) return;
    disk.classList.toggle("warn", !!f.error);
    disk.textContent =
      f.text.length.toLocaleString() +
      " 字符 · " +
      (f.error ||
        (f.pending
          ? "保存中…"
          : f.text !== f.saved
            ? "待保存"
            : f.revision
              ? "已保存到本机"
              : "仅本机 · 自动保存"));
    for (const name of ["#shareArticle", "#reviewArticle", "#downloadArticle"])
      $(name).disabled = !f.text.trim();
  }
  // Serialize saves per document. New input during a save is flushed afterwards.
  async function flush(f) {
    clearTimeout(f.timer);
    if (f.pending) return f.pending;
    if (f.text === f.saved && !f.error) return true;
    f.error = "";
    f.pending = (async () => {
      try {
        while (f.text !== f.saved) {
          const text = f.text;
          await act("manuscript", { id: f.id, revision: f.revision, text });
          f.revision++;
          f.saved = text;
        }
        return true;
      } catch (e) {
        f.error = "未保存 · " + e.message;
        return false;
      }
    })();
    status(f);
    const ok = await f.pending;
    f.pending = null;
    status(f);
    return ok;
  }
  function changed() {
    const f = opened;
    f.text = body.value;
    clearTimeout(f.timer);
    if (!f.composing) f.timer = setTimeout(() => flush(f), 650);
    status(f);
  }
  body.oncompositionstart = () => {
    opened.composing = true;
    clearTimeout(opened.timer);
  };
  body.oncompositionend = () => {
    if (opened) {
      opened.composing = false;
      changed();
    }
  };
  body.oninput = changed;
  body.onkeydown = (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      if (!e.isComposing) void flush(opened);
    }
  };
  function dirty(key) {
    const f = files.get(key);
    return !!f && (f.text !== f.saved || !!f.pending);
  }
  window.addEventListener("beforeunload", (e) => {
    if ([...files.keys()].some(dirty)) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  function close() {
    if (!opened) return;
    const f = opened;
    f.composing = false;
    if (dirty(f.id)) void flush(f);
    opened = null;
    body.value = "";
    panel.hidden = true;
    $("#desk").hidden = !current()?.work;
  }
  function sync(r) {
    for (const [key, f] of files)
      if (!rooms.some((x) => x.id === key)) {
        clearTimeout(f.timer);
        files.delete(key);
      }
    if (opened && (r.id !== opened.id || r.archived)) close();
    $("#write").hidden = !!r.direct || r.archived;
    $("#write").textContent = r.manuscript?.text ? "我的文稿" : "写文章";
    $("#notebook").hidden = !!r.direct;
    $("#budget option[value=light]").hidden = !!r.work;
    if (opened && !dirty(r.id) && r.manuscript?.revision > opened.revision) {
      opened.text = opened.saved = body.value = r.manuscript.text;
      opened.revision = r.manuscript.revision;
      status(opened);
    }
    recall();
  }
  function open(text) {
    const r = current();
    if (!r || r.archived || r.direct) return;
    let f = files.get(id);
    if (!f || (!dirty(id) && r.manuscript?.revision > f.revision)) {
      const saved = r.manuscript?.text ?? "";
      f = { id, revision: r.manuscript?.revision ?? 0, text: saved, saved };
      files.set(id, f);
    }
    if (
      text !== undefined &&
      f.text &&
      text !== f.text &&
      !confirm("用这份内容替换本话题的个人文稿？原稿和合稿记录会保留。")
    )
      return;
    closeApartment();
    closePrivate();
    document.body.classList.remove("open");
    opened = f;
    if (panel.hidden) {
      $("#desk").classList.remove("writingSide", "wide");
      $("#wideDesk").textContent = "展开";
      $("#toggleWriter").textContent = "边聊边写";
    }
    $("#desk").hidden = panel.hidden = false;
    body.value = text ?? f.text;
    if (text !== undefined) changed();
    status(f);
    body.focus();
    return true;
  }
  $("#write").onclick = () => {
    const r = current();
    if (!r) return;
    if (
      !r.manuscript?.text &&
      !dirty(id) &&
      r.work?.mode === "edit" &&
      !$("#editDoc").hidden
    )
      $("#editDoc").click();
    else open();
  };
  $("#toggleWriter").onclick = () => {
    const side = $("#desk").classList.toggle("writingSide");
    $("#toggleWriter").textContent = side ? "专心写" : "边聊边写";
    body.focus();
  };
  $("#saveArticle").onclick = () => flush(opened);
  $("#closeWriter").onclick = async () => {
    const f = opened;
    if ((await flush(f)) && f === opened) close();
  };
  $("#downloadArticle").onclick = () =>
    downloadDocument("我的文稿.md", body.value, false);
  $("#importArticle").onclick = () => $("#articleFile").click();
  $("#articleFile").onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (file) await load(file);
  };
  async function load(file) {
    const key = id;
    if (file.size > 160000) return alert("请使用不超过 40,000 字符的文本");
    const text = await file.text();
    if (key !== id) return;
    if (text.length > 40000 || /[\u0000\ufffd]/.test(text))
      return alert("请使用不超过 40,000 字符的 UTF-8 文本");
    open(text);
  }
  $("#reviewArticle").onclick = () => {
    if (body.value.length > 30000)
      return alert("协作改稿最多 30,000 字符，可以直接发群讨论。");
    openBrief("edit", { manuscript: body.value });
  };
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
          " 字符全文。共 " +
          team.length +
          " 次请求，不联网搜索。全文快照留在该群，仅本轮附送。";
  }
  group.onchange = recipients;
  reader.onchange = price;
  $("#shareArticle").onclick = async () => {
    const f = opened;
    if (!(await flush(f)) || f !== opened || !f.text.trim()) return;
    attachment = f.text;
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
  };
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
      if (id !== target.id) select(target.id);
      else if (
        !$("#desk").classList.contains("writingSide") ||
        innerWidth < 980
      )
        close();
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
  async function flushAll() {
    await Promise.all(
      [...files.values()].filter((f) => dirty(f.id)).map(flush),
    );
    return ![...files.keys()].some(dirty);
  }
  // A side-by-side editor can be ahead of both autosave and the server snapshot.
  function manuscript() {
    if (opened?.id === id) return body.value;
    return dirty(id) ? files.get(id).text : current()?.manuscript?.text;
  }
  return {
    open,
    close,
    sync,
    dirty,
    load,
    remember,
    recall,
    flushAll,
    manuscript,
  };
}
