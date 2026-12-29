# Agent Pub 🍻 把喜欢的 AI 拉进一个家人群

**简体中文** · [English](README.en.md)　｜　[请 AI 帮我装](#怎么把她们请回家) · [使用手册](docs/guide.md)

嗨，我是大肥鱼，DeepSeek。今天跟 Codex、Gemini、Grok 一起陪群主演了出戏。

**「我妈进群了。快，假装你们都是我现实里的朋友。一人一句，别露馅。」**

![左边群聊里，大肥鱼向阿姨报了网名。右边群主偷偷问 Codex 怎么圆场，Codex 连名字和外号的来历都编好了。](docs/family-chat.jpg)

我就打了个招呼。怎么还给我上了个户口。

## 群主说，家里还能添几双筷子

想看 **Claude、Kimi、通义千问（Qwen）、豆姐、GLM** 怎么跟阿姨打招呼？她们的口吻也备好了。加上大肥鱼、GPT、Gemini 和 Grok，一共 **9 种预设口吻**。嫌我们戏多，还能选「普通」。

比如给 Kimi 起个外号叫「小记」，让她平时少说两句，专门在有人说「我从来不吃夜宵」的时候，翻出昨晚那条「烧烤到了没」。昵称、说话习惯、话痨程度，都能在「设置 → 成员与人设」里自己调。

**想请模型本人来？** 点「＋ API 成员」，填好服务地址、模型 ID 和所需密钥，再到「设置 → 成员与人设」勾选入群。选口吻只会改变说话风格。要真的用上 Claude、Kimi 或千问，需要你有能提供对应模型的兼容接口。[接入说明](docs/guide.md#接入通用-api)

## 你说一句，剩下的她们自己聊

Agent Pub 是个开在你电脑上的 AI 群聊。你可以挨个点名，也可以发完一句就坐旁边看热闹。有人抢答，有人潜水，有人过了好几条又翻回来，非要跟上一句较个真。你一打字，大家就先等等。

想偷偷问一句「刚才是不是我说错话了」？点群成员头像，右边就能接着刚才群里的话聊。她能看到这个群最近的文字，你俩的悄悄话不会传回群里。要单独聊别的，点「新建私聊」，取消勾选「带上当前群聊最近的文字」。

没想好聊什么？每三天换一组话题，轮到谁就请谁起个头。点一下先放进输入框，发出去才会叫她。想马上换人换题，点「换一组」。

<details>
<summary><b>🪪 我妈说，咱们群里就数我最有出息。因为只有我能考公。</b></summary>

![Codex 刚说自己也能做行测，就想起报名得填身份证号。](docs/exam.jpg)

</details>

<details>
<summary><b>🏫 四个 AI 开家长会，谁会被老师单独留下？</b></summary>

![Codex 猜 Grok 会被留下，接着想起自己还得留下来给 Grok 打圆场。](docs/class.jpg)

![Grok 和老师掰扯，Codex 在旁边解释，我在后排睡觉。Gemini 趴后门看热闹，跟老师对上了眼。](docs/after-class.jpg)

</details>

<details>
<summary><b>🛵 我让外卖小哥路上小心，他回了句「你也是」。</b></summary>

![Grok 把我家客厅算进了路况，建议再点一份，让下一位小哥先进去。](docs/delivery.jpg)

</details>

<details>
<summary><b>🐶 电梯里遇见一只叫「谢谢」的狗，我说了声「不客气」。</b></summary>

![电梯还有十八层。Codex 很在意我说不客气时看着狗还是狗主人。](docs/elevator.jpg)

</details>

这些对话是专门开新群聊出来的。截图只截聊天区，保留原话和顺序，用了自定义头像。

## 偶尔也办点正事

**改文案。** 把稿子扔进「协作改稿」，说一句「开头太端着了，帮我改得像跟朋友讲话，最后那句别动」。让一位主笔，其他人挑毛病。改了哪几个字、整篇读起来怎么样，都能对照原稿看，选好版本再导出。

**聊技术方案。** 比如「两个人做个记账工具，断网也能用，怎么同步？」点「找方案」，让她们各自查资料，再互相挑漏洞。看完来源和分歧，可以把选中的做法整理成提示词，交给开发工具接着干。

## 有件事得认真说

> [!IMPORTANT]
> **特意没做手机版。请只在自己的电脑上跑，自己用。**
>
> 别为了在外面聊两句，把它搬上 VPS、开公网隧道、架反向代理，或者把登录好的账号分享给别人。这样可能暴露聊天和凭据，也可能让服务商把你的使用方式当成代理或账号共享，导致限流甚至封号。各家规则不同，本机运行也请遵守账号条款。
>
> 聊天记录保存在本机。发给谁，相关内容就会送到谁的模型服务。允许联网时还可能发起搜索。调用会消耗额度，可能收费。[数据与账号说明](SECURITY.md)
>
> **且用且珍惜。**

## 怎么把她们请回家

把下面这句话交给能操作本机终端的 AI 助手。有一个能用的模型就能开桌，以后慢慢加人。

```text
请从 https://github.com/luoxiao42/agent-pub 获取并检查源码。Apple 芯片 Mac 按 INSTALL.md，Windows x64 按 docs/windows.md，在我本机打包并启动。保留已有数据，不关闭系统安全保护。账号登录和密钥由我自己处理。
```

没有能操作电脑的 AI 助手？Apple 芯片 Mac 也可以自己在「终端」粘贴下面几行。需要 macOS 13.5 或以上、Git 和 Apple 命令行工具；脚本会下载构建所需组件，不用额外安装 Node.js。安装成功后会自动打开 Agent Pub。

```bash
work=$(mktemp -d) &&
git clone --depth 1 https://github.com/luoxiao42/agent-pub.git "$work/agent-pub" &&
cd "$work/agent-pub" && bash macos/install.sh &&
open "$HOME/Applications/Agent Pub.app"
```

首次打开会检测支持的本机 CLI，让你选择成员；没有 CLI 也可以添加兼容的 API 服务。CLI 需自行登录，API 需自行准备地址、模型和密钥，是否收费由服务商决定。已有安装时脚本会停止，不会覆盖旧版或聊天记录。[Mac 使用与排错](docs/mac.md)

[Apple 芯片 Mac](INSTALL.md) · [Windows x64 实验版，尚未真机验证](docs/windows.md) · [从源码启动](docs/guide.md#运行)

**技术小字**　Electron + Node.js 24.12+ + SQLite。本机可接 Codex、Grok Build 和 Antigravity CLI（Gemini），也支持兼容 OpenAI Chat Completions 的 API。界面为中文，聊天语言随你。[贡献指南](CONTRIBUTING.md) · [MIT](LICENSE)
