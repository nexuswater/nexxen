// Stand-in for the VEREV service, for local runs only. It is NOT VEREV: every
// answer says source "MOCK", and the app labels it MOCK, never VEREV.
//
// Rules are deliberately plain so nobody mistakes them for VEREV's scoring:
// - decide: APPROVE when the block fits the remaining budget, otherwise DECLINE.
// - score: always 50 of 100, VEREV's starting score before any history counts.
//
// Run: pnpm verev:mock   (then set VEREV_API_URL=http://127.0.0.1:4320)

import { createServer } from "node:http";

export const MOCK_PORT = Number(process.env.VEREV_MOCK_PORT) || 4320;
export const MOCK_SCORE = 50;

export function mockDecide(req) {
  const block = Number(req?.blockRlusd);
  const available = Number(req?.availableRlusd);
  if (!Number.isFinite(block) || !Number.isFinite(available) || block <= 0) {
    return { decision: "DECLINE", reason: "mock: unreadable request", source: "MOCK" };
  }
  return block <= available
    ? { decision: "APPROVE", reason: "mock: block fits the remaining budget", source: "MOCK" }
    : { decision: "DECLINE", reason: "mock: block exceeds the remaining budget", source: "MOCK" };
}

export function mockServer() {
  return createServer((req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (req.method === "POST" && url.pathname === "/v1/agents/blocks/decide") {
      let raw = "";
      req.on("data", (c) => {
        raw += c;
        if (raw.length > 4096) req.destroy();
      });
      req.on("end", () => {
        try {
          send(200, mockDecide(JSON.parse(raw)));
        } catch {
          send(400, { error: "bad json" });
        }
      });
      return;
    }
    const m = url.pathname.match(/^\/v1\/agents\/(0x[0-9a-fA-F]{40})\/score$/);
    if (req.method === "GET" && m) {
      return send(200, { score: MOCK_SCORE, scale: "0-100", source: "MOCK", asOf: new Date().toISOString() });
    }
    send(404, { error: "not found" });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  mockServer().listen(MOCK_PORT, "127.0.0.1", () => {
    console.log(`VEREV mock (not VEREV) on http://127.0.0.1:${MOCK_PORT}`);
  });
}
