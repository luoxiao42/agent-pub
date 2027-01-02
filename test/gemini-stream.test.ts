import test from "node:test";
import assert from "node:assert/strict";
import { closeChat, streamChat, prepareGemini } from "../src/gemini-stream.ts";
import { decodeGemini } from "../src/cli.ts";

const fake = `
const input=require("node:readline").createInterface({input:process.stdin});
let turns=0;
input.on("line",s=>{
  const {session,content}=JSON.parse(s);
  if(content==="wait")return;
  if(content==="exit")process.exit(1);
  const conversation_id=content==="wrong"?"other":session||String(process.pid);
  const result={status:"SUCCESS",conversation_id,response:process.pid+"/"+(++turns),usage:{total_tokens:turns}};
  const row=JSON.stringify({event:"result",result});
  process.stdout.write('{"event":"step"}\\n'+row.slice(0,10));
  setImmediate(()=>console.log(row.slice(10)));
})
`;
function send(
  session?: string,
  model = "helium",
  content = "hello",
  signal = new AbortController().signal,
) {
  return streamChat(
    process.execPath,
    ["-e", fake],
    process.cwd(),
    {},
    model,
    session,
    JSON.stringify({ session, content }) + "\n",
    signal,
    (line) => decodeGemini(line, false, model),
  );
}
test("Gemini reuses only the same conversation and model, with per-turn usage", async (t) => {
  t.after(closeChat);
  const first = await send();
  const second = await send(first.id);
  assert.equal(second.text, first.id + "/2");
  assert.equal(second.usage?.total, 2);
  const other = await send();
  assert.notEqual(other.id, first.id);
  const changed = await send(other.id, "neon");
  assert.notEqual(changed.text, other.id + "/2");
  assert.match(changed.text, /\/1$/);
  closeChat();
  const cold = await send(other.id, "neon");
  assert.notEqual(cold.text, changed.text);
});
test("Gemini discards aborted, broken and mismatched streams without replay", async (t) => {
  t.after(closeChat);
  const { id } = await send();
  const controller = new AbortController();
  const pending = send(id, "helium", "wait", controller.signal);
  controller.abort();
  await assert.rejects(pending, /已停止/);
  assert.notEqual((await send(id)).text, id + "/2");
  await assert.rejects(send(id, "helium", "wrong"), /会话不匹配/);
  await assert.rejects(send(id, "helium", "exit"), /完整消息/);
  assert.match((await send(id)).text, /\/1$/);
});

test("Gemini sends only the first real turn to a prepared matching room", async (t) => {
  t.after(closeChat);
  const args = ["-e", fake.replace("let turns=0", "let turns=10")];
  const prepare = () =>
    prepareGemini(process.execPath, args, process.cwd(), {}, "helium", "one");
  const ask = (room: string) =>
    streamChat(
      process.execPath,
      ["-e", fake],
      process.cwd(),
      {},
      "helium",
      undefined,
      '{"content":"hi"}\n',
      new AbortController().signal,
      (line) => decodeGemini(line, false, "helium"),
      undefined,
      room,
    );
  prepare();
  assert.match((await ask("one")).text, /\/11$/);
  closeChat();
  prepare();
  assert.match((await ask("two")).text, /\/1$/);
});
