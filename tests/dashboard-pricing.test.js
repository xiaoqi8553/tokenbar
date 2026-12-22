"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const pricing = require("../desktop/data/pricing.cjs");

test("模型、项目与总览的缓存写入费用一致", () => {
  const model = "claude-opus-5-5";
  const day = "2026-12-21";
  const bucket = { inputTokens: 1e6, cacheWriteTokens: 1e6, outputTokens: 0, totalTokens: 2e6, records: 1 };
  const table = pricing.normalizeTable({ usdCny: 1 });
  const detail = {
    pricing: pricing.describeTable(table, [model]),
    modelDays: { [day]: { [model]: bucket } },
    projectDays: { [day]: { demo: bucket } },
    projectModelDays: { [day]: { demo: { [model]: bucket } } }
  };
  const html = fs.readFileSync(path.join(__dirname, "../desktop/dashboard.html"), "utf8");
  const script = html.match(/<script>\s*([\s\S]+?)<\/script>/)[1];
  const startup = script.indexOf("  // 系统主题变了就跟随");
  assert.ok(startup > 0);
  const context = { window: { matchMedia: () => ({ matches: false }), addEventListener() {} }, localStorage: { getItem: () => null } };
  vm.runInNewContext(script.slice(0, startup) + `
    globalThis.getCosts = (detail, overview) => {
      state.detail = overview ? buildOverviewDetail({ antigravity: detail }) : detail;
      state.range = 0;
      const [model] = rangeModels();
      const [project] = rangeProjects();
      return [
        bucketCost(model, unitFor(model.model)),
        model.projects[0].cost, project.cost, project.models[0].cost,
        rangeCost(), model.projects[0].share
      ];
    };
  })();`, context);

  for (const overview of [false, true]) {
    assert.deepEqual(Array.from(context.getCosts(detail, overview)), [9, 9, 9, 9, 9, 1]);
  }
});

test("Gemini Helium 高推理档使用官方 Standard API 价格", () => {
  const table = pricing.normalizeTable({ usdCny: 1 });
  for (const model of ["gemini-helium", "gemini-helium-high", "gemini-helium-xhigh"]) {
    const entry = pricing.priceEntry(model, table);
    assert.equal(entry?.match, "gemini-helium");
    assert.equal(entry.currency, "USD");
    assert.deepEqual(pricing.unitPriceCny(entry, table.usdCny), { input: 1.5, cached: 0.075, output: 7.5 });
    const { cny, estimatedTokens } = pricing.costOfModels({
      [model]: { inputTokens: 2e6, cachedInputTokens: 1e6, outputTokens: 1e6, totalTokens: 3e6 }
    }, table);
    assert.equal(cny.toFixed(3), "9.075");
    assert.equal(estimatedTokens, 0);
  }
});
