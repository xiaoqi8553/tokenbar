"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { WorkBuddyStore } = require("../desktop/data/workbuddy-store.cjs");

test("WorkBuddy 跨文件部分重叠按 step 去重，缓存可恢复被排除的记录", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "tokenbar-wb-overlap-"));
  try {
    const root = path.join(home, "wb");
    const cacheFile = path.join(home, "cache.json");
    const dir = path.join(root, "projects", "ws");
    fs.mkdirSync(dir, { recursive: true });
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0).getTime();
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12, 0, 0).getTime();
    const day = date => {
      const d = new Date(date);
      return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-");
    };
    const pair = (traceId, timestamp, credit, model = "deepseek-v4.1-flash") => [
      { type: "function_call", id: "call-" + traceId, timestamp,
        providerData: { traceId, stepSeq: 1, model,
          usage: { inputTokens: 100, outputTokens: 10, totalTokens: 110 },
          rawUsage: { credit } } },
      { type: "function_call_result", parentId: "call-" + traceId, timestamp: timestamp + 1000 }
    ];
    const a = pair("a", yesterday, 20);
    const b = pair("b", today, 1.25);
    const c = pair("c", today+5000, 0.75);
    const write = (name, lines, stamp) => {
      const file = path.join(dir, name + ".jsonl");
      fs.writeFileSync(file, lines.map(row => JSON.stringify(row)).join("\n")+"\n");
      fs.utimesSync(file, stamp/1000, stamp/1000);
      return file;
    };
    const first = write("first", [...a, ...b], yesterday);
    const fork = write("fork", [...b, ...c], today);
    const replay = write("replay", [...b, ...c], today+10000);
    const assertInitial = snap => {
      assert.equal(snap.credits.total, 22);
      assert.equal(snap.credits.today, 2);
      assert.deepEqual(snap.credits.byDay, {[day(yesterday)]:20, [day(today)]:2});
      assert.equal(snap.totals.records, 3);
      assert.equal(snap.totals.totalTokens, 330);
      assert.equal(snap.today.totalTokens, 220);
      assert.equal(snap.models.reduce((n, x) => n+x.totalTokens,0),330);
      assert.equal(snap.projects.reduce((n, x) => n+x.totalTokens,0),330);
      assert.equal(snap.sessionList.reduce((n,x) => n+x.credit,0),22);
      assert.equal(snap.throughput.turns,3);
      assert.equal(snap.sessions,2);
    };
    const store = new WorkBuddyStore({roots:[root],cacheFile});
    assertInitial(await store.build());
    const restarted = new WorkBuddyStore({roots:[root],cacheFile});
    restarted.loadCache();
    let scans = 0;
    const scanFile = restarted.scanFile.bind(restarted);
    restarted.scanFile = async (...args) => { scans++; return scanFile(...args); };
    assertInitial(await restarted.build());
    assert.equal(scans,0,"unchanged context reuses cached file aggregates");
    fs.unlinkSync(first);
    const afterDelete = await restarted.build();
    assert.equal(afterDelete.credits.total,2);
    assert.equal(afterDelete.credits.today,2);
    assert.equal(afterDelete.totals.records,2);
    assert.equal(afterDelete.throughput.turns,2);
    assert.equal(afterDelete.sessions,1);
    assert.equal(scans,1,"only newly unexcluded fork requires rescan");
    // Changing the order of the remaining duplicate files must move, not duplicate, their totals.
    fs.utimesSync(fork,(today+20000)/1000,(today+20000)/1000);
    const reordered = await restarted.build();
    assert.equal(reordered.credits.total,2);
    assert.equal(reordered.totals.records,2);
    assert.equal(reordered.sessionList[0].sessionId,"replay");
    fs.unlinkSync(replay);
    const remaining = await restarted.build();
    assert.equal(remaining.credits.total,2);
    assert.equal(remaining.totals.records,2);
    assert.equal(remaining.sessionList[0].sessionId,"fork");
  } finally {
    fs.rmSync(home,{recursive:true,force:true});
  }
});

test("WorkBuddy 无请求 ID 的两个独立文件不按相同时间戳误去重", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "tokenbar-wb-noid-"));
  try {
    const dir = path.join(home,"projects","ws");
    fs.mkdirSync(dir,{recursive:true});
    const line = JSON.stringify({timestamp: Date.now(),providerData:{stepSeq:1,model:"deepseek-v4.1-flash",
      usage:{inputTokens:100,outputTokens:10,totalTokens:110},rawUsage:{credit:1.25}}})+"\n";
    fs.writeFileSync(path.join(dir,"first.jsonl"),line);
    fs.writeFileSync(path.join(dir,"second.jsonl"),line);
    const snap = await new WorkBuddyStore({roots:[home]}).build();
    assert.equal(snap.totals.records,2);
    assert.equal(snap.credits.total,2.5);
  } finally { fs.rmSync(home,{recursive:true,force:true}); }
});
