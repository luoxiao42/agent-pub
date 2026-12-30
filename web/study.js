// Books live outside the room event stream. Only explicitly requested excerpts leave the shelf.
if (!inPanel)
  window.study = (() => {
    const root = el("div", "");
    root.id = "study";
    root.hidden = true;
    root.innerHTML = `
 <div id="books">
 <div class="bookBar"><button id="leaveShelf">← 回酒馆</button><span class="grow"></span><button id="loadBook">导入文稿</button><input type="file" hidden id="bookFile" accept=".txt,.md,.markdown"><button class="ink" id="addBook">＋ 新文章</button></div>
 <div class="shelfPage"><div class="kicker">AGENT PUB　/　书房</div><h1>我的书房</h1>
 <div class="bookBar"><div id="bookTabs"></div><input type="search" id="findBook" maxlength="500" placeholder="搜索标题、正文、素材和批注…" aria-label="搜索文章"></div><div id="bookNotice" role="status" hidden></div><div id="bookList"></div></div></div>
 <div id="studio" hidden>
 <div class="bookBar" id="studyTop"><button id="shelf">‹ 书架</button><button id="toPub">回酒馆</button><button id="focusBook" aria-pressed="false">专注写作</button><span class="grow"></span><button id="beside" aria-expanded="false">聊天</button><button id="saveBook">已保存</button><button id="starBook" title="收藏"></button>
 <select id="bookMenu" aria-label="文稿操作"><option value="">更多</option><option value="cover">添加或更换封面</option><option value="notes">素材与批注</option><option value="rooms">关联话题</option><option value="versions">历史版本</option><option value="published">标记 / 取消已发表</option><option value="group">发群里听意见</option><option value="export">下载 Markdown</option><option value="html">下载图文网页</option><option value="trash">移到回收站</option></select>
 <button id="reviewArticle">全文审稿</button><button id="studyPhone">手机预览</button><button class="ink" id="toX">𝕏 排版</button></div>
 <div id="bookTools"></div>
 <div class="bookLayout">
 <div id="bookScroll"><div id="pageBook">
 <div id="coverSlot"></div>
 <textarea id="bookTitle" rows="1" maxlength="500" placeholder="无题" aria-label="文章标题"></textarea>
 <div id="bookEditor"></div><div id="pins"></div>
 <div id="bookCount"></div>
 </div></div><div id="marginBook" hidden></div></div>
 <input type="file" hidden id="insertFile" accept="image/jpeg,image/png,image/webp">
 </div>
 <div id="xQueue" hidden><div class="bookBar"><b>𝕏　排版助手</b><span class="grow"></span><button id="quitQueue">回书房 ×</button></div>
 <small id="queueHint"></small><label><input type="checkbox" id="onePara"> 每段单独复制</label><div id="steps"></div><div class="bookBar"><button id="prevStep">上一步</button><button id="copyStep" class="ink">复制当前</button><button id="nextStep">复制下一项</button></div><button id="allText">一次复制正文（不含图片）</button><small id="copyStatus" role="status"></small></div>`;
    document.body.append(root);
    const q = (s) => root.querySelector("#" + s);

    const studio = q("studio"),
      scroll = q("bookScroll"),
      margin = q("marginBook"),
      title = q("bookTitle"),
      tools = q("bookTools"),
      saveLabel = q("saveBook");
    let book,
      ed,
      loading,
      changed = 0,
      saved = 0,
      pending,
      timer,
      filter = "",
      searchNo = 0,
      mode = "",
      isCover = false,
      uploading = 0,
      asking = 0;
    const draftIds = new Map(),
      scratch = new Map(),
      anchors = new Set();
    let draftNo = 0,
      scratchKey = "",
      syncTarget,
      showDone = false;
    function draftField(field, key) {
      const k = scratchKey + ":" + key;
      if (scratch.has(k)) field.value = scratch.get(k);
      field.oninput = () => scratch.set(k, field.value);
      return () => scratch.delete(k);
    }
    const safeImage = (s) => /^\/book-image\/[a-f0-9]{64}$/.test(s);
    const api = async (op, p = {}, signal) => {
      const r = await fetch("/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op, ...p }),
        signal,
      });
      if (!r.ok) throw Error(await r.text());
      return r.json();
    };
    const stamp = (t) =>
      new Date(t).toLocaleString("zh-CN", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    let pinFrame;
    // Keep comments outside the editable DOM so they never enter copied text.
    function layoutPins() {
      cancelAnimationFrame(pinFrame);
      pinFrame = requestAnimationFrame(() => {
        const box = q("pins");
        box.replaceChildren();
        if (
          !ed ||
          ed.isDestroyed ||
          root.hidden ||
          studio.hidden ||
          root.classList.contains("focused") ||
          root.classList.contains("preview")
        )
          return;
        const origin = box.getBoundingClientRect().top;
        const anchors = book.data.notes
          .filter((n) => !n.done && located(n))
          .map((note) => ({
            note,
            top: ed.view.coordsAtPos(note.from).top - origin,
          }))
          .sort((a, b) => a.top - b.top);
        let group;
        for (const { note, top } of anchors) {
          if (!group || top - group.top > 28) {
            const list = [];
            const b = btn("", () => {
              side("段落批注");
              for (const n of list) reaction(n);
            });
            b.style.top = top + "px";
            box.append(b);
            group = { list, b, top };
          }
          group.list.push(note);
          group.b.textContent = group.list.length;
          group.b.title =
            "段落批注 · " + group.list.map((n) => n.who).join("、");
        }
      });
    }
    new ResizeObserver(layoutPins).observe(q("pageBook"));
    function mark() {
      layoutPins();
      changed++;
      saveLabel.textContent = "待保存";
      clearTimeout(timer);
      timer = setTimeout(() => flush().catch(() => {}), 600);
    }
    function data() {
      return {
        ...book.data,
        // Reconnect late replies to their original ranges after leaving a draft.
        pendingReads: [...turns]
          .filter(([, t]) => t.book === book)
          .map(([key, { room, ref }]) => ({ key, room, ref })),
        bodyOnly: true,
        title: title.value,
        doc: ed.getJSON(),
        pos: ed.state.selection.from,
        scroll: scroll.scrollTop,
      };
    }
    async function flush() {
      if (!book) return;
      if (pending) return pending;
      clearTimeout(timer);
      pending = (async () => {
        while (changed !== saved) {
          const n = changed,
            d = data();
          if (
            !book.id &&
            !title.value.trim() &&
            !ed.getText().trim() &&
            !d.cover &&
            !d.assets.length &&
            !d.notes.length &&
            !ed.getHTML().includes("<img") &&
            !ed.getHTML().includes("<hr")
          ) {
            saved = n;
            continue;
          }
          saveLabel.textContent = "保存中…";
          const row = await api("save", {
            id: book.id,
            rev: book.rev,
            room: book.id ? undefined : book.room,
            data: JSON.stringify(d),
            body: plain(ed.state.doc).trim(),
          });
          if (!book.id) draftIds.set(row.id, scratchKey);
          Object.assign(book, row);
          saved = n;
          localStorage.setItem("lastBook", row.id);
        }
        saveLabel.textContent = book.id ? "已保存" : "写下内容后自动保存";
        saveLabel.title = "";
        if (root.hidden && $("#studyOpen").textContent.includes("未保存"))
          $("#studyOpen").textContent = "回书房";
      })();
      try {
        await pending;
      } catch (e) {
        saveLabel.textContent = "未保存 · 重试";
        saveLabel.title = e.message;
        if (root.hidden) $("#studyOpen").textContent = "回书房 · 未保存";
        throw e;
      } finally {
        pending = null;
      }
    }
    window.addEventListener("beforeunload", (e) => {
      if (changed !== saved || uploading) {
        e.preventDefault();
        e.returnValue = "";
      }
    });
    window.addEventListener("blur", () => {
      if (changed !== saved) flush().catch(() => {});
    });
    saveLabel.onclick = flush;
    const direct = $("#bookDirect"),
      chatBar = $("#bookChatBar");
    let readerList = "",
      composingBook,
      queued;
    const turns = new Map();
    function active(room) {
      return (
        !root.hidden &&
        !studio.hidden &&
        root.classList.contains("split") &&
        room === (sideId || id)
      );
    }
    function chatControls() {
      if (!snapshot) return;
      const open = root.classList.contains("split");
      chatBar.hidden = !open;
      q("beside").textContent = open ? "收起聊天" : "聊天";
      q("beside").setAttribute("aria-expanded", String(open));
      const people = Object.keys(snapshot.versions)
        .filter((a) => snapshot.versions[a])
        .map((a) => [a, current()?.profiles[a]?.alias || a]);
      const groupName = "群聊 · " + (current()?.title || "当前话题");
      const key = JSON.stringify([groupName, people]);
      if (key !== readerList) {
        readerList = key;
        direct.replaceChildren(
          new Option(groupName, ""),
          ...people.map(([a, name]) => new Option("私聊 · " + name, a)),
        );
      }
      direct.value = sideId
        ? rooms.find((r) => r.id === sideId)?.direct || ""
        : "";
      refreshClip();
    }
    function refreshClip() {
      refreshBookQuote();
      panel?.contentWindow?.privateView?.refreshBookQuote();
    }
    function split(on, suspend = false) {
      if (on) margin.hidden = true;
      if (!on && !suspend) {
        queued = null;
        cancelDraft();
      }
      root.classList.toggle("split", on);
      document.body.classList.toggle("withStudy", on);
      if (!on && !suspend && sideId) closePrivate();
      chatControls();
    }
    function privateClosed() {
      if (!root.hidden && root.classList.contains("split")) split(false);
    }
    async function openChat() {
      if (current()?.work || current()?.archived) {
        const normal = rooms.find((r) => !r.work && !r.direct && !r.archived);
        const target = normal?.id || (await act("new"));
        if (root.hidden || studio.hidden) return;
        select(target);
      }
      split(true);
    }
    direct.onchange = async () => {
      const who = direct.value,
        source = book;
      const previous = composingBook;
      const carry =
        previous && !previous.manual
          ? {
              kind: previous.kind,
              text: sideId ? undefined : previous.field.value,
            }
          : null;
      cancelDraft();
      try {
        if (!who) {
          closePrivate();
          await openChat();
        } else await privateChat(who, direct);
        if (
          root.hidden ||
          studio.hidden ||
          source !== book ||
          root.classList.contains("focused")
        ) {
          if (sideId) closePrivate();
          return;
        }
        if (who && !sideId) return;
        if (carry) queued = carry;
        split(true);
        if (!who) input.focus();
      } finally {
        chatControls();
      }
    };
    const focusButton = q("focusBook");
    let restoreSplit = false;
    function focusMode(on) {
      if (on === root.classList.contains("focused")) return;
      quick.hidden = true;
      if (on) {
        restoreSplit = root.classList.contains("split");
        split(false, true);
      } else if (restoreSplit && !matchMedia("(max-width:900px)").matches) {
        split(true);
      } else {
        cancelDraft();
        if (sideId) closePrivate();
      }
      root.classList.toggle("focused", on);

      focusButton.textContent = on ? "退出专注" : "专注写作";
      focusButton.setAttribute("aria-pressed", String(on));
      focusButton.title = on ? "退出专注（Esc）" : "收起聊天、侧栏和工具栏";
      layoutPins();
    }
    function toggleFocus() {
      const inTitle = document.activeElement === title;
      focusMode(!root.classList.contains("focused"));
      fit();
      if (inTitle) title.focus();
      else
        ed.chain()
          .focus(null, { scrollIntoView: false })
          .scrollIntoView()
          .run();
    }
    focusButton.onmousedown = (e) => e.preventDefault();
    focusButton.onclick = toggleFocus;
    function visible() {
      document.body.classList.remove("open");
      closeApartment();
      closePrivate();
      root.hidden = false;
    }
    function leave() {
      if (root.hidden) return;
      quick.hidden = true;
      bookmark();
      focusMode(false);
      split(false);
      root.hidden = true;
      q("studyTop").hidden = false;
      $("#studyOpen").textContent = book && !studio.hidden ? "回书房" : "书房";
      void flush().catch(() => {});
    }
    function resume() {
      visible();
      if (!book || studio.hidden) return shelf();
      layoutPins();
      requestAnimationFrame(() => ed.view.focus());
    }
    $("#studyOpen").onclick = resume;
    q("leaveShelf").onclick = q("toPub").onclick = leave;
    q("beside").onclick = async () => {
      if (root.classList.contains("split")) split(false);
      else {
        await openChat();
        input.focus();
      }
    };
    $("#closeBookChat").onclick = () => split(false);
    async function shelf() {
      if (uploading || asking)
        return alert("请等图片或书房回复处理完，也可以先回酒馆");
      bookmark();
      await flush();
      visible();
      split(false);
      preview(false);
      studio.hidden = true;
      q("books").hidden = false;
      await list();
    }
    q("shelf").onclick = shelf;
    const notice = q("bookNotice");
    function resetShelf() {
      filter = "";
      q("findBook").value = "";
      notice.hidden = true;
    }
    async function moveBook(row, restore = false) {
      if (asking || uploading || opening) return alert("请等书房处理完成");
      const editing = !studio.hidden;
      if (editing) studio.inert = true;
      opening = true;
      try {
        await flush();
        if (!row.id) {
          await shelf();
          return;
        }
        const result = await api(restore ? "restore" : "trash", {
          id: row.id,
          rev: row.rev,
        });
        if (!restore && book?.id === row.id) {
          ed.destroy();
          book = ed = null;
          changed = saved = 0;
          anchors.clear();
          if (localStorage.getItem("lastBook") === row.id)
            localStorage.removeItem("lastBook");
        }
        if (restore) resetShelf();
        await shelf();
        notice.hidden = false;
        notice.replaceChildren(
          el("span", restore ? "已恢复到书架" : "已移到回收站"),
          restore
            ? btn("打开文章", () => openBook(row.id))
            : btn("撤销", () => moveBook(result, true)),
        );
      } finally {
        opening = false;
        studio.inert = false;
      }
    }
    function trashCurrent() {
      if (!book.id && changed === saved) return shelf();
      return moveBook(book);
    }
    async function list() {
      const seq = ++searchNo,
        term = q("findBook").value.trim(),
        trash = filter === "trash",
        rows = await api("list", { q: term, trash });
      if (seq !== searchNo) return;
      const rowsBox = q("bookList");
      rowsBox.replaceChildren();
      q("bookTabs").replaceChildren(
        ...["全部", "收藏", "已发表", "回收站"].map((t, i) => {
          const key = ["", "star", "published", "trash"][i],
            b = btn(t, () => {
              filter = key;
              notice.hidden = true;
              void list();
            });
          b.classList.toggle("picked", filter === key);
          return b;
        }),
      );
      for (const r of rows) {
        if (filter === "star" ? !r.star : filter && r.flag !== filter) continue;
        const open = async () => {
          if (trash) return moveBook(r, true);
          await openBook(r.id);
          if (term && book?.id === r.id) jumpToHit(term, r.match);
        };
        const b = btn("", open);
        b.className = "bookRow";
        const info = el("div", "", "grow");
        info.append(
          el(
            "b",
            (r.star ? "★　" : "") +
              (r.title ||
                r.preview.trim().split("\n")[0]?.slice(0, 35) ||
                "无题"),
          ),
          el("div", r.match || r.preview || "空白文稿"),
          el(
            "small",
            (r.flag === "published" ? "已发表　·　" : "") +
              r.size +
              " 字符　·　" +
              stamp(r.updated),
          ),
        );
        b.append(info);
        if (safeImage(r.cover)) {
          const img = el("img", "");
          img.src = r.cover;
          b.append(img);
        }
        const line = el("div", "", "shelfLine");
        const action = btn(trash ? "恢复" : "移到回收站", () =>
          moveBook(r, trash),
        );
        action.className = "shelfAction";
        if (!trash)
          b.oncontextmenu = (e) => {
            e.preventDefault();
            const menu = el("div", "", "bookContext");
            menu.append(
              btn("移到回收站", () => {
                menu.remove();
                moveBook(r);
              }),
            );
            line.append(menu);
            menu.firstChild.focus();
            menu.onfocusout = () => menu.remove();
            menu.onkeydown = (e) => {
              if (e.key === "Escape") {
                menu.remove();
                b.focus();
              }
            };
          };
        else {
          b.onclick = null;
          b.disabled = true;
        }
        line.append(b, action);
        rowsBox.append(line);
      }
      if (!rowsBox.children.length)
        rowsBox.append(
          el(
            "div",
            trash && !term
              ? "回收站是空的"
              : filter || q("findBook").value
                ? "没有找到匹配的文章"
                : "书架还是空的。先写下一句话吧。",
            "bookEmpty",
          ),
        );
    }
    q("findBook").oninput = () => {
      notice.hidden = true;
      void list();
    };
    function jumpToHit(term, match) {
      const needle = term.toLowerCase();
      if (match.startsWith("标题")) {
        const i = title.value.toLowerCase().indexOf(needle);
        title.focus();
        title.setSelectionRange(i, i + term.length);
        return;
      }
      if (match.startsWith("正文")) {
        let found = false;
        ed.state.doc.descendants((node, pos) => {
          if (found) return false;
          if (!node.isTextblock) return;
          const i = node.textContent.toLowerCase().indexOf(needle);
          if (i >= 0) {
            found = true;
            ed.chain()
              .focus()
              .setTextSelection({
                from: pos + 1 + i,
                to: pos + 1 + i + term.length,
              })
              .scrollIntoView()
              .run();
          }
        });
        if (found) return;
      }
      notes(true);
      const hit = [...margin.querySelectorAll(".bookCard")].find((c) =>
        c.textContent.toLowerCase().includes(needle),
      );
      if (hit) {
        hit.classList.add("matched");
        hit.scrollIntoView({ block: "center" });
      }
    }
    function init() {
      if (loading) return loading;
      loading = new Promise((resolve, reject) => {
        const script = el("script", "");
        script.src = "/rich.js";
        script.onerror = () => {
          loading = null;
          reject(Error("未能加载本地编辑器"));
        };
        script.onload = resolve;
        document.head.append(script);
      });
      return loading;
    }
    function fit() {
      title.style.height = "auto";
      title.style.height = title.scrollHeight + "px";
    }
    new ResizeObserver(fit).observe(scroll);
    const quick = el("div", "", "quickStudy");
    quick.hidden = true;
    studio.append(quick);
    for (const [label, action] of [
      ["润色选段", () => compose("润色")],
      ["改写", () => compose("改写")],
      ["聊聊", () => compose("聊聊")],
      ["稍后再想", later],
    ]) {
      const b = btn(label, () => {
        quick.hidden = true;
        action();
      });
      b.onmousedown = (e) => e.preventDefault();
      quick.append(b);
    }
    function floatTools() {
      quick.hidden = true;
      if (
        !ed ||
        ed.isDestroyed ||
        studio.hidden ||
        root.hidden ||
        root.classList.contains("focused") ||
        !ed.isEditable ||
        !ed.isFocused ||
        ed.state.selection.empty ||
        ed.state.selection.node
      )
        return;
      const box = scroll.getBoundingClientRect(),
        pos = ed.view.coordsAtPos(ed.state.selection.head);
      if (pos.top < box.top || pos.bottom > box.bottom || box.width < 330)
        return;
      quick.hidden = false;
      quick.style.left =
        Math.max(
          box.left + 4,
          Math.min(
            pos.left - quick.offsetWidth / 2,
            box.right - quick.offsetWidth - 4,
          ),
        ) + "px";
      quick.style.top =
        (pos.bottom + quick.offsetHeight + 8 < box.bottom
          ? pos.bottom + 6
          : pos.top - quick.offsetHeight - 6) + "px";
    }
    scroll.addEventListener("scroll", () => {
      if (!quick.hidden) floatTools();
    });
    window.addEventListener("resize", () => (quick.hidden = true));
    root.addEventListener("pointerdown", (e) => {
      if (!quick.contains(e.target)) quick.hidden = true;
    });
    root.addEventListener(
      "keydown",
      (e) => {
        if (e.key !== "Escape" || e.isComposing || e.defaultPrevented) return;
        quick.hidden = true;
        if (root.classList.contains("focused") && !$("dialog[open]")) {
          e.preventDefault();
          e.stopPropagation();
          toggleFocus();
        }
      },
      true,
    );
    function update() {
      if (mode) syncTarget?.();
      if (root.classList.contains("split")) refreshClip();
      requestAnimationFrame(floatTools);
      const len = plain(ed.state.doc).trim().length;
      q("bookCount").textContent =
        len + " 字符　·　约 " + Math.max(1, Math.ceil(len / 400)) + " 分钟阅读";
      for (const [name, button] of commands)
        button.classList.toggle("picked", ed.isActive(name));
      q("starBook").textContent = book.data.star ? "★" : "☆";
      q("bookMenu").querySelector("[value=published]").textContent = book.data
        .published
        ? "取消已发表"
        : "标记已发表";
      q("starBook").title = book.data.star ? "取消收藏" : "收藏";
      q("selAction").textContent =
        ed.state.selection.node?.type.name === "image"
          ? "问图"
          : ed.state.selection.empty
            ? "聊聊"
            : "聊聊选段";
    }
    function paintCover() {
      const slot = q("coverSlot");
      slot.replaceChildren();
      if (safeImage(book.data.cover)) {
        const img = el("img", "");
        img.src = book.data.cover;
        slot.append(
          img,
          btn("移除封面", () => {
            book.data.cover = "";
            mark();
            paintCover();
          }),
        );
      } else slot.append(btn("＋ 封面", () => choose(true)));
    }
    let opening = false;
    function bookmark() {
      if (!book || !book.id || studio.hidden || root.hidden || opening || !ed)
        return;
      localStorage.setItem(
        "reading:" + book.id,
        JSON.stringify({
          pos: ed.state.selection.from,
          end: ed.state.selection.to,
          top: scroll.scrollTop,
        }),
      );
    }
    window.addEventListener("pagehide", bookmark);
    async function openBook(key = "", text = "", md = false, room = "") {
      if (opening) throw Error("正在打开文章，请稍后重试");
      opening = true;
      try {
        if (uploading || asking) throw Error("请先等书房处理完成");
        await flush();
        await init();
        const next = key
          ? { id: key, ...(await api("read", { id: key })) }
          : {
              id: "",
              rev: 0,
              room,
              data: { title: "", assets: [], notes: [], cover: "" },
            };
        focusMode(false);
        visible();
        q("books").hidden = true;
        studio.hidden = false;
        preview(false);
        margin.hidden = true;
        mode = "";
        ed?.destroy();
        book = next;
        chatControls();
        showDone = false;
        anchors.clear();
        syncTarget = null;
        scratchKey = key ? draftIds.get(key) || key : "new-" + ++draftNo;
        if (!key) resetShelf();
        saveLabel.textContent = key ? "已保存" : "写下内容后自动保存";
        title.value = book.data.title;
        paintCover();
        const { Editor, StarterKit, Image, Markdown } = window.PubEditor;
        const PlainImage = Image.extend({
          parseHTML() {
            return [
              {
                tag: "img[src]",
                getAttrs: (n) =>
                  safeImage(n.getAttribute("src")) ? null : false,
              },
            ];
          },
          addInputRules() {
            return [];
          },
          parseMarkdown(token, h) {
            return safeImage(token.href)
              ? h.createNode("image", { src: token.href })
              : h.createNode("paragraph", {}, [
                  h.createTextNode(
                    "【插图：" + (token.text || token.href) + "】",
                  ),
                ]);
          },
        });
        ed = new Editor({
          element: q("bookEditor"),
          injectCSS: false,
          extensions: [
            StarterKit.configure({
              heading: { levels: [1, 2] },
              link: {
                openOnClick: false,
                autolink: true,
                defaultProtocol: "https",
              },
            }),
            PlainImage,
            Markdown,
          ],
          content: book.data.doc || {
            type: "doc",
            content: [{ type: "paragraph" }],
          },
          editorProps: {
            attributes: { "aria-label": "文章正文", spellcheck: "false" },
            handlePaste(_, event) {
              return insertFiles(
                event.clipboardData.files,
                undefined,
                event.clipboardData,
              );
            },
            handleDrop(view, event, _, moved) {
              if (moved) return false;
              const pos = view.posAtCoords({
                left: event.clientX,
                top: event.clientY,
              });
              return insertFiles(
                event.dataTransfer.files,
                pos?.pos,
                event.dataTransfer,
              );
            },
          },
          onTransaction({ transaction: tr }) {
            if (!tr.docChanged || opening || tr.getMeta("preventUpdate"))
              return;
            for (const n of new Set(
              [...book.data.notes, ...anchors].filter(Boolean),
            )) {
              if (
                (!n.text && !n.track) ||
                n.from > tr.before.content.size ||
                n.to > tr.before.content.size
              )
                continue;
              n.from = tr.mapping.map(n.from, n.track ? -1 : 1);
              n.to = tr.mapping.map(n.to, -1);
            }
          },
          onUpdate() {
            if (ed && !ed.isDestroyed) {
              mark();
              update();
            }
          },
          onSelectionUpdate({ transaction }) {
            if (ed && !ed.isDestroyed && !transaction.docChanged) update();
          },
        });
        if (text) {
          if (md) {
            const head = text.match(/^# +([^\r\n]{1,500})\r?\n/);
            if (head) {
              title.value = head[1];
              text = text.slice(head[0].length).trimStart();
            }
            ed.commands.setContent(text, { contentType: "markdown" });
          } else insertText(text);
        }
        changed = saved = 0;
        turns.clear();
        for (const { key, room, ref } of book.data.pendingReads || []) {
          if (
            !rooms.some(
              (r) =>
                r.id === room && r.posts.some((p) => p.studyTurn?.key === key),
            )
          )
            continue;
          turns.set(key, { room, ref, book });
          anchors.add(ref);
        }
        observeReplies();
        if (key) localStorage.setItem("lastBook", book.id);
        const savedPos = JSON.parse(
          localStorage.getItem("reading:" + book.id) || "null",
        );
        ed.commands.setTextSelection(
          savedPos
            ? { from: savedPos.pos, to: savedPos.end }
            : Math.min(book.data.pos || 1, ed.state.doc.content.size),
        );
        fit();
        layoutPins();
        update();
        ed.view.focus();
        scroll.scrollTop = savedPos?.top ?? book.data.scroll ?? 0;
        if (!key && text) {
          mark();
          await flush();
        }
      } finally {
        opening = false;
      }
    }
    title.oninput = () => {
      fit();
      mark();
    };
    title.onkeydown = (e) => {
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        ed.commands.focus("start");
      }
    };
    q("starBook").onclick = () => {
      book.data.star = !book.data.star;
      mark();
      update();
    };
    q("addBook").onclick = () => openBook();

    q("loadBook").onclick = () => q("bookFile").click();
    q("bookFile").onchange = async (e) => {
      const f = e.target.files[0];
      e.target.value = "";
      if (!f) return;
      if (f.size > 500000) throw Error("文稿过大");
      await openBook("", await f.text(), !/\.txt$/i.test(f.name));
    };
    root.onkeydown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void flush();
      }
    };
    const commands = new Map();
    function tool(label, tip, fn, name) {
      const b = btn(label, fn);
      b.title = tip;
      b.onmousedown = (e) => e.preventDefault();
      tools.append(b);
      if (name) commands.set(name, b);
      return b;
    }
    for (const [label, name, cmd] of [
      ["↶", "撤销", "undo"],
      ["↷", "重做", "redo"],
      ["B", "加粗", "toggleBold"],
      ["I", "斜体", "toggleItalic"],
      ["S", "删除线", "toggleStrike"],
      ["❝", "引用", "toggleBlockquote"],
      ["• ≡", "无序列表", "toggleBulletList"],
      ["1 ≡", "有序列表", "toggleOrderedList"],
      ["—", "分割线", "setHorizontalRule"],
    ]) {
      const b = tool(
        label,
        name,
        () => ed.chain().focus()[cmd]().run(),
        cmd.replace(/^toggle(.)/, (_, c) => c.toLowerCase()),
      );
      if (label === "I") b.style.fontStyle = "italic";
      if (label === "S") b.style.textDecoration = "line-through";
      if (label === "B") b.style.fontWeight = 800;
    }
    for (const level of [1, 2])
      tool("H" + level, "标题 " + level, () =>
        ed.chain().focus().toggleHeading({ level }).run(),
      );
    tool("链接", "编辑链接", () => {
      const current = ed.getAttributes("link").href || "",
        field = el("input", "");
      field.type = "url";
      field.value = current;
      field.placeholder = "https://…";
      side("编辑链接").append(
        field,
        btn("应用", () => {
          let url = field.value.trim();
          if (!url) return;
          if (!/^https?:\/\//i.test(url)) url = "https://" + url;
          url = new URL(url).href;
          const c = ed.chain().focus().extendMarkRange("link");
          if (!current && ed.state.selection.empty)
            c.insertContent({
              type: "text",
              text: url,
              marks: [{ type: "link", attrs: { href: url } }],
            }).run();
          else c.setLink({ href: url }).run();
          margin.hidden = true;
        }),
        btn("移除链接", () => {
          ed.chain().focus().extendMarkRange("link").unsetLink().run();
          margin.hidden = true;
        }),
      );
      field.onkeydown = (e) => {
        if (e.key === "Enter" && !e.isComposing)
          field.nextElementSibling.click();
      };
      field.focus();
    });
    tool("插图", "粘贴、拖入或选择图片", () => choose(false));
    tool("图注", "选中图片后添加说明", () => {
      const s = ed.state.selection;
      if (s.node?.type.name !== "image") return alert("先点一下正文里的图片");
      ed.chain()
        .focus()
        .insertContentAt(s.to, {
          type: "paragraph",
          content: [
            { type: "text", text: "图｜", marks: [{ type: "italic" }] },
          ],
        })
        .run();
    });
    tool("聊聊", "只有发送后才会交给所选成员", () => compose("聊聊")).id =
      "selAction";
    tool("润色", "预览改稿", () => compose("润色"));
    tool("改写", "换个说法", () => compose("改写"));
    tool("帮写", "从光标处接着写", () => compose("帮写"));
    function later() {
      quick.hidden = true;
      const ref = excerpt();
      if (!ref.text) return alert("先选中稍后想改的文字");
      book.data.notes.unshift({
        ...ref,
        who: "我",
        reply: "稍后再想",
        kind: "稍后再想",
      });
      mark();
    }
    tool("稍后再想", "标记选段，稍后再改", later);
    function insertText(text, pos) {
      const c = ed.chain().focus();
      if (pos !== undefined) c.setTextSelection(pos);
      c.insertContent(
        text.split(/\r?\n/).map((t) => ({
          type: "paragraph",
          content: t ? [{ type: "text", text: t }] : [],
        })),
      ).run();
    }
    function choose(cover) {
      isCover = cover;
      q("insertFile").click();
    }
    q("insertFile").onchange = (e) => {
      const f = e.target.files[0];
      e.target.value = "";
      if (f) return imageFile(f, isCover);
    };
    function insertFiles(files, pos, transfer) {
      const images = Array.from(files).filter((x) =>
        x.type.startsWith("image/"),
      );
      if (!images.length) return false;
      const template = document.createElement("template");
      template.innerHTML = transfer.getData("text/html");
      const fragment = template.content;
      fragment
        .querySelectorAll(
          "script,style,iframe,object,embed,link,meta,svg,base,video,audio,source",
        )
        .forEach((n) => n.remove());
      const slots = [...fragment.querySelectorAll("img")];
      for (const n of fragment.querySelectorAll("*")) {
        for (const a of [...n.attributes]) {
          if (
            n.tagName === "A" &&
            a.name === "href" &&
            /^https?:/i.test(a.value)
          )
            continue;
          n.removeAttribute(a.name);
        }
      }
      const mixed = fragment.textContent.trim() && slots.length;
      void uploadImages(images, false, pos, mixed ? template : null).catch(
        (e) => alert(e.message),
      );
      return true;
    }
    async function raster(blob, format, max = 6000) {
      const bitmap = await createImageBitmap(blob),
        c = document.createElement("canvas");
      const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
      c.width = Math.max(1, Math.round(bitmap.width * scale));
      c.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = c.getContext("2d");
      if (format === "image/jpeg") {
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, c.width, c.height);
      }
      ctx.drawImage(bitmap, 0, 0, c.width, c.height);
      bitmap.close();
      return new Promise((resolve, reject) =>
        c.toBlob(
          (b) => (b ? resolve(b) : reject(Error("图片转换失败"))),
          format,
          0.88,
        ),
      );
    }
    function asData(file) {
      return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = () => reject(Error("无法读取图片"));
        r.readAsDataURL(file);
      });
    }
    function imageFile(file, cover = false) {
      return uploadImages([file], cover).catch((e) => alert(e.message));
    }
    async function uploadImages(files, cover, pos, template) {
      const point = pos ?? ed.state.selection.from;
      const anchor = { from: point, to: point, track: true };
      anchors.add(anchor);
      uploading++;
      try {
        const images = [];
        for (let file of files) {
          if (
            file.size > 16000000 ||
            !/^image\/(jpeg|png|webp)$/.test(file.type)
          )
            throw Error("请使用 16 MB 以内的 PNG、JPEG 或 WebP");
          if (file.type === "image/webp")
            file = await raster(file, "image/png");
          const { src } = await api("image", {
            data: (await asData(file)).split(",")[1],
          });
          images.push(src);
        }
        if (cover) {
          book.data.cover = images[0];
          paintCover();
          mark();
          return;
        }
        const current = ed.state.selection;
        const stay =
          current.from !== anchor.from ||
          !current.empty ||
          root.hidden ||
          margin.contains(document.activeElement) ||
          document.activeElement === title;
        let content = images.map((src) => ({ type: "image", attrs: { src } }));
        if (template) {
          const slots = [...template.content.querySelectorAll("img")];
          slots.forEach((img, i) => {
            if (images[i]) img.setAttribute("src", images[i]);
            else img.replaceWith(document.createTextNode("【缺少配图】"));
          });
          for (const src of images.slice(slots.length)) {
            const img = document.createElement("img");
            img.setAttribute("src", src);
            template.content.append(img);
          }
          content = template.innerHTML;
        }
        ed.commands.insertContentAt(anchor.from, content, {
          updateSelection: !stay,
        });
        if (!stay) {
          const { selection, doc } = ed.state;
          if (selection.node?.type.name === "image") {
            if (selection.to === doc.content.size)
              ed.commands.insertContentAt(selection.to, { type: "paragraph" });
            ed.commands.setTextSelection(selection.to + 1);
          }
          ed.view.focus();
        }
      } finally {
        anchors.delete(anchor);
        uploading--;
      }
    }
    function preview(on) {
      quick.hidden = true;
      root.classList.toggle("preview", on);
      q("studyPhone").textContent = on ? "继续写" : "手机预览";
      title.readOnly = on;
      if (ed && !ed.isDestroyed) ed.setEditable(!on, false);
      if (on) {
        margin.hidden = true;
        mode = "";
      }
      for (const p of q("bookEditor").querySelectorAll("p")) {
        const long = on && p.textContent.length >= 300;
        p.classList.toggle("longRead", long);
        p.title = long ? "这段超过 300 字，可以考虑分段" : "";
      }
      requestAnimationFrame(fit);
      layoutPins();
    }
    q("studyPhone").onclick = () =>
      preview(!root.classList.contains("preview"));
    function side(label) {
      if (root.classList.contains("split")) split(false);
      quick.hidden = true;
      preview(false);
      mode = label;
      margin.hidden = false;
      const h = el("div", "", "bookBar");
      h.append(
        el("b", label, "grow"),
        btn("收起", () => {
          margin.hidden = true;
        }),
      );
      syncTarget = null;
      margin.replaceChildren(h);
      return margin;
    }
    function excerpt() {
      const { from, to, node } = ed.state.selection;
      return {
        from,
        to,
        text: ed.state.doc.textBetween(from, to, "\n"),
        image: node?.type.name === "image" ? node.attrs.src : "",
      };
    }
    async function group(ref = excerpt()) {
      if (ref.image) return alert("群聊只发送文字，请选择文字后再分享");
      const text =
        ref.text || [title.value, plain(ed.state.doc)].join("\n").trim();
      if (!text || text.length > 40000)
        return alert("请选择 1 到 40,000 字的正文");
      await flush();
      const shared = book.id;
      writing.share(
        text,
        (room) => {
          if (shared) void api("link", { id: shared, room });
          if (!root.classList.contains("split")) leave();
          else {
            margin.hidden = true;
            mode = "";
          }
        },
        ref.text ? "选段" : "全文",
      );
    }
    function item(text, actions = []) {
      const d = el("div", "", "bookCard");
      d.append(el("div", text), ...actions);
      margin.append(d);
      return d;
    }
    function collect(text) {
      book.data.assets.unshift(text);
      mark();
      notes();
    }
    function notes(all = false) {
      side("素材与批注");
      const a = el("textarea", "");
      a.placeholder = "记个想法，留在本机…";
      const clear = draftField(a, "素材");
      if (all === true) showDone = true;
      if (book.data.notes.some((n) => n.done))
        margin.append(
          btn(showDone ? "隐藏已解决" : "显示已解决", () => {
            showDone = !showDone;
            notes();
          }),
        );
      margin.append(
        a,
        btn("收藏素材", () => {
          if (a.value.trim()) {
            clear();
            collect(a.value);
          }
        }),
      );
      const annotate = btn("批注选段", () => {
        const ref = excerpt();
        if (!ref.text || !a.value.trim()) return;
        clear();
        book.data.notes.unshift({ ...ref, who: "我", reply: a.value });
        mark();
        notes();
      });
      margin.append(annotate);
      syncTarget = () => {
        annotate.hidden = !excerpt().text;
      };
      syncTarget();
      for (const [i, t] of book.data.assets.entries())
        item(t, [
          btn("插入", () => insertText(t, ed.state.selection.to)),
          btn("移除", () => {
            book.data.assets.splice(i, 1);
            mark();
            notes();
          }),
        ]);
      for (const n of book.data.notes) if (!n.done || showDone) reaction(n);
    }
    function located(n) {
      const doc = ed.state.doc;
      return (
        n.to <= doc.content.size &&
        n.to > n.from &&
        n.from > 0 &&
        n.text &&
        doc.textBetween(n.from, n.to, "\n") === n.text
      );
    }
    function reaction(n) {
      const actions =
        n.kind === "稍后再想"
          ? []
          : [
              btn("插入光标后", () =>
                insertText(n.reply, ed.state.selection.to),
              ),
              btn("存素材", () => collect(n.reply)),
            ];
      if (n.text) {
        actions.unshift(
          btn("定位", () => {
            if (!located(n)) return alert("原文位置已变化");
            ed.chain()
              .focus()
              .setTextSelection({ from: n.from, to: n.to })
              .scrollIntoView()
              .run();
          }),
        );
        if (["润色", "改写"].includes(n.kind) && !n.truncated)
          actions.unshift(btn("替换选段", () => replaceNote(n)));
      }
      actions.push(
        btn(n.done ? "重新打开" : "标为已解决", () => {
          n.done = !n.done;
          mark();
          notes();
        }),
        btn("删除批注", () => {
          const i = book.data.notes.indexOf(n);
          if (i < 0) return;
          book.data.notes.splice(i, 1);
          mark();
          notes();
          margin.prepend(
            btn("撤销删除批注", () => {
              book.data.notes.splice(i, 0, n);
              mark();
              notes();
            }),
          );
        }),
      );
      const card = item(
        (n.done ? "已解决 · " : "") +
          n.who +
          (n.question ? " · " + n.question : ""),
        actions,
      );
      const header = card.firstChild;
      if (n.text) header.append(foldedQuote(n.text));
      const reply = el("div", "");
      appendReply(reply, n.reply);
      header.append(reply);
    }
    function replaceNote(n) {
      if (!located(n)) return alert("原文已变化，未替换。可选择手动插入。");
      const start = ed.state.doc.resolve(n.from),
        end = ed.state.doc.resolve(n.to);
      if (
        !start.sameParent(end) ||
        n.reply.includes("\n") ||
        start.parent.type.name === "codeBlock"
      ) {
        if (!confirm("跨段替换可能改变格式，确认替换？")) return;
        ed.commands.setTextSelection({ from: n.from, to: n.to });
        insertText(n.reply);
        return true;
      }
      const marks = start.marksAcross(end) || [];
      let mixed = false;
      ed.state.doc.nodesBetween(n.from, n.to, (node) => {
        if (
          node.isText &&
          (node.marks.length !== marks.length ||
            !node.marks.every((m) => m.isInSet(marks)))
        )
          mixed = true;
      });
      if (
        mixed &&
        !confirm("选段含多种格式，替换可能移除局部样式或链接。仍要替换？")
      )
        return;
      ed.view.dispatch(
        ed.state.tr.replaceWith(n.from, n.to, ed.schema.text(n.reply, marks)),
      );
      ed.view.focus();
      return true;
    }
    function hasRequest(doc, room) {
      return (
        active(room) &&
        composingBook?.doc === doc &&
        composingBook.room === room
      );
    }
    function cancelDraft(sent = false) {
      const d = composingBook;
      if (!d) return;
      composingBook = null;
      d.field.placeholder = d.placeholder;
      if (!d.manual) {
        if (sent) scratch.delete(d.key);
        else scratch.set(d.key, d.field.value);
        d.field.value = d.before;
      } else if (sent) d.field.value = "";
      if ($("#bookExtras").open) $("#bookExtras").close();
      refreshClip();
    }
    function refreshComposer(doc, room) {
      const on = active(room);
      if (!on && !doc.body.classList.contains("bookChat")) return;
      const get = (name) => doc.getElementById(name);
      doc.body.classList.toggle("bookChat", on);
      get("bookPlus").hidden = !on;
      const ref = on && ed && !ed.isDestroyed ? excerpt() : null;
      if (ref && queued) {
        const { kind, manual, text } = queued;
        queued = null;
        const field = doc.querySelector("form textarea");
        const key = JSON.stringify([scratchKey, room, kind]);
        const before = field.value;
        const prompt = {
          润色: "保留我的语气，只润色选段，直接给出改后文字。",
          改写: "意思不变，换一种自然的说法，只给出改写后的选段。",
          帮写: "在光标处接着写一段，只给出新增正文。",
          聊聊: "",
        }[kind];
        if (!manual) field.value = text ?? scratch.get(key) ?? prompt;
        composingBook = {
          room,
          doc,
          key,
          field,
          before,
          placeholder: field.placeholder,
          kind,
          manual,
          ref,
          scoped: !!ref.text,
          full: false,
          old: new Map(),
        };
        field.placeholder =
          kind === "聊聊" ? "想听听哪方面的意见？" : "想怎么写？";
        field.focus();
      }
      const d = hasRequest(doc, room) ? composingBook : null;
      doc.body.classList.toggle("bookRequest", !!d);
      get("studyContext").hidden = !d;
      get("bookQuote").hidden = !ref?.text || !!d;
      get("bookQuote").textContent = ref?.text
        ? "＋ 引用选段 · " + shortQuote(ref.text)
        : "";
      if (get("send").textContent !== (d ? "提交" : "↑"))
        get("send").textContent = d ? "提交" : "↑";
      get("send").setAttribute("aria-label", d ? "提交" : "发送");
      for (const button of doc.querySelectorAll(".adoptWriting")) {
        const n = on && findNote(button.dataset.key, button.dataset.who);
        button.hidden =
          !n || n.adopted || !["润色", "改写", "帮写"].includes(n.kind);
        if (!button.hidden)
          button.textContent = n.kind === "帮写" ? "插入正文" : "采纳修改";
      }
      if (!d || !ref) {
        if (get("send").dataset.writing) {
          get("send").disabled =
            !online || !!rooms.find((r) => r.id === room)?.permissions?.pending;
          delete get("send").dataset.writing;
        }
        return;
      }
      get("send").dataset.writing = "1";
      if (
        ref.text !== d.ref.text ||
        ref.from !== d.ref.from ||
        ref.to !== d.ref.to
      ) {
        if (ref.text) d.scoped = true;
        if (d.scoped) {
          d.full = false;
          d.old.clear();
        }
        d.ref = ref;
      }
      d.invalid = !!ref.image || (d.scoped && !ref.text);
      const chip = get("bookMaterial");
      chip.textContent = [
        d.kind,
        d.invalid
          ? "选段已取消，请重新选择"
          : ref.text
            ? shortQuote(ref.text)
            : d.kind === "帮写"
              ? "光标前文"
              : "",
        d.full ? "附全文" : "",
        d.old.size ? d.old.size + " 篇旧作" : "",
      ]
        .filter(Boolean)
        .join(" · ");
      chip.title = ref.text || "附加材料";
      get("send").disabled =
        d.invalid ||
        !online ||
        !!rooms.find((r) => r.id === room)?.permissions?.pending;
      get("writingAudience").textContent =
        (room === sideId
          ? "仅发给当前私聊对象"
          : "群内可见 · @ 指定读者，默认全群各答一次") + " · 不联网";
    }
    async function compose(kind, manual = false) {
      const ref = excerpt();
      if (["润色", "改写"].includes(kind) && !ref.text)
        return alert("先选中要修改的文字");
      const source = book;
      if (composingBook?.kind === kind && !manual && !ref.image) {
        refreshClip();
        composingBook.field.focus();
        return;
      }
      cancelDraft();
      quick.hidden = true;
      if (!active(sideId || id)) await openChat();
      if (!active(sideId || id) || source !== book) return;
      if (ref.image) {
        const room = sideId || id;
        const blob = await (await fetch(ref.image)).blob();
        if (active(room) && source === book && excerpt().image === ref.image) {
          if (sideId) await panel.contentWindow.privateView.attachPhoto(blob);
          else await attachPhoto(blob);
        }
        return;
      }
      queued = { kind, manual };
      refreshClip();
    }
    async function extras() {
      if (!composingBook) await compose("聊聊", true);
      const d = composingBook;
      if (!d) return;
      const dialog = $("#bookExtras"),
        full = $("#includeBook"),
        hits = $("#oldBooks"),
        search = $("#findReference");
      full.checked = d.full;
      full.onchange = () => {
        d.full = full.checked;
        refreshClip();
      };
      search.value = "";
      hits.replaceChildren();
      dialog.showModal();
      search.oninput = async () => {
        const term = search.value;
        const rows = await api("list", { q: term });
        if (composingBook !== d || search.value !== term || !dialog.open)
          return;
        hits.replaceChildren();
        for (const row of rows) {
          if (row.id === book.id) continue;
          const check = el("input", ""),
            label = el("label", "");
          check.type = "checkbox";
          check.checked = d.old.has(row.id);
          check.onchange = () => {
            if (check.checked) d.old.set(row.id, row.title);
            else d.old.delete(row.id);
            refreshClip();
          };
          label.append(check, row.title || row.preview.slice(0, 36) || "无题");
          hits.append(label);
        }
        if (!hits.childElementCount) hits.textContent = "暂无匹配的文章";
      };
      await search.oninput();
    }
    async function submitWriting(doc, room, text) {
      if (!hasRequest(doc, room)) return;
      refreshClip();
      const d = composingBook;
      if (d.invalid) return alert("请重新选段");
      const ref = { ...d.ref };
      const revision = changed,
        includeFull = d.full;
      const key = crypto.randomUUID();
      const parts = [];
      if (ref.text) parts.push("选段：" + ref.text);
      else if (d.kind === "帮写")
        parts.push(
          "前文：" +
            ed.state.doc.textBetween(
              Math.max(0, ref.from - 1200),
              ref.from,
              "\n",
            ),
        );
      if (d.full)
        parts.push("全文：" + title.value + "\n" + plain(ed.state.doc));
      const refs = [...d.old.keys()];
      const observed = rooms.find((r) => r.id === room)?.updated;
      asking++;
      anchors.add(ref);
      try {
        for (const oldId of refs) {
          const { data } = await api("read", { id: oldId });
          parts.push(
            "参考旧作：" +
              data.title +
              "\n" +
              plain(ed.schema.nodeFromJSON(data.doc)),
          );
        }
        const article = parts.join("\n\n") || "未附正文，仅回答问题。";
        if (article.length > 100000)
          throw Error("材料超过十万字符，请减少参考旧作");
        await flush();
        if (
          d !== composingBook ||
          !active(room) ||
          revision !== changed ||
          d.full !== includeFull ||
          JSON.stringify([...d.old.keys()]) !== JSON.stringify(refs) ||
          d.ref.text !== ref.text ||
          d.ref.from !== ref.from ||
          d.field.value.trim() !== text
        )
          throw Error("写作请求已变化，请核对后重新提交");
        turns.set(key, { room, ref, book });
        await act("studyChat", {
          id: room,
          observed,
          article,
          text,
          studyTurn: { key, kind: d.kind },
        });
        if (turns.has(key)) mark();
        if (book.id) void api("link", { id: book.id, room });
        if (d === composingBook) cancelDraft(true);
      } catch (e) {
        turns.delete(key);
        throw e;
      } finally {
        if (!turns.has(key)) anchors.delete(ref);
        asking--;
      }
    }
    function findNote(key, who) {
      return book?.data.notes.find(
        (n) => n.writingKey === key && n.who === who,
      );
    }
    function observeReplies() {
      for (const [key, t] of turns) {
        const r = rooms.find((r) => r.id === t.room);
        const i = r?.posts.findLastIndex((p) => p.studyTurn?.key === key) ?? -1;
        if (r && i < 0 && t.book === book) continue;
        if (i >= 0 && t.book === book) {
          const source = r.posts[i];
          for (const post of r.posts.slice(i + 1)) {
            if (
              post.writingKey !== key ||
              post.text === "本轮跳过" ||
              findNote(key, post.who)
            )
              continue;
            book.data.notes.unshift({
              ...t.ref,
              who: post.who,
              kind: source.studyTurn.kind,
              question: source.text,
              reply: post.text,
              truncated: post.truncated,
              writingKey: key,
            });
            mark();
          }
        }
        if (
          !r ||
          r.phase === "idle" ||
          t.book !== book ||
          r.posts.findLast((p) => p.who === "你")?.studyTurn?.key !== key
        ) {
          anchors.delete(t.ref);
          turns.delete(key);
          if (t.book === book) mark();
        }
      }
    }
    function adopt(key, who) {
      const n = findNote(key, who);
      if (!n || n.truncated || n.adopted || root.hidden || studio.hidden)
        return;
      if (n.kind === "帮写") insertText(n.reply, ed.state.selection.to);
      else if (!replaceNote(n)) return;
      n.adopted = true;
      mark();
      refreshClip();
    }
    // Keep one editable line per text block. Images stay in the local document.
    function reviewLines(doc) {
      const lines = [];
      doc.descendants((node, pos) => {
        if (!node.isTextblock) return;
        const text = node.textBetween(0, node.content.size, "", (leaf) =>
          leaf.type.name === "hardBreak" ? "\n" : "",
        );
        let from = pos + 1;
        for (const line of text.split("\n")) {
          lines.push({ from, text: line });
          from += line.length + 1;
        }
        return false;
      });
      return lines;
    }
    function plain(doc) {
      return reviewLines(doc)
        .map((l) => l.text)
        .join("\n");
    }
    function newFrom(text, room, md = false) {
      return openBook("", text, md, room);
    }
    async function related() {
      side("关联话题");
      const source = book;
      const links = book.id ? await api("links", { id: book.id }) : [];
      if (mode !== "关联话题" || source !== book) return;
      for (const link of links) {
        const r = rooms.find(
          (r) => r.id === link.room && !r.archived && !r.direct,
        );
        if (r)
          margin.append(
            btn(r.title, () => {
              leave();
              select(r.id);
            }),
          );
      }
      if (margin.children.length === 1)
        item("从聊天写稿、发群或审稿后，可在这里回到对应的话题。");
    }
    async function pick(done) {
      await flush();
      await init();
      const picker = $("#bookPicker"),
        rows = $("#pickRows"),
        search = $("#pickSearch");
      search.hidden = false;
      search.value = "";
      const render = async () => {
        const term = search.value;
        const hits = await api("list", { q: term });
        if (search.value !== term || !picker.open || search.hidden) return;
        rows.replaceChildren();
        for (const hit of hits)
          rows.append(
            btn(hit.title || hit.preview.slice(0, 40) || "无题", async () => {
              const { data } = await api("read", { id: hit.id });
              if (!picker.open) return;
              const lines = [];
              const walk = (node) => {
                if (["heading", "paragraph", "codeBlock"].includes(node.type))
                  lines.push(
                    (node.content || [])
                      .map(
                        (c) => c.text || (c.type === "hardBreak" ? "\n" : ""),
                      )
                      .join(""),
                  );
                else node.content?.forEach(walk);
              };
              walk(data.doc);
              const text = [data.title, ...lines].join("\n").trim();
              if (!text) return alert("这篇文章没有文字");
              picker.close();
              done(text);
            }),
          );
        if (!hits.length) rows.textContent = "没有找到文章";
      };
      rows.replaceChildren();
      picker.showModal();
      search.oninput = render;
      await render();
    }
    q("reviewArticle").onclick = async () => {
      if (asking || uploading || opening) return alert("请等书房处理完成");
      await flush();
      const manuscript = plain(ed.state.doc);
      if (!manuscript.trim()) return alert("请先写下正文");
      if (manuscript.length > 30000) return alert("全文审稿最多 30,000 字符");
      const notes = book.data.notes
        .filter((n) => !n.done && n.who !== "我")
        .map((n) => n.who + " · " + n.reply)
        .join("\n")
        .slice(0, 8000);
      openBrief("edit", {
        manuscript,
        origin: { id: book.id, rev: book.rev, notes },
      });
    };
    async function bringBack(room, w, text) {
      if (opening || asking || uploading) return alert("请等书房处理完成");
      await flush();
      const source = (await api("links", { room })).find((l) => l.base);
      if (id !== room) return;
      if (!source || w.mode !== "edit") return newFrom(text, room);
      const next = text.split("\n");
      await openBook(source.book);
      if (book?.id !== source.book) return;
      const lines = reviewLines(ed.state.doc);
      if (
        book.rev !== source.base ||
        plain(ed.state.doc) !== w.source ||
        lines.length !== next.length
      ) {
        if (
          confirm(
            "原稿或段落结构已经变化。保留原稿，将审稿结果另存为纯文字新稿？",
          )
        )
          return newFrom(text, room);
        return;
      }
      if (text === w.source) return;
      if (
        !confirm(
          "把所选修改保存为书房新版本？保留旧版和插图，改写部分的局部格式可能变化。",
        )
      )
        return;
      const tr = ed.state.tr;
      for (let i = lines.length - 1; i >= 0; i--) {
        const { from, text: before } = lines[i],
          after = next[i];
        if (before === after) continue;
        let a = 0,
          end = 0;
        while (a < before.length && before[a] === after[a]) a++;
        while (
          end < Math.min(before.length, after.length) - a &&
          before[before.length - 1 - end] === after[after.length - 1 - end]
        )
          end++;
        if (a && /[\uD800-\uDBFF]/.test(before[a - 1])) a--;
        if (end && /[\uDC00-\uDFFF]/.test(before[before.length - end])) end--;
        tr.insertText(
          after.slice(a, after.length - end),
          from + a,
          from + before.length - end,
        );
      }
      if (plain(tr.doc) !== text)
        return alert("无法安全对齐原稿，请从工作区下载所选全文");
      ed.view.dispatch(tr);
      await flush();
    }
    async function versions() {
      await flush();
      side("历史版本");
      const key = book.id;
      if (!key) {
        item("还没有历史版本。");
        return;
      }
      const rows = await api("history", { id: key });
      if (key !== book.id || mode !== "历史版本") return;
      if (!rows.length) item("修改保存后，旧版会留在这里。");
      for (const r of rows)
        margin.append(
          btn(stamp(r.updated) + " · v" + r.rev, async () => {
            const { data: d } = await api("read", { id: key, rev: r.rev });
            if (key !== book.id) return;
            side("版本 " + r.rev);
            const texts = [];
            function walk(node) {
              if (node.text) texts.push(node.text);
              if (node.type === "image") texts.push("【图】");
              node.content?.forEach(walk);
              if (node.type === "paragraph") texts.push("\n");
            }
            walk(d.doc);
            item("恢复标题、正文和封面，保留当前素材、批注、收藏与发表状态。");
            item(d.title + "\n" + texts.join(""), [
              btn("另存为新稿", async () => {
                if (asking || uploading) return alert("请等书房处理完成");
                if (opening) return;
                await openBook();
                title.value = (d.title || "无题") + " · 副本";
                ed.commands.setContent(d.doc, { emitUpdate: false });
                book.data = { ...d, star: false, published: false };
                paintCover();
                fit();
                update();
                mark();
                await flush();
              }),
              btn("恢复此版", async () => {
                if (asking || uploading) return alert("请等书房处理完成");
                await flush();
                title.value = d.title;
                ed.commands.setContent(d.doc, { emitUpdate: false });
                book.data.cover = d.cover || "";
                update();
                paintCover();
                fit();
                mark();
                margin.hidden = true;
                await flush();
              }),
              btn("返回", versions),
            ]);
          }),
        );
    }
    async function exportHTML() {
      const doc = clean();
      for (const img of doc.querySelectorAll("img"))
        img.src = await asData(await (await fetch(img.src)).blob());
      downloadDocument(
        (title.value || "文章") + ".html",
        '<!doctype html><meta charset="utf-8"><style>body{margin:5% auto;max-width:680px;line-height:1.9;padding:16px}img{max-width:100%}</style>' +
          doc.innerHTML,
        true,
      );
    }
    q("bookMenu").onchange = (e) => {
      const key = e.target.value;
      e.target.value = "";
      return {
        notes,
        rooms: related,
        trash: trashCurrent,
        group,
        cover: () => choose(true),
        versions,
        html: exportHTML,
        export: () =>
          downloadDocument(
            (title.value || "文章") + ".md",
            "# " + title.value + "\n\n" + ed.getMarkdown(),
          ),
        published: () => {
          book.data.published = !book.data.published;
          update();
          mark();
          saveLabel.textContent = book.data.published
            ? "已标记发表"
            : "已取消标记";
        },
      }[key]();
    };
    async function take(post) {
      if (!book) {
        const last = localStorage.getItem("lastBook");
        if (last && (await api("list", { q: "" })).some((r) => r.id === last))
          await openBook(last);
        else await openBook();
      }
      visible();
      studio.hidden = false;
      q("books").hidden = true;
      preview(false);
      side("带回书房");
      item(post.text, [
        btn("插入正文", () => insertText(post.text, ed.state.selection.to)),
        btn("存素材", () => collect(post.text)),
      ]);
      if (post.photo)
        margin.append(
          btn("插入这张图", async () =>
            imageFile(await (await fetch("/photos/" + post.photo.key)).blob()),
          ),
        );
    }
    // Build from serialized editor content, never from decorations or raw pasted HTML.
    function clean() {
      const div = el("div", "");
      const h = el("h1", title.value);
      if (title.value) div.append(h);
      if (safeImage(book.data.cover)) {
        const cover = el("img", "");
        cover.src = book.data.cover;
        div.append(cover);
      }
      const body = el("div", "");
      body.innerHTML = ed.getHTML();
      for (const img of body.querySelectorAll("img"))
        if (!safeImage(img.getAttribute("src"))) img.remove();
      for (const a of body.querySelectorAll("a"))
        if (!/^https?:/i.test(a.href)) a.replaceWith(...a.childNodes);
      div.append(...body.childNodes);
      return div;
    }
    let steps = [],
      index = 0,
      desktop = false,
      copying = false,
      all;
    function queue() {
      const div = clean();
      steps = [];
      index = 0;
      if (title.value) {
        steps.push({ name: "标题", text: title.value });
        div.firstElementChild.remove();
      }
      if (safeImage(book.data.cover)) {
        steps.push({ name: "封面", src: book.data.cover });
        div.firstElementChild.remove();
      }
      const part = el("div", ""),
        whole = el("div", "");
      let count = 0,
        num = 0;
      function fragment(box, name) {
        const copy = box.cloneNode(true);
        for (const br of copy.querySelectorAll("br")) br.replaceWith("\n");
        for (const li of copy.querySelectorAll("li")) li.prepend("\n• ");
        const text = [...copy.children]
          .map((n) => n.textContent)
          .join("\n\n")
          .trim();
        return { text, html: box.innerHTML, name };
      }
      function emit() {
        const f = fragment(part, "正文 " + (count + 1));
        if (f.text) {
          steps.push(f);
          count++;
        }
        part.replaceChildren();
      }
      // Images inside a quote or a list must also become their own paste step.
      function flatten(box) {
        const out = [];
        for (const n of [...box.children]) {
          if (n.querySelector("img")) out.push(...flatten(n));
          else out.push(n);
        }
        return out;
      }
      for (const n of flatten(div)) {
        if (n.tagName === "IMG") {
          emit();
          steps.push({ name: "插图 " + ++num, src: n.getAttribute("src") });
          continue;
        }
        if (/^H[12]$/.test(n.tagName)) {
          const b = el("strong", "");
          b.append(...n.childNodes);
          n.append(b);
        }
        whole.append(n.cloneNode(true));
        part.append(n);
        if (q("onePara").checked) emit();
      }
      emit();
      all = fragment(whole, "整篇正文");
      q("allText").disabled = !all.text;
      q("steps").replaceChildren(
        ...steps.map((s, i) => {
          const b = btn("", () => copy(i));
          b.append(el("b", s.name));
          if (s.src) {
            const img = el("img", "");
            img.src = s.src;
            b.append(img);
          } else b.append(el("span", s.text.slice(0, 70)));
          return b;
        }),
      );
    }
    function highlight() {
      Array.from(q("steps").children).forEach((b, i) => {
        b.classList.toggle("picked", index === i);
        b.classList.toggle("done", !!steps[i].copied);
      });
      q("steps").children[index]?.scrollIntoView({ block: "nearest" });
      q("prevStep").disabled = !index;
      q("nextStep").disabled = index >= steps.length - 1;
    }
    async function copy(i) {
      if (copying || q("xQueue").hidden) return;
      const s = i === -1 ? all : steps[i];
      if (!s) return;
      copying = true;
      const msg = q("copyStatus");
      msg.textContent = "复制中…";
      try {
        if (desktop)
          await api("copy", { src: s.src, text: s.text, html: s.html });
        else if (s.src) {
          const blob = await (await fetch(s.src)).blob();
          await navigator.clipboard.write([
            new ClipboardItem({ "image/png": await raster(blob, "image/png") }),
          ]);
        } else {
          const data = {
            "text/plain": new Blob([s.text], { type: "text/plain" }),
          };
          if (s.html)
            data["text/html"] = new Blob([s.html], { type: "text/html" });
          await navigator.clipboard.write([new ClipboardItem(data)]);
        }
        s.copied = true;
        if (i >= 0) index = i;
        highlight();
        msg.textContent =
          "已复制" +
          s.name +
          "，请在 X 粘贴" +
          (s.src ? "，等图片加载后再继续" : "");
      } catch (e) {
        msg.textContent = "未复制，点击项目重试 · " + e.message;
      } finally {
        copying = false;
      }
    }
    q("onePara").onchange = () => {
      queue();
      highlight();
      q("copyStatus").textContent = "队列已重排，请点选需要复制的部分";
    };
    q("prevStep").onclick = () => copy(index - 1);
    q("nextStep").onclick = () => copy(index + 1);
    q("copyStep").onclick = () => copy(index);
    q("allText").onclick = () => copy(-1);
    q("toX").onclick = async () => {
      if (uploading) return alert("图片处理中");
      await flush();
      queue();
      if (!steps.length) return alert("先写点内容吧");
      bookmark();
      focusMode(false);
      split(false);
      studio.hidden = true;
      q("xQueue").hidden = false;
      root.classList.add("queuing");
      q("queueHint").textContent =
        "按顺序复制，在 X 手动粘贴。标题和封面单独放，正文小标题请核对。";
      desktop = (await api("pin", { pin: true })).desktop;
      highlight();
      await copy(0);
    };
    q("quitQueue").onclick = async () => {
      await api("pin", { pin: false });
      q("xQueue").hidden = true;
      studio.hidden = false;
      root.classList.remove("queuing");
      fit();
      ed.view.focus();
    };
    return {
      take,
      privateClosed,
      chatControls,
      hasRequest,
      refreshComposer,
      compose,
      extras,
      cancelDraft,
      submitWriting,
      observeReplies,
      adopt,
      pick,
      newFrom,
      bringBack,
      leave,
      async flush() {
        await flush();
        return !uploading && !asking;
      },
      next: () => copy(index + 1),
      shortcut(ok) {
        if (ok)
          q("queueHint").textContent =
            "在 X 粘贴后按 Alt / ⌥ + Shift + C 复制下一项。封面单独放，请核对小标题。";
      },
    };
  })();
