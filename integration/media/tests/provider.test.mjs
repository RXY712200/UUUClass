"use strict";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createVolcengineProvider, signV4, parseRoomUsers } from "../provider-volcengine.mjs";

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "uuu-provider-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const appKey = join(dir, "appkey");
  const issuer = join(dir, "issuer");
  const ak = join(dir, "ak");
  const sk = join(dir, "sk");
  writeFileSync(appKey, "synthetic-app-key");
  writeFileSync(issuer, "synthetic-issuer-key");
  writeFileSync(ak, "synthetic-ak");
  writeFileSync(sk, "synthetic-sk");
  const tool = join(dir, "token-tool.cjs");
  writeFileSync(
    tool,
    `"use strict";
let raw="";
process.stdin.on("data",(c)=>{raw+=c;});
process.stdin.on("end",()=>{
  const r=JSON.parse(raw);
  process.stdout.write(JSON.stringify({
    appId:r.appId,roomId:r.roomId,userId:r.userId,
    streamId:"stream-"+r.userId,
    token:"synthetic-token-"+r.appId,
    expiresAtMs:r.expiresAtMs,
    privileges:r.privileges
  }));
});`,
  );
  return { dir, appKey, issuer, ak, sk, tool };
}

test("official token tool is invoked through stdin and returns a bound grant", async (t) => {
  const f = fixture(t);
  const provider = createVolcengineProvider({
    config: {
      schema: "uuuclass.provider-volcengine/1",
      tokenTool: process.execPath,
      tokenToolArgs: [f.tool],
      appKeyRef: "secret://appkey",
      accessKeyRef: "secret://ak",
      secretKeyRef: "secret://sk",
    },
    references: { "secret://appkey": f.appKey, "secret://issuer": f.issuer, "secret://ak": f.ak, "secret://sk": f.sk },
  });
  const grant = await provider.issue({
    appId: "app-01",
    roomId: "room-01",
    userId: "participant.session",
    role: "viewer",
    expiresAtMs: Date.now() + 60000,
    issuerRef: "secret://issuer",
  });
  assert.equal(grant.appId, "app-01");
  assert.equal(grant.roomId, "room-01");
  assert.equal(grant.userId, "participant.session");
  assert.deepEqual(grant.privileges, ["subscribe"]);
  assert.match(grant.token, /synthetic-token-app-01/);
});

test("retirement uses the documented BanRoomUser action; usage keeps the delayed API", async (t) => {
  const f = fixture(t);
  const calls = [];
  const provider = createVolcengineProvider({
    config: {
      schema: "uuuclass.provider-volcengine/1",
      tokenTool: f.tool,
      appKeyRef: "secret://appkey",
      accessKeyRef: "secret://ak",
      secretKeyRef: "secret://sk",
    },
    references: { "secret://appkey": f.appKey, "secret://issuer": f.issuer, "secret://ak": f.ak, "secret://sk": f.sk },
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      if (url.includes("GetRoomUsersProperty")) return { status: 200, json: async () => ({ Result: { Users: [] } }) };
      return { status: 200, json: async () => ({ Result: true }) };
    },
    now: () => 1700000000000,
  });
  const receipt = await provider.retire({
    operationId: "op-1",
    providerIdentity: { appId: "app-01", roomId: "room-01", userId: "participant.session" },
    banUntilMs: 1700000060000,
    localStopped: true,
  });
  assert.equal(receipt.confirmed, true);
  assert.equal(receipt.operationId, "op-1");
  assert.match(calls[0].url, /Action=BanRoomUser/);
  assert.match(calls[0].url, /Version=2020-12-01/);
  const body = JSON.parse(calls[0].options.body);
  assert.deepEqual(body, { AppId: "app-01", RoomId: "room-01", UserId: "participant.session", ForbiddenInterval: 60 });
  assert.match(calls[0].options.headers.authorization, /^HMAC-SHA256 Credential=synthetic-ak\//);

  assert.match(calls[1].url, /Action=GetRoomUsersProperty/);
  await provider.usage({ appId: "app-01", startTime: 1, endTime: 2 });
  assert.match(calls[2].url, /Action=ListUsages/);
  assert.match(calls[2].url, /Version=2024-03-01/);
});

test("v4 signing is deterministic and exposes only the signed header set", () => {
  const a = signV4({
    method: "POST",
    path: "/",
    query: { Action: "BanRoomUser", Version: "2020-12-01" },
    body: { AppId: "x" },
    ak: "ak",
    sk: "sk",
    now: 1700000000000,
  });
  const b = signV4({
    method: "POST",
    path: "/",
    query: { Version: "2020-12-01", Action: "BanRoomUser" },
    body: { AppId: "x" },
    ak: "ak",
    sk: "sk",
    now: 1700000000000,
  });
  assert.equal(a.headers.authorization, b.headers.authorization);
  assert.match(a.headers.authorization, /SignedHeaders=content-type;host;x-content-sha256;x-date/);
  assert.equal(a.headers["content-type"], "application/json");
});


test("retirement is unconfirmed without local stop/status evidence", async (t) => {
  const f = fixture(t);
  const provider = createVolcengineProvider({
    config: { schema: "uuuclass.provider-volcengine/1", tokenTool: process.execPath, tokenToolArgs: [f.tool], appKeyRef: "secret://appkey", accessKeyRef: "secret://ak", secretKeyRef: "secret://sk" },
    references: { "secret://appkey": f.appKey, "secret://issuer": f.issuer, "secret://ak": f.ak, "secret://sk": f.sk },
    fetchImpl: async (url) => {
      if (url.includes("GetRoomUsersProperty")) return { status: 200, json: async () => ({ Result: { Users: [{ UserId: "participant.session", InRoom: true }] } }) };
      return { status: 200, json: async () => ({ Result: true }) };
    },
    now: () => 1700000000000,
  });
  const receipt = await provider.retire({
    operationId: "op-uncertain",
    providerIdentity: { appId: "app-01", roomId: "room-01", userId: "participant.session" },
    banUntilMs: 1700000060000,
    localStopped: false,
  });
  assert.equal(receipt.confirmed, false);
  assert.equal(receipt.reentryBlockedUntilMs, undefined);
});

test('actual provider UserID/Status response recognizes only documented 0/1 states',()=>{
 assert.deepEqual(parseRoomUsers({UserList:[{UserID:'u',Status:0}]}),{known:true,present:false,users:[{UserID:'u',Status:0}]});
 assert.equal(parseRoomUsers({UserList:[{UserID:'u',Status:1}]}).present,true);
 assert.equal(parseRoomUsers({UserList:[{UserID:'u',Status:2}]}).known,false);
});

test('retirement reuses its actual ban receipt while waiting for provider departure',async t=>{
 const f=fixture(t);let banCalls=0,statusCalls=0;
 const provider=createVolcengineProvider({config:{schema:'uuuclass.provider-volcengine/1',tokenTool:f.tool,appKeyRef:'secret://appkey',accessKeyRef:'secret://ak',secretKeyRef:'secret://sk'},references:{'secret://appkey':f.appKey,'secret://ak':f.ak,'secret://sk':f.sk},now:()=>1700000000000,
 fetchImpl:async url=>{if(url.includes('BanRoomUser')){banCalls++;return {status:200,json:async()=>({Result:{message:banCalls===1?'success':'User has been banned.'}})};}statusCalls++;return {status:200,json:async()=>({Result:{UserList:[{UserID:'u',Status:statusCalls===1?1:0}]}})};}});
 const request={operationId:'retire-1',providerIdentity:{appId:'app',roomId:'room',userId:'u'},banUntilMs:1700000060000,localStopped:true};
 assert.equal((await provider.retire(request)).confirmed,false);const confirmed=await provider.retire(request);assert.equal(confirmed.confirmed,true);assert.equal(confirmed.reentryBlockedUntilMs,request.banUntilMs);assert.equal(banCalls,1);assert.equal(statusCalls,2);
});
