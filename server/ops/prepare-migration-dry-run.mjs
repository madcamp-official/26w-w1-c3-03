import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { deflateSync } from "node:zlib";
import { readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

const root=fileURLToPath(new URL("../../",import.meta.url));
const files=["server/db/dynamodb/migrate.mjs","server/db/dynamodb/model.mjs","server/db/dynamodb/board-model.mjs",
  "server/community.mjs","server/db/board.mjs","server/catalog.json","server/achievements.mjs","server/titles.json"];
const sha=bytes=>createHash("sha256").update(bytes).digest("hex");
export function makeBundle({referenceTime=Date.now(),jobId=randomUUID().replaceAll("-","")}={}){
  const commit=execFileSync("git",["rev-parse","HEAD"],{cwd:root,encoding:"utf8"}).trim();
  if(!/^[a-f0-9]{40}$/.test(commit)||!Number.isSafeInteger(referenceTime)||referenceTime<=0||!/^[a-f0-9]{32}$/.test(jobId))throw new Error("Invalid bundle metadata");
  return {commit,jobId,referenceTime,snapshotSha256:"f31ca383ba3431a091627bd7d8cff3e97d98d4056f5dabba6c70adde055f6367",
    files:files.map(path=>{const body=execFileSync("git",["show",commit+":"+path],{cwd:root,maxBuffer:1048576});
      return {path,sha256:sha(body),utf8:body.toString("utf8")};})};
}
export function makePlan(bundle){
  const source=readFileSync(new URL("./migration-dry-run.py",import.meta.url),"utf8");
  const encoded=deflateSync(Buffer.from(JSON.stringify(bundle)),{level:9}).toString("base64");
  const command="set -eu\npython3 - <<'PY'\n"+source+"\nentrypoint("+JSON.stringify(encoded)+")\nPY";
  if(Buffer.byteLength(command)>24000)throw new Error("Review command exceeds conservative size limit");
  return {DocumentName:"AWS-RunShellScript",DocumentVersion:"1",InstanceIds:["i-0e9e7e483b100a936"],
    Comment:"Flowcat immutable snapshot migration dry run",Parameters:{commands:[command],executionTimeout:["120"],workingDirectory:["/tmp"]},
    TimeoutSeconds:600,MaxConcurrency:"1",MaxErrors:"0"};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const output=resolve(process.argv[2]??"");
  if(!process.argv[2]||!statSync(output).isDirectory())throw new Error("Existing private output directory required");
  const bundle=makeBundle(),plan=makePlan(bundle);
  const artifacts={"migration-dry-run-bundle.json":JSON.stringify(bundle,null,2),
    "migration-dry-run-plan.json":JSON.stringify(plan,null,2),"migration-dry-run-command.txt":plan.Parameters.commands[0]};
  if(Object.keys(artifacts).some(name=>existsSync(join(output,name))))throw new Error("Review files already exist; do not overwrite approval artifacts");
  for(const[name,body]of Object.entries(artifacts))writeFileSync(join(output,name),body,{flag:"wx",mode:0o600});
  console.log(JSON.stringify({commit:bundle.commit,referenceTime:bundle.referenceTime,jobId:bundle.jobId,
    files:bundle.files.length,planFile:join(output,"migration-dry-run-plan.json"),planSHA256:sha(artifacts["migration-dry-run-plan.json"]),
    commandBytes:Buffer.byteLength(plan.Parameters.commands[0])}));
}
