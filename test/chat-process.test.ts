import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  canContinue,
  closeProcesses,
  prepareProcess,
  processChat,
} from "../src/chat-process.ts";
import { createRoom, Table } from "../src/room.ts";

function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), "pub-chat-"));
  const bin = join(cwd, "mock");
  t.after(() => {
    closeProcesses();
    rmSync(cwd, { recursive: true, force: true });
  });
  writeFileSync(
    bin,
    `#!/usr/bin/env node
const fs=require("node:fs");
fs.appendFileSync("starts",process.pid+"\\n");
const args=process.argv.slice(2);
const grok=args.includes("agent");
if(grok&&(!args.includes("grok-4.6")||!args.includes("--no-memory")||!fs.readFileSync(args[args.indexOf("--agent-profile")+1],"utf8").includes("tools: []")))process.exit(4)
let n=0;
const send=x=>console.log(JSON.stringify(x));
require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
 const {id,method,params:p}=JSON.parse(line);
 const ok=result=>send({id,result});
 if(method==="initialize")return ok({});
 if(method==="config/read")return ok({config:{mcp_servers:{private:{enabled:true}}}});
 if(method==="model/list")return ok({data:[{model:"default",isDefault:true}]});
 if(method==="thread/start"){
  if(!p.ephemeral||p.sandbox!=="read-only"||p.config.mcp_servers.private.enabled!==false||p.model!=="default")process.exit(5);
  return ok({thread:{id:"T"},model:p.model})
 }
 if(method==="session/new")return ok({sessionId:"S",configOptions:[]});
 if(method==="session/set_config_option")return ok({configOptions:[{id:p.configId,currentValue:p.value}]});
 if(!["turn/start","session/prompt"].includes(method))return;
 const body=(p.input||p.prompt)[0].text;
 fs.appendFileSync("calls",body+"\\n");
 if(body==="hang")return;
 if(body==="quit")process.exit(1);
 if(body==="limit")return send({id,error:{message:"429 private"}});
 const text=process.pid+"-"+(++n)
 if(grok){
  for(const sessionId of ["wrong","S"])send({method:"session/update",params:{sessionId,update:{sessionUpdate:"agent_message_chunk",content:{type:"text",text}}}});
  return ok({stopReason:"end_turn",_meta:{inputTokens:90,outputTokens:10,totalTokens:100,cachedReadTokens:40}})
 }
 const turnId=String(n),threadId="T";
 const item=(turnId,phase,text)=>({method:"item/completed",params:{threadId,turnId,item:{type:"agentMessage",phase,text}}});
 const rows=[{id,result:{turn:{id:turnId}}},item("old","final_answer","old"),item(turnId,"final_answer",text),item(turnId,"commentary","private"),
 {method:"thread/tokenUsage/updated",params:{threadId,turnId,tokenUsage:{total:{totalTokens:999},last:{inputTokens:90,outputTokens:10,totalTokens:100,cachedInputTokens:40}}}},
 {method:"turn/completed",params:{threadId,turn:{id:turnId,status:"completed"}}}]
 process.stdout.write(rows.map(x=>JSON.stringify(x)).join("\\n")+"\\n")
})
`,
    { mode: 0o700 },
  );
  const call = (
    who: string,
    id?: string,
    prompt = "hi",
    room = "one",
    signal = new AbortController().signal,
  ) =>
    processChat(
      { who, room, bin, cwd, env: { PATH: process.env.PATH } },
      id,
      prompt,
      signal,
    );
  return {
    call,
    cwd,
    prepare: (who: string, room = "one") =>
      prepareProcess({ who, room, cwd, bin, env: { PATH: process.env.PATH } }),
  };
}
for (const who of ["Grok", "Codex"]) {
  test(
    who + " prepares without prompting and joins pending initialization",
    { skip: process.platform === "win32" },
    async (t) => {
      const { call, cwd, prepare } = fixture(t);
      await prepare(who);
      assert.throws(() => readFileSync(join(cwd, "calls")), /ENOENT/);
      const pid = readFileSync(join(cwd, "starts"), "utf8").trim();
      const reply = await call(who);
      assert.equal(reply?.text, pid + "-1");
      await prepare(who, "two");
      assert.equal((await call(who, reply?.id))?.text, pid + "-2");
      closeProcesses();
      const pending = prepare(who);
      const next = await call(who);
      await pending;
      assert.ok(next);
      assert.equal(
        readFileSync(join(cwd, "starts"), "utf8").trim().split("\n").length,
        2,
      );
      assert.equal(readFileSync(join(cwd, "calls"), "utf8"), "hi\nhi\nhi\n");
    },
  );
  test(
    who + " reuses one process, isolates rooms and accounts only current usage",
    { skip: process.platform === "win32" },
    async (t) => {
      const { call } = fixture(t);
      const a = await call(who);
      assert.ok(a);
      const b = await call(who, a.id);
      assert.ok(b);
      assert.equal(b.text, a.text.replace(/-1$/, "-2"));
      assert.equal(b.usage?.total, 100);
      assert.equal(b.usage?.cached, 40);
      assert.equal(canContinue(who, a.id, "two"), false);
      await assert.rejects(call(who, a.id, "hi", "two"), /过期/);
      const other = await call(who, undefined, "hi", "two");
      assert.ok(other);
      assert.notEqual(other.id, a.id);
      assert.match(other.text, /-1$/);
      assert.equal(canContinue(who, a.id, "one"), false);
    },
  );
  test(
    who + " never replays after exit, abort or limit",
    { skip: process.platform === "win32" },
    async (t) => {
      const { call, cwd } = fixture(t);
      await assert.rejects(call(who, undefined, "quit"));
      await assert.rejects(call(who, undefined, "limit"), /用量受限/);
      const a = await call(who);
      assert.ok(a);
      const ac = new AbortController();
      const task = call(who, a.id, "hang", "one", ac.signal);
      ac.abort();
      await assert.rejects(task);
      assert.equal(canContinue(who, a.id, "one"), false);
      assert.equal(
        readFileSync(join(cwd, "calls"), "utf8").match(/quit/g)?.length,
        1,
      );
    },
  );
}
test("expired live IDs rebuild the persona, memory and history locally", async () => {
  const r = createRoom("demo", ["Codex"]);
  r.free = true;
  r.memory = "花名";
  r.posts.push(
    { who: "你", text: "记得我叫小林", time: 0 },
    { who: "你", text: "我叫什么", time: 1 },
  );
  r.sessions.Codex = { kind: "free", id: "pub-live:expired", read: 1 };
  const t = new Table(
    r,
    async (w, p, id, _s, _m, _web, _img, _progress, frame) => {
      assert.equal(id, undefined);
      assert.match(p, /花名/);
      assert.match(p, /小林/);
      assert.equal(frame?.room, r.id);
      return { id: "", text: "小林" };
    },
    () => {},
  );
  await t.chat("Codex", new AbortController().signal, "offline");
});
