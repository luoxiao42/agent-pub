# Windows x64 本地打包 · 实验版

**尚未在 Windows 真机验证。** 目标环境为 64 位 Windows 10/11、64 位 PowerShell、Git、系统自带的 curl.exe 和 tar.exe。暂不提供签名安装包。若系统或组织策略阻止运行，请报告具体提示，不要关闭安全保护。

## 交给本机 Agent

仅在用户明确要求时安装。用已有的仓库权限获取源码，不索要令牌，不读取旧聊天或密钥。如果用户给了本地 Git bundle，使用该文件代替下方远程地址。

1. 执行 `git clone https://github.com/luoxiao42/agent-pub.git agent-pub`，进入新目录，记录 `git rev-parse HEAD`。确认当前版本包含 `windows/install.ps1`，检查脚本、`windows/build.mjs`、`macos/main.cjs`（两平台共用的 Electron 入口）和 `scripts/check-public.mjs`。
2. 在普通权限的 PowerShell 中运行下方命令。不要用管理员身份，不要更改执行策略。若已有同名安装或构建输出，脚本会停止。更新时保留旧版及数据，另建干净克隆并使用 `-BuildOnly`。
3. 如果要启动，先确认本机 3210 端口空闲，再用下方命令打开。确认窗口显示本地已连接，托盘能退出。首次登录和密钥由用户本人处理，不调用付费模型。报告实际安装位置、提交号和测试结果。

```powershell
.\windows\install.ps1
Start-Process -FilePath (Join-Path $env:LOCALAPPDATA 'Programs\Agent Pub\Agent Pub.exe')
```

## 只打包

```powershell
.\windows\install.ps1 -BuildOnly
```

产物是 `dist\Agent Pub-win-x64\`。完整目录可移动，不能单独拿走 `Agent Pub.exe`。脚本下载官方 Node.js 24.24.0 和 Electron 45.8.2 的 Windows x64 压缩包，校验固定 SHA-256，并验证引导用的 Node 签名。打包仅复制 Git 提交中明确列出的运行文件，不附带登录信息、聊天记录和用户头像。安装不需要全局 Node。

## 功能范围

- 可从兼容 API 开始。原生 CLI 只查找可信 PATH 中的 codex.exe、agy.exe、grok.exe，或显式设置 CODEX_BIN、AGY_BIN、GROK_BIN 指向可执行文件。只有 .cmd 或 .ps1 包装器时请使用原生程序路径。各家 Windows 版参数和图片协议仍需实测。
- Windows 没有 Mac Vision 本地识字或私聊项目工具授权。截图可以附给支持图片的模型，也可以手填识别文字。联网搜索由成员接口决定。
- 聊天记录及 API 配置在 `%USERPROFILE%\.agent-pub`。Grok 文本请求使用专用目录内的临时文件，进程退出时清理，异常退出可能残留。请勿共享该目录。个人头像保存在当前应用的本地存储中。
- 卸载时先从托盘退出，再移除应用目录。不要删除用户数据。
