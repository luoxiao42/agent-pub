const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  clipboard,
  globalShortcut,
  screen,
  dialog,
  Notification,
  nativeImage,
  shell,
  systemPreferences,
} = require("electron");
const { spawn } = require("node:child_process");
const { join, dirname } = require("node:path");
const { createInterface } = require("node:readline");
const windowKey = require("node:crypto").randomUUID();
const origin = "http://127.0.0.1:3210";
let win,
  tray,
  child,
  ready = false,
  quitting = false,
  lastNotice = 0;
const win32 = process.platform === "win32";
const pref = (k) => !win32 && systemPreferences.getUserDefault(k, "boolean");
const set = (k, v) => systemPreferences.setUserDefault(k, "boolean", v);
const accelerator = "Alt+Shift+C";
let studyBounds;
function pinStudy(w, on) {
  if (!on) {
    if (!studyBounds) return;
    globalShortcut.unregister(accelerator);
    const old = studyBounds;
    studyBounds = null;
    if (!w || w.isDestroyed()) return;
    w.setAlwaysOnTop(false);
    w.setMinimumSize(800, 580);
    w.setBounds(old);
    return;
  }
  if (studyBounds || !w) return;
  studyBounds = w.getBounds();
  const area = screen.getDisplayMatching(studyBounds).workArea;
  w.setMinimumSize(320, 380);
  w.setBounds({
    x: area.x + area.width - 374,
    y: area.y + 16,
    width: 358,
    height: Math.min(690, area.height - 32),
  });
  w.setAlwaysOnTop(true, "floating");
  const ok = globalShortcut.register(accelerator, () => {
    if (studyBounds && !w.isDestroyed() && w.isVisible())
      void w.webContents
        .executeJavaScript("window.study?.next()")
        .catch(() => {});
  });
  void w.webContents
    .executeJavaScript("window.study?.shortcut(" + ok + ")")
    .catch(() => {});
}
function show() {
  if (!ready || quitting) return;
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    return;
  }
  const w = (win = new BrowserWindow({
    ...(win32 ? { icon: join(__dirname, "tray.png") } : {}),
    width: 1240,
    height: 850,
    minWidth: 800,
    minHeight: 580,
    show: false,
    backgroundColor: "#faf9f6",
    title: "Agent Pub",
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      devTools: false,
      spellcheck: false,
    },
  }));
  w.once("ready-to-show", () => w.show());
  w.on("close", (e) => {
    if (!quitting && !pref("ReleaseOnClose")) {
      e.preventDefault();
      w.hide();
    }
  });
  w.webContents.on("did-start-loading", () => pinStudy(w, false));
  w.on("closed", () => {
    pinStudy(null, false);
    win = null;
  });
  const wc = w.webContents;
  wc.session.webRequest.onBeforeSendHeaders((details, callback) => {
    if (
      details.webContentsId === wc.id &&
      new URL(details.url).origin === origin
    )
      details.requestHeaders["X-Agent-Pub-Window"] = windowKey;
    callback({ requestHeaders: details.requestHeaders });
  });
  wc.session.setPermissionRequestHandler((_wc, _permission, cb) => cb(false));
  wc.session.setPermissionCheckHandler(() => false);
  wc.on("will-navigate", (e) => e.preventDefault());
  wc.on("will-redirect", (e) => e.preventDefault());
  wc.setWindowOpenHandler(({ url }) => {
    try {
      const u = new URL(url);
      if (
        ["http:", "https:"].includes(u.protocol) &&
        !u.username &&
        !u.password &&
        dialog.showMessageBoxSync(w, {
          message: "在默认浏览器打开外部链接？",
          detail: u.href,
          buttons: ["取消", "打开"],
          defaultId: 0,
          cancelId: 0,
        }) === 1
      )
        shell
          .openExternal(u.href)
          .catch(() =>
            dialog.showErrorBox("无法打开链接", "请检查默认浏览器。"),
          );
    } catch {}
    return { action: "deny" };
  });
  wc.on("render-process-gone", () => {
    if (!quitting && !w.isDestroyed()) w.destroy();
  });
  w.loadURL(origin + "/").catch(() => {
    if (!quitting && !w.isDestroyed())
      dialog.showErrorBox("加载失败", "请退出并重新打开 Agent Pub。");
  });
}
function notice() {
  if (
    quitting ||
    win?.isFocused() ||
    !pref("NotifyReplies") ||
    Date.now() - lastNotice < 5000
  )
    return;
  lastNotice = Date.now();
  const n = new Notification({
    title: "Agent Pub",
    body: "聊天室有新回复",
    silent: true,
  });
  n.on("click", show);
  n.show();
}
function menus() {
  const toggle = (label, key, warning) => ({
    label,
    type: "checkbox",
    checked: pref(key),
    click: (item) => {
      if (
        item.checked &&
        warning &&
        dialog.showMessageBoxSync({
          message: warning,
          buttons: ["取消", "开启"],
          cancelId: 0,
          defaultId: 0,
        }) !== 1
      )
        item.checked = false;
      set(key, item.checked);
    },
  });
  const actions = [
    { label: "打开聊天室", accelerator: "Cmd+O", click: show },
    toggle("后台回复通知", "NotifyReplies"),
    toggle(
      "关闭窗口时释放内存",
      "ReleaseOnClose",
      "关窗后会丢弃所有未发送草稿和未保存的表单，后台讨论会继续。",
    ),
    toggle(
      "沿用 zsh 的 DeepSeek 密钥",
      "UseZshDeepSeekKey",
      "下次启动将运行 zsh 登录和交互配置以读取 DEEPSEEK_API_KEY。仅在信任这些配置时开启。",
    ),
    { type: "separator" },
    { label: "退出 Agent Pub", role: "quit", accelerator: "Cmd+Q" },
  ];
  if (win32) actions.splice(1, 3);
  const image = nativeImage
    .createFromPath(join(__dirname, "tray.png"))
    .resize({ width: 18 });
  if (!win32) image.setTemplateImage(true);
  tray = new Tray(image);
  tray.setToolTip("Agent Pub");
  tray.setContextMenu(Menu.buildFromTemplate(actions));
  if (win32) {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { label: "Agent Pub", submenu: actions },
        { role: "editMenu" },
        {
          role: "viewMenu",
          submenu: [
            { role: "reload" },
            { role: "resetZoom" },
            { role: "zoomIn" },
            { role: "zoomOut" },
          ],
        },
      ]),
    );
    return;
  }
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "Agent Pub",
        submenu: [
          { role: "about" },
          { role: "hide" },
          { role: "hideOthers" },
          { role: "unhide" },
          { type: "separator" },
          actions[0],
          { role: "quit", label: "退出 Agent Pub" },
        ],
      },
      { role: "editMenu" },
      {
        label: "显示",
        submenu: [
          { role: "resetZoom" },
          { role: "zoomIn" },
          { role: "zoomOut" },
          { role: "togglefullscreen" },
        ],
      },
      { role: "windowMenu" },
    ]),
  );
}
function start() {
  const bin = dirname(process.execPath),
    home = app.getPath("home");
  const env = {};
  for (const k of "HOME USER LOGNAME TMPDIR LANG SHELL DEEPSEEK_API_KEY HTTPS_PROXY HTTP_PROXY NO_PROXY ALL_PROXY CODEX_BIN AGY_BIN GROK_BIN GROK_IMAGE_MODEL GEMINI_MODEL CODEX_HOME".split(
    " ",
  ))
    if (process.env[k]) env[k] = process.env[k];
  if (win32) {
    for (const k of "USERPROFILE APPDATA LOCALAPPDATA SystemRoot WINDIR TEMP TMP COMSPEC PATHEXT ProgramFiles".split(
      " ",
    ))
      if (process.env[k]) env[k] = process.env[k];
    env.PATH = [
      bin,
      process.env.PATH,
      join(home, ".grok", "bin"),
      join(home, ".agent-pub", "bin"),
    ]
      .filter(Boolean)
      .join(";");
  } else
    env.PATH = [
      bin,
      "/usr/bin",
      "/bin",
      "/usr/sbin",
      "/sbin",
      "/opt/homebrew/bin",
      "/usr/local/bin",
      ...[".local", ".grok", ".agent-pub", ".npm-global", ".bun"].map((p) =>
        join(home, p, "bin"),
      ),
    ].join(":");
  env.AGENT_PUB_DESKTOP = pref("UseZshDeepSeekKey") ? "zsh" : "app";
  env.AGENT_PUB_WINDOW_KEY = windowKey;
  child = spawn(join(bin, win32 ? "node.exe" : "node"), ["src/server.ts"], {
    cwd: join(process.resourcesPath, "server"),
    windowsHide: true,
    env,
    stdio: ["pipe", "pipe", "pipe", "ipc"],
  });
  child.on("message", async (m) => {
    const server = child;
    if (m?.kind === "study") return pinStudy(win, m.pin);
    if (m?.kind === "bookCopy" && server) {
      let ok = false;
      try {
        if (studyBounds && win?.isVisible()) {
          if (m.image) {
            const image = nativeImage.createFromBuffer(
              Buffer.from(m.image, "base64"),
            );
            if (image.isEmpty()) throw Error();
            clipboard.writeImage(image);
          } else
            clipboard.write(
              m.html ? { text: m.text, html: m.html } : { text: m.text },
            );
          ok = true;
        }
      } catch {}
      if (server.connected) server.send({ kind: "bookCopied", key: m.key, ok });
      return;
    }
    if (m?.kind !== "choose" || !win || !server) return;
    const reply = await dialog
      .showOpenDialog(win, {
        title: "授权这次私聊使用项目目录",
        properties: ["openDirectory"],
      })
      .catch(() => null);
    if (server.connected)
      server.send({ key: m.key, path: reply?.filePaths[0] || "" });
  });
  let hint = "请检查安装完整性以及数据目录权限。";
  child.stderr.on("data", (data) => {
    if (/EADDRINUSE|database is locked/.test(data.toString()))
      hint = "请先关闭占用 3210 端口或正在使用本机数据的另一个聊天室。";
  });
  child.on("error", () => {
    hint = "内置 Node 无法启动。";
  });
  child.stdin.on("error", () => {});
  createInterface({ input: child.stdout }).on("line", (line) => {
    if (line === "Agent Pub → " + origin && !ready) {
      ready = true;
      show();
    }
    if (line === "reply") notice();
  });
  child.once("close", () => {
    child = null;
    ready = false;
    if (!quitting) dialog.showErrorBox("聊天室已停止", hint);
    app.quit();
  });
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", show);
  app.on("activate", show);
  app.on("window-all-closed", () => {});
  let flushing = false;
  app.on("before-quit", (e) => {
    // Finish debounced document writes before closing the local server.
    if (!quitting && child && ready && win && !win.isDestroyed()) {
      e.preventDefault();
      if (flushing) return;
      flushing = true;
      const wc = win.webContents;
      const timeout = new Promise((resolve) =>
        setTimeout(() => resolve(false), 4000).unref(),
      );
      Promise.race([
        timeout,
        wc
          .executeJavaScript("window.study?.flush() ?? true")
          .catch(() => false),
      ]).then((saved) => {
        flushing = false;
        if (
          !saved &&
          dialog.showMessageBoxSync({
            message: "文稿未能确认保存，仍要退出吗？",
            buttons: ["返回检查", "放弃未保存的修改并退出"],
            cancelId: 0,
            defaultId: 0,
          }) !== 1
        )
          return show();
        quitting = true;
        if (!saved && win && !win.isDestroyed()) win.destroy();
        app.quit();
      });
      return;
    }
    quitting = true;
    if (!child) return;
    e.preventDefault();
    if (!child.stdin.writableEnded) {
      child.stdin.end();
      setTimeout(() => child?.kill(), 5000).unref();
    }
  });
  app.whenReady().then(() => {
    menus();
    start();
  });
}
