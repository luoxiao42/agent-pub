import AppKit

final class Launcher: NSObject, NSApplicationDelegate {
  private let status = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
  private let state = NSMenuItem(title: "正在开店…", action: nil, keyEquivalent: "")
  private let show = NSMenuItem(title: "打开聊天室", action: #selector(openRoom), keyEquivalent: "")
  private let retry = NSMenuItem(title: "重新启动", action: #selector(start), keyEquivalent: "")
  private let useKey = NSMenuItem(
    title: "沿用 zsh 的 DeepSeek 密钥", action: #selector(toggleKey), keyEquivalent: "")
  private var service: Process?
  private var input: Pipe?
  private var ready = false
  private var quitting = false
  private var errorHint = ""
  private let keyPreference = "UseZshDeepSeekKey"
  private let room = URL(string: "http://127.0.0.1:3210/")!

  func applicationDidFinishLaunching(_ notification: Notification) {
    let menu = NSMenu()
    status.button?.image = NSImage(
      systemSymbolName: "bubble.left.and.bubble.right.fill", accessibilityDescription: "Agent Pub")
    status.button?.toolTip = "Agent Pub"
    for item in [state, show, retry, useKey] {
      item.target = self
      menu.addItem(item)
    }
    menu.addItem(.separator())
    menu.addItem(
      withTitle: "退出 Agent Pub", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    status.menu = menu
    useKey.state = UserDefaults.standard.bool(forKey: keyPreference) ? .on : .off
    start()
  }

  @objc func toggleKey() {
    if useKey.state == .off {
      let alert = NSAlert()
      alert.messageText = "启动时从 zsh 读取 DeepSeek 密钥？"
      alert.informativeText = "会运行你的 zsh 登录与交互配置，读取 DEEPSEEK_API_KEY。密钥不会另存。仅在信任这些配置时开启。下次启动生效。"
      alert.addButton(withTitle: "开启")
      alert.addButton(withTitle: "取消")
      guard alert.runModal() == .alertFirstButtonReturn else { return }
    }
    useKey.state = useKey.state == .on ? .off : .on
    UserDefaults.standard.set(useKey.state == .on, forKey: keyPreference)
  }

  @objc func openRoom() { if ready { NSWorkspace.shared.open(room) } }
  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool
  {
    if ready { openRoom() } else if service == nil { start() }
    return true
  }
  func failure(_ hint: String) {
    ready = false
    service = nil
    input = nil
    state.title = "Agent Pub · 已停止"
    show.isHidden = true
    retry.isHidden = false
    let alert = NSAlert()
    alert.messageText = "聊天室未启动"
    alert.informativeText = hint
    alert.addButton(withTitle: "重试")
    alert.addButton(withTitle: "退出")
    NSApp.activate(ignoringOtherApps: true)
    if alert.runModal() == .alertFirstButtonReturn { start() } else { NSApp.terminate(nil) }
  }
  @objc func start() {
    guard service == nil else { return }
    ready = false
    retry.isHidden = true
    show.isHidden = true
    state.title = "Agent Pub · 正在启动…"
    errorHint = "请检查应用是否完整，或是否已在终端启动了聊天室。"
    let app = Bundle.main
    let root = app.resourceURL!.appendingPathComponent("server")
    let bin = app.executableURL!.deletingLastPathComponent()
    let home = FileManager.default.homeDirectoryForCurrentUser.path
    let task = Process()
    let output = Pipe()
    let errors = Pipe()
    let control = Pipe()
    task.executableURL = bin.appendingPathComponent("node")
    task.arguments = ["src/server.ts"]
    task.currentDirectoryURL = root
    let env = ProcessInfo.processInfo.environment
    var vars = env.filter {
      [
        "HOME", "USER", "LOGNAME", "TMPDIR", "LANG", "SHELL", "DEEPSEEK_API_KEY", "HTTPS_PROXY",
        "HTTP_PROXY", "NO_PROXY", "ALL_PROXY", "CODEX_BIN", "AGY_BIN", "GROK_BIN", "GEMINI_MODEL",
        "CODEX_HOME",
      ].contains($0.key)
    }
    vars["PATH"] = [
      bin.path, "/usr/bin", "/bin", "/usr/sbin", "/sbin", "/opt/homebrew/bin", "/usr/local/bin",
      home + "/.local/bin", home + "/.grok/bin", home + "/.agent-pub/bin",
      home + "/.npm-global/bin", home + "/.bun/bin",
    ].joined(separator: ":")
    vars["AGENT_PUB_DESKTOP"] = useKey.state == .on ? "zsh" : "app"
    task.environment = vars
    task.standardOutput = output
    task.standardError = errors
    task.standardInput = control
    service = task
    input = control
    DispatchQueue.global().async {
      let handle = output.fileHandleForReading
      var line = Data()
      while true {
        let chunk = handle.availableData
        if chunk.isEmpty { break }
        line.append(chunk)
        if line.contains(10) {
          guard String(decoding: line, as: UTF8.self).hasPrefix("Agent Pub → http://127.0.0.1:3210")
          else { break }
          DispatchQueue.main.async {
            guard self.service === task, task.isRunning, !self.quitting else { return }
            self.ready = true
            self.state.title = "Agent Pub · 本机运行中"
            self.show.isHidden = false
            self.openRoom()
          }
          break
        }
      }
    }
    DispatchQueue.global().async {
      let data = errors.fileHandleForReading.readDataToEndOfFile()
      let msg = String(decoding: data, as: UTF8.self)
      DispatchQueue.main.async {
        guard self.service === task else { return }
        if msg.contains("EADDRINUSE") {
          self.errorHint = "端口 3210 已被占用。请关闭使用这个端口的程序再重试。"
        } else if msg.contains("database is locked") {
          self.errorHint = "另一个聊天室正在使用本机数据。请先关闭终端里的 Agent Pub 再重试。"
        } else if msg.contains("0700") {
          self.errorHint = "请确认个人目录下的 .agent-pub 目录只有你本人可以访问（0700）。"
        }
      }
    }
    task.terminationHandler = { _ in
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
        guard self.service === task else { return }
        if self.quitting {
          NSApp.reply(toApplicationShouldTerminate: true)
        } else {
          self.failure(self.errorHint)
        }
      }
    }
    do { try task.run() } catch { failure("未能启动内置运行环境。请重新安装 Agent Pub。") }
  }
  func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
    guard let task = service, task.isRunning else { return .terminateNow }
    quitting = true
    try? input?.fileHandleForWriting.close()
    DispatchQueue.main.asyncAfter(deadline: .now() + 5) {
      if task.isRunning { task.terminate() }
    }
    return .terminateLater
  }
}
let app = NSApplication.shared
let launcher = Launcher()
app.setActivationPolicy(.accessory)
app.delegate = launcher
app.run()
