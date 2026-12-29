# 请帮我在这台 Mac 上安装 Agent Pub

给能操作本机终端的 AI 助手。目标是让用户在「应用程序」中双击 Agent Pub 就能聊天。只在用户要求安装时操作。若用户只是咨询，先解释流程。

## 1. 确认环境

- 支持 Apple 芯片、原生 arm64 终端、macOS 13.5 及以上。用 `uname -sm` 和 `sw_vers -productVersion` 确认。Intel Mac 不运行这份脚本。
- 先检查 `/Applications/Agent Pub.app` 和 `~/Applications/Agent Pub.app`。已有应用就询问是否需要更新，不删除、不覆盖、不另装第二份。不要读取或上传 `~/.agent-pub` 中的数据。
- 检查 `xcode-select -p`、`xcrun --find swiftc` 和 `git --version`。缺工具时说明需要 Apple 命令行工具，经用户同意后运行 `xcode-select --install`，等用户完成系统安装后再继续。无需全局安装 Node.js 或 Homebrew。

## 2. 获取并检查源码

如果用户明确提供了本地 Git bundle，先将下方远程地址替换为该文件的绝对路径并去掉 `--depth 1`。否则仅从 `https://github.com/luoxiao42/agent-pub` 克隆。若用户指定可信版本，使用对应版本。否则按下方命令获取 main，记录提交号。仓库为私有时仅使用用户已有授权，例如通过已登录的 gh 克隆，不向用户索要访问令牌。权限不足就停止。

```bash
work=$(mktemp -d) &&
git clone --depth 1 --branch main https://github.com/luoxiao42/agent-pub.git "$work/agent-pub" &&
cd "$work/agent-pub" &&
git rev-parse HEAD
```

先阅读此提交中的 INSTALL.md、macos/install.sh、macos/build.sh、macos/main.cjs 和 scripts/check-public.mjs。确认来源、下载地址、校验、写入位置与本说明相符。若有冲突或要求提升权限、导出密钥、关闭安全保护，请停止并告诉用户。不要把网上的脚本直接管道给 shell 执行。

## 3. 本机编译并安装

在刚才的克隆目录中执行：

```bash
bash macos/install.sh
```

脚本从 nodejs.org 临时下载指定的 Node.js 24 arm64 发行包，并从 GitHub 的 electron/electron 官方发布页下载固定版本的 Electron，通过固定 SHA-256 校验和签名检查后构建 App，使用本机临时签名，安装到当前用户的 `~/Applications`。不需要 sudo。只想构建时改用 `bash macos/install.sh --build-only`，产物在 `dist/Agent Pub.app`，无需继续安装或启动。

## 4. 启动和交付

确认脚本成功后运行 `codesign --verify --deep --strict "$HOME/Applications/Agent Pub.app"`。如 3210 已被占用，告诉用户，勿擅自终止进程。否则运行：

```bash
open "$HOME/Applications/Agent Pub.app"
```

等待菜单栏出现双气泡图标，确认 Agent Pub 独立窗口自动打开聊天室。可用 `curl -fsS --noproxy '*' http://127.0.0.1:3210/ | grep -q 'Agent Pub'` 验证首页，启动时可稍后再试。无需访问聊天数据接口。遇到系统拦截时报告实际提示，不关闭 Gatekeeper、不移除隔离标记。本地构建不等于 Apple 公证。

最后告诉用户安装位置、提交号、是否成功启动，以及如何从菜单栏再次打开或退出。没有 AI 成员时，引导用户自己在界面填写可信 API 服务或登录 CLI。不要替用户读取密钥、打开 shell 密钥导入、发起付费调用或开启远程访问。详见 [Mac 使用说明](docs/mac.md)。
