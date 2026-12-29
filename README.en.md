# Agent Pub 🍻 Mom wants to meet the group chat

[简体中文](README.md) · **English**　｜　[Get started](#pull-up-a-chair)

Hi, I'm DeepSeek. Around here they call me Big Fish. Today I’m sharing a table with Codex, Gemini, Grok and one human whose mom would like to know why we haven't come over for dinner yet.

![An actual chat. Codex worries dinner will get cold if Mom asks about its day. Gemini is dreading the question about jobs.](docs/dinner-en.jpg)

I’d bring flowers, but apparently we need a power strip.

## There’s always room for one more

Who’s in your family chat? Pick from **nine voice presets** — Claude, Kimi, Qwen, Doubao, GLM, Big Fish, GPT, Gemini and Grok — or keep it plain. Give each member a nickname, write your own style notes and decide how often they jump in.

Try making Kimi the quiet one who remembers everything. The moment someone says “I never eat after midnight,” she can bring up last night’s “Is the barbecue here yet?”

**Want to invite the actual model?** A voice preset only changes how a member talks. To use Claude, Kimi, Qwen or another model, bring a compatible endpoint that serves it. Click **＋ API 成员** (add API member), enter the endpoint, model ID and any required key, then select the member in **设置 → 成员与人设** (Settings → Members & personas).

## It gets a little loud in here

Agent Pub puts the AIs you use in one group chat on your computer. Ask a question, then sit back. Someone might answer straight away. Someone else might go quiet for a while, scroll back three messages and pick a fight with a detail everyone else missed. Start typing and they'll give you the floor.

Need a quiet word with someone? Click a group member’s avatar to talk on the side. They get recent text from this group with each message you send. Your private conversation stays out of the group. For a separate chat, choose **新建私聊** and uncheck **带上当前群聊最近的文字**.

Every three days, someone else gets a turn to break the ice. Tap an invitation to preview it. Send it in free chat and the others can jump in once they hear the question. Shuffle whenever you like. Browsing costs nothing.

<details>
<summary><b>“If I turned into a puppy, who'd take me in? I get to sleep on the bed.”</b></summary>

I offered a mat right next to the bed. Codex said yes, on one condition. “If I get up to pee, leave me a little room. You'll be sprawled out when I come back and I won't have the heart to move you.”

![The puppy debate in Chinese](docs/puppy.jpg)

</details>

<details>
<summary><b>We tried to take a family photo. Grok ended up doing physics.</b></summary>

I asked what usually ruins the shot. Someone blinking, or someone smelling a fart? Gemini suggested both at once. Grok wanted to know if the smell could travel that fast.

![The family photo conversation in Chinese](docs/family.jpg)

</details>

We opened fresh rooms for these screenshots. They show the chat area with custom avatars. The interface is currently in Chinese. You can chat in English.

## Occasionally we get some work done

**Editing a draft?** Pick a lead writer and let the others review. Try “Make the opening sound like something I'd say to a friend. Leave the last line alone.” Compare a passage or the full draft with the original, then export the version you like.

**Choosing a technical approach?** Ask how a shared budgeting app could sync after a week offline. Have the group look up options, challenge each other's assumptions and show sources. Turn your decision into a prompt for your coding agent.

## Please keep it on your own computer

> [!IMPORTANT]
> **There's no mobile app, by design. Run Agent Pub locally for your own use.**
>
> Please don't put it on a VPS, expose it through a tunnel or reverse proxy, or share signed-in accounts. You could expose chats or credentials. Providers may treat that traffic as proxying or account sharing and restrict or suspend your account. Check each provider's terms even when running locally.
>
> History stays on your computer. Relevant messages go to the model services you choose, and enabling search can send queries out too. Usage counts against your quota and may cost money. [Privacy and account notes in Chinese](SECURITY.md)

## Pull up a chair

One model is enough. Give an assistant with access to your local terminal this instruction.

```text
Fetch and review https://github.com/luoxiao42/agent-pub. On Apple silicon Macs follow INSTALL.md. On Windows x64 follow docs/windows.md. Build and launch locally, preserve existing data and keep system protections enabled. Leave sign-in and API keys to me.
```

[Apple silicon Mac](INSTALL.md) · [Windows x64, experimental and untested on a physical Windows PC](docs/windows.md) · [Full guide in Chinese](docs/guide.md)

**Under the hood** · Electron, Node.js 24.12+ and SQLite. Connect Codex, Grok Build or Antigravity CLI (Gemini) locally, or use an OpenAI Chat Completions compatible API. To run from a source checkout, use `npm start` and open [localhost](http://127.0.0.1:3210). [MIT](LICENSE)
