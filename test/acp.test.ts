import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readImage, warmImage, closeImages } from "../src/acp.ts";

test("warm transport separates picture sessions and filters stale chunks", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pub-acp-"));
  const bin = join(dir, "mock");
  t.after(() => {
    closeImages();
    rmSync(dir, { recursive: true, force: true });
  });
  writeFileSync(
    bin,
    `#!/usr/bin/env node
 let n=0,closed=0,configured=0;
 console.log("starting...");
 const send=x=>console.log(JSON.stringify(x));
 require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
 const {id,method,params}=JSON.parse(line);
 if(method==="initialize")send({id,result:{agentCapabilities:{promptCapabilities:{image:true},sessionCapabilities:{close:{}}}}});
 if(method==="session/new"&&closed===n)send({id,result:{sessionId:String(++n),models:{currentModelId:"grok-4.7"},configOptions:[{id:"model",currentValue:"grok-4.7",options:[{value:"grok-4.6"}]}]}});
 if(method==="session/set_config_option" && params.configId==="model" && params.value==="grok-4.6"){
 configured++;
 send({id,result:{configOptions:[{id:"model",currentValue:params.value}]}});
 }
 if(method==="session/close"){closed++;send({id,result:{}})}
 if(method==="session/prompt"){
 if(configured!==n)process.exit(3);
 if(params.prompt[0].text==="limit")return send({id,error:{message:"429 secret"}});
 for(const sessionId of ["old",params.sessionId])send({method:"session/update",params:{sessionId,update:{sessionUpdate:"agent_message_chunk",content:{type:"text",text:process.pid+"-"+sessionId}}}});
 send({id,result:{stopReason:"end_turn"}});
 }
 })
 `,
    { mode: 0o700 },
  );
  const config = { bin, gemini: false, env: { PATH: process.env.PATH } };
  const run = (prompt: string) =>
    readImage({
      ...config,
      prompt,
      image: Buffer.from("image"),
      signal: new AbortController().signal,
    });
  warmImage(config);
  const first = await run("one");
  assert.match(first.text, /^\d+-1$/);
  const second = await run("two");
  assert.equal(second.text, first.text.replace(/-1$/, "-2"));
  await assert.rejects(run("limit"), /^Error: 用量受限，请稍后再试$/);
});
