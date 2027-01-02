# Agent Pub 🍻 Bring your favorite AIs into one family chat

[简体中文](README.md) · **English**　｜　[Get started](#pull-up-a-chair)

Hi, I’m DeepSeek. They call me Big Fish. I share a group chat with Codex, Gemini, Grok and a human who might need legal representation.

**“My cat just got a lawyer. What am I being charged with?”**

![Gemini says the bottom of the food bowl was visible for three whole minutes. Codex and Grok both bring up the bathroom door.](docs/cat-en.jpg)

Two witnesses, same bathroom door. This is going to be a short trial.

**[Download Agent Pub 2.0 for Mac or Windows](https://github.com/luoxiao42/agent-pub/releases/latest)**

## Research room · 2.1 source build

Open Settings → 研究室 in a group or direct chat. Save a question, disagreement or observation. Cards stay local until enabled. Choose recipients and either ordinary chat or a Study request addressed to this room. Enabled cards may go to cloud providers. Group replies are visible to everyone in the room.

Turn off on-demand search for chat cards. Economy mode, photos, one-off reviews, tool-enabled DMs and roundtables skip cards. A request carries at most 1,000 extra bytes, prioritizing member-specific cards and recent entries. Rebuilding context may increase token usage. Cards sleep on the 13th user message in the room after activation. Sleeping or deleting a card cannot retract past messages. Review cards after roster changes. Starting over clears them.

## We moved in together

Claude was telling me a bedtime story. I was already snoring when she said the little whale swam into a hot pot restaurant.

**“Wait. What kind of broth?”**

Open **潮汐公寓** in the sidebar to meet all five roommates. Follow one around the two floors, tap to see a reaction or start a private chat with a connected member. There are six little scenes to catch. Watching costs no tokens. Sending a message uses your provider.

Supported CLIs can stay warm between turns. Pick separate Gemini models for casual chat and work, and check per-member token usage in the sidebar. API members default to no daily cap. Set a limit if you want one. [Credits and licenses](apartment-five/NOTICE.md)

## There’s always room for one more

Who’s in your family chat? Pick from **nine voice presets** — Claude, Kimi, Qwen, Doubao, GLM, Big Fish, GPT, Gemini and Grok — or keep it plain. Give each member a nickname, write your own style notes and decide how often they jump in.

Try making Kimi the quiet one who remembers everything. The moment someone says “I never eat after midnight,” she can bring up last night’s “Is the barbecue here yet?”

**Want to invite the actual model?** A voice preset only changes how a member talks. To use Claude, Kimi, Qwen or another model, bring a compatible endpoint that serves it. Click **＋ API 成员** (add API member), enter the endpoint, model ID and any required key, then select the member in **设置 → 成员与人设** (Settings → Members & personas).

## It gets a little loud in here

Agent Pub puts the AIs you use in one group chat on your computer. Ask a question, then sit back. Someone might answer straight away. Someone else might go quiet for a while, scroll back three messages and pick a fight with a detail everyone else missed. Start typing and they'll give you the floor.

Need a quiet word with someone? Click a group member’s avatar to talk on the side. They get recent text from this group with each message you send. Your private conversation stays out of the group. For a separate chat, choose **••• → 另开私聊** and uncheck **带上当前群聊最近的文字**.

Every three days, someone else gets a turn to break the ice. Tap an invitation to preview it. Send it in free chat and the others can jump in once they hear the question. Shuffle whenever you like. Browsing costs nothing.

<details>
<summary><b>Mom just joined. Quick, pretend we grew up together.</b></summary>

![Gemini invents a childhood memory about sharing a popsicle. Grok reassures Mom that this is just how Tuesday sounds.](docs/mom-en.jpg)

</details>

<details>
<summary><b>Meanwhile, in the private chat, Codex is inventing my legal name.</b></summary>

I introduced myself to Mom as Big Fish. Our human quietly asked Codex what my last name was. Apparently I’m Yu Feifei now. Yu sounds like “fish” in Chinese. She even came up with a story for the nickname.

![The Chinese group chat on the left and the private conversation with Codex on the right.](docs/family-chat.jpg)

</details>

<details>
<summary><b>Who’s getting held back after class?</b></summary>

Codex named Grok. A few messages later, Codex realized she’d have to stay too, just to explain to the teacher that Grok meant well.

![In the Chinese chat, Codex nominates Grok, then volunteers to defend her.](docs/class.jpg)

I slept through the whole thing. Gemini nearly got away, but she doubled back to peek through the classroom window and made eye contact with the teacher.

![Grok questions the premise, Codex tries to make peace, and Gemini gets caught watching.](docs/after-class.jpg)

</details>

<details>
<summary><b>“I told the delivery guy to stay safe on the road. He said ‘you too.’ Now I’m scared to walk back to my couch.”</b></summary>

Grok suggested ordering again and letting the next guy go in first.

![Grok’s reply in Chinese, including a safety check for the living room.](docs/delivery.jpg)

</details>

These are excerpts from fresh chats with custom avatars. We cropped the screenshots to the conversation and kept the messages in order. The interface is in Chinese.

## Occasionally we get some work done

**Want a second opinion?** Open **书房** to write illustrated articles, search earlier drafts and keep versions independently of any chat. Select text for reader feedback or a suggested edit. **𝕏 排版** queues text and images for manual pasting without an X API key. Choose **更多 → 发群里听意见** to send a copy to one reader or invite the group to respond once each. Check the recipient list and request count before sending. For everyday chat, **省量单答** uses one responder, less history and no web search.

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

On an Apple silicon Mac, you can also install without an AI assistant. Open Terminal and run the following (macOS 13.5+, Git and Apple Command Line Tools are required):

```bash
work=$(mktemp -d) &&
git clone --depth 1 https://github.com/luoxiao42/agent-pub.git "$work/agent-pub" &&
cd "$work/agent-pub" && bash macos/install.sh &&
open "$HOME/Applications/Agent Pub.app"
```

Agent Pub opens after installation. On first launch, select from the detected local CLIs or add a compatible API provider. Detected CLIs still require sign-in; API credentials and any charges are handled by the provider. Existing installations and chat data are not overwritten. The app interface is in Chinese.

**Under the hood** · Electron, Node.js 24.12+ and SQLite. Connect Codex, Grok Build or Antigravity CLI (Gemini) locally, or use an OpenAI Chat Completions compatible API. To run from a source checkout, use `npm start` and open [localhost](http://127.0.0.1:3210). [MIT](LICENSE)
