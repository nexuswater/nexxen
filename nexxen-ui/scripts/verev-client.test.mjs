import { test } from "node:test";
import assert from "node:assert/strict";
import { createVerevApprover, createVerevScorer, parseDecision, parseScore, SCORE_CACHE_MS } from "../src/lib/ap4m/verev-client.mjs";
import { mockDecide, mockServer } from "./verev-mock.mjs";

const AGENT = "0xe3D8000000000000000000000000000000005183";
const req = { agent: AGENT, blockRlusd: "0.1", availableRlusd: "1", spentRlusd: "0" };
const owner = (decision = "APPROVE") => ({
  calls: 0,
  async approveBlock() {
    this.calls++;
    return { decidedBy: "POLICY", decision, reason: "owner rule" };
  },
});
const json = (body, status = 200) => async () => ({ ok: status < 400, status, json: async () => body });

test("no VEREV address: the owner's policy decides, labelled POLICY", async () => {
  let fetched = 0;
  const a = createVerevApprover({ fetch: async () => (fetched++, null) }, owner());
  const d = await a.approveBlock(req);
  assert.equal(d.decidedBy, "POLICY");
  assert.equal(fetched, 0);
});

test("VEREV can only tighten: an owner decline or ask never reaches VEREV", async () => {
  for (const decision of ["DECLINE", "ASK_OWNER"]) {
    let fetched = 0;
    const a = createVerevApprover({ url: "http://v", fetch: async () => (fetched++, null) }, owner(decision));
    const d = await a.approveBlock(req);
    assert.equal(d.decision, decision);
    assert.equal(d.decidedBy, "POLICY");
    assert.equal(fetched, 0);
  }
});

test("a VEREV answer is labelled VEREV, a mock answer MOCK", async () => {
  const v = createVerevApprover({ url: "http://v", fetch: json({ decision: "DECLINE", reason: "thin history", source: "VEREV" }) }, owner());
  assert.deepEqual(await v.approveBlock(req), { decidedBy: "VEREV", decision: "DECLINE", reason: "thin history" });
  const m = createVerevApprover({ url: "http://v", fetch: json(mockDecide(req)) }, owner());
  assert.equal((await m.approveBlock(req)).decidedBy, "MOCK");
});

test("unreachable, failing or malformed VEREV falls back to the owner's policy, labelled POLICY", async () => {
  const bad = [
    async () => {
      throw new Error("ECONNREFUSED");
    },
    json({ error: "down" }, 503),
    json({ decision: "MAYBE", reason: "x", source: "VEREV" }),
    json({ decision: "APPROVE", reason: "x", source: "SOMEONE_ELSE" }),
    json({ decision: "APPROVE", source: "VEREV" }),
  ];
  for (const f of bad) {
    const d = await createVerevApprover({ url: "http://v", fetch: f }, owner()).approveBlock(req);
    assert.equal(d.decidedBy, "POLICY");
    assert.match(d.reason, /owner policy decided/);
  }
});

test("scores must be whole numbers on VEREV's 0 to 100 scale", () => {
  assert.deepEqual(parseScore({ score: 72, scale: "0-100", source: "VEREV" }), { score: 72, source: "VEREV", asOf: null });
  for (const body of [
    { score: 692, scale: "300-850", source: "VEREV" },
    { score: 101, scale: "0-100", source: "VEREV" },
    { score: -1, scale: "0-100", source: "VEREV" },
    { score: 7.5, scale: "0-100", source: "VEREV" },
    { score: 50, scale: "0-100", source: "NEXXEN" },
    null,
  ]) {
    assert.equal(parseScore(body), null);
  }
  assert.equal(parseDecision({ decision: "APPROVE", reason: " ", source: "VEREV" }), null);
});

test("no score without a VEREV address or for a bad agent; failures show no score; answers cache for a minute", async () => {
  assert.equal(await createVerevScorer({}).score(AGENT), null);
  let calls = 0;
  let t = 0;
  const s = createVerevScorer({ url: "http://v", fetch: async (...a) => (calls++, json({ score: 64, scale: "0-100", source: "VEREV" })(...a)) }, () => t);
  assert.equal(await s.score("not-an-address"), null);
  assert.equal((await s.score(AGENT)).score, 64);
  await s.score(AGENT);
  assert.equal(calls, 1);
  t += SCORE_CACHE_MS + 1;
  await s.score(AGENT);
  assert.equal(calls, 2);
  const down = createVerevScorer({ url: "http://v", fetch: json({}, 500) });
  assert.equal(await down.score(AGENT), null);
});

test("end to end against the mock service: decisions and score come back labelled MOCK", async () => {
  const server = mockServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    const a = createVerevApprover({ url }, owner());
    assert.equal((await a.approveBlock(req)).decidedBy, "MOCK");
    const tooBig = await a.approveBlock({ ...req, blockRlusd: "5" });
    assert.equal(tooBig.decision, "DECLINE");
    assert.equal(tooBig.decidedBy, "MOCK");
    const s = await createVerevScorer({ url }).score(AGENT);
    assert.deepEqual([s.score, s.source], [50, "MOCK"]);
  } finally {
    server.close();
  }
});
