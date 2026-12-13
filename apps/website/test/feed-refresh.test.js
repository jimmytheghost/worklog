import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeFeeds, reportAge } from "../src/feed-refresh.js";

const time = m => new Date(Date.UTC(2026, 11, 12, 15, m)).toISOString();
const source = m => ({ schemaVersion: 1, timeZone: "America/Denver", generatedAt: time(m),
  months: [{ month: "2026-12", projects: [] }], coverage: {}, accountTokens: { observedAt: time(m) } });
const secondary = m => ({ ...source(m), devices: { pc: source(m) } });

test("a missing or older source cannot roll another machine backwards", () => {
  const data = source(1);
  const devices = [["pc", source(5)]];
  assert.deepEqual(mergeFeeds(data, devices, source(3), secondary(4)), {data:source(3), devices, available:true});
  assert.deepEqual(mergeFeeds(data, devices, null, secondary(6)).devices, [["pc", source(6)]]);
  assert.deepEqual(mergeFeeds(data, devices, source(0), null), {data, devices, available:false});
  assert.equal(mergeFeeds(data, devices, {...source(10), months:[{}]}, null).data, data);
  assert.equal(mergeFeeds(data, devices, {...source(10), accountTokens:null}, null).data, data);
});

test("a paired update can advance account data without changing the Mac publication time", () => {
  const fresh = {...source(1), accountTokens: {observedAt: time(5)}};
  assert.equal(mergeFeeds(source(1), [], fresh, null).data, fresh);
  assert.equal(mergeFeeds(fresh, [], source(3), null).data, fresh);
});

test("age is based on source time rather than the browser fetch time", () => {
  const now = Date.parse(time(60));
  assert.equal(reportAge(time(60), now), "just now");
  assert.equal(reportAge(Date.parse(time(57)), now), "3 min ago");
  assert.equal(reportAge(time(0), now), "1 hr ago");
  assert.equal(reportAge(time(-1380), now), "1 day ago");
  assert.equal(reportAge(null, now), "Time unavailable");
});
