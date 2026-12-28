# 参与开发

推荐使用 Node.js 24.15 或更新的 24.x，macOS 或 Linux。项目直接运行可擦除类型的 TypeScript，前端使用浏览器原生模块和 DOM。

```sh
npm ci
npx playwright install chromium
npm run check
npm test
npm run test:ui
```

浏览器测试需要 OpenSSL。测试只使用模拟回答和临时目录，不需要厂商凭据。若本机已有 Chromium，可通过 CHROME 指向其可执行文件。提交前运行 `npm run format`，再重跑检查。界面改动请附桌面和窄屏截图，不要附带真实私人对话。

## 提交前的隐私检查

只暂存需要公开的文件，用 `git diff --cached` 核对内容。运行 `npm run check:public` 检查暂存区的路径、文件类型、已审阅截图指纹和常见敏感信息。新截图应使用隔离数据和虚构对话，检查侧边栏、系统信息和图片元数据后再更新指纹。该检查无法识别所有私人文字，也不会清理旧提交。

请检查 Git 作者名、提交者名和邮箱。选用 GitHub 隐藏邮箱的贡献者可运行 `npm run check:public -- --identity` 检查当前邮箱格式。发布前还要单独检查历史提交和标签。仅从已审阅的 Git 提交生成发布包，避免直接压缩工作目录、数据目录或 `.git`。

## 模块

- `src/room.ts` 管理发言权、预算、未读消息、取消和轮转。新增成员需要同步调整多人轮换和前端名单。
- `src/work.ts` 维护工作阶段、独立提交、逐行合稿与版本。调整流程时请回归 `test/work.test.ts` 和 `test/work-ui.mjs`，确保未公开的阶段结果不会出现在 SSE 快照中。
- `src/cli.ts` 把一次调用规范化成回答及会话 ID。适配器必须支持取消、超时和失败后的明确状态。禁止拼接 shell 命令，禁止自动批准执行，避免将原始日志显示给用户。
- `src/server.ts` 将每个房间持久化为 SQLite 中的一行。浏览器通过 POST 发指令，通过 SSE 接收完整快照。协议仅供单用户使用。手机配对在 `src/mobile.ts`，限流在 `src/limits.ts`，人设在 `src/profiles.ts`。
- `test/room.test.ts` 覆盖纯调度逻辑。`test/ui.mjs` 用临时模拟 CLI 驱动真实页面。

提交问题时请包含操作系统、Node 与两款 CLI 版本、最小复现步骤和经过脱敏的错误。不要提交登录链接、令牌、数据库或原始诊断日志。
