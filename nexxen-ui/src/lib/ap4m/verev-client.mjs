// VEREV client for spending-block decisions and the agent's credit score.
//
// Rules this module keeps:
// - The owner's policy runs first. VEREV can only tighten it, never loosen it:
//   a block the owner's policy declines or sends to the owner never reaches VEREV.
// - With no VEREV_API_URL, or when VEREV can't be reached or answers badly, the
//   owner's policy decides and the decision is labelled POLICY.
// - A decision or score is labelled VEREV only when the service says it is
//   VEREV. A stand-in service (scripts/verev-mock.mjs) answers MOCK and is
//   labelled MOCK, never VEREV.
// - Scores are VEREV's own 0 to 100 scale. Anything outside it is rejected.
//
// API contract (see docs/VEREV-CLIENT.md):
//   POST {base}/v1/agents/blocks/decide   -> { decision, reason, ref?, code?, source }
//   GET  {base}/v1/agents/{agent}/score   -> { score, scale: "0-100", source, asOf? }

const DECISIONS = new Set(["APPROVE", "ASK_OWNER", "DECLINE"]);
const SOURCES = new Set(["VEREV", "MOCK"]);
export const SCORE_MIN = 0;
export const SCORE_MAX = 100;
export const SCORE_CACHE_MS = 60_000;

function base(url) {
  return String(url).replace(/\/+$/, "");
}

async function call(cfg, path, init) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), cfg.timeoutMs ?? 3000);
  try {
    const headers = { accept: "application/json", ...(init?.headers ?? {}) };
    if (cfg.apiKey) headers.authorization = `Bearer ${cfg.apiKey}`;
    const res = await (cfg.fetch ?? fetch)(`${base(cfg.url)}${path}`, { ...init, headers, signal: ctl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/** Check a decision body from the service. Returns null when it is not usable. */
export function parseDecision(body) {
  if (!body || typeof body !== "object") return null;
  if (!DECISIONS.has(body.decision) || !SOURCES.has(body.source)) return null;
  if (typeof body.reason !== "string" || !body.reason.trim()) return null;
  return {
    decidedBy: body.source,
    decision: body.decision,
    reason: body.reason.slice(0, 200),
    ...(typeof body.ref === "string" ? { ref: body.ref.slice(0, 120) } : {}),
    ...(Number.isInteger(body.code) ? { code: body.code } : {}),
  };
}

/** Check a score body from the service. Returns null when it is not usable. */
export function parseScore(body) {
  if (!body || typeof body !== "object") return null;
  if (!SOURCES.has(body.source) || body.scale !== "0-100") return null;
  if (!Number.isInteger(body.score) || body.score < SCORE_MIN || body.score > SCORE_MAX) return null;
  return { score: body.score, source: body.source, asOf: typeof body.asOf === "string" ? body.asOf : null };
}

/**
 * A block approver: owner policy first, then VEREV (or its labelled mock) when
 * one is configured. `cfg` = { url, apiKey, timeoutMs, fetch }.
 */
export function createVerevApprover(cfg, ownerPolicy) {
  return {
    async approveBlock(req) {
      const owner = await ownerPolicy.approveBlock(req);
      if (owner.decision !== "APPROVE" || !cfg.url) return owner;
      try {
        const body = await call(cfg, "/v1/agents/blocks/decide", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(req),
        });
        const d = parseDecision(body);
        if (!d) throw new Error("unexpected answer");
        return d;
      } catch (error) {
        const why = error?.name === "AbortError" ? "timed out" : error?.message || "unreachable";
        return { ...owner, reason: `${owner.reason} (VEREV ${why}, owner policy decided)` };
      }
    },
  };
}

/**
 * The agent's score, cached per agent for a minute. Null when no service is
 * configured or it can't answer: the UI then shows no score, never a guess.
 */
export function createVerevScorer(cfg, now = () => Date.now()) {
  const cache = new Map();
  return {
    async score(agent) {
      if (!cfg.url || !/^0x[0-9a-fA-F]{40}$/.test(String(agent))) return null;
      const hit = cache.get(agent);
      if (hit && now() - hit.at < SCORE_CACHE_MS) return hit.value;
      let value = null;
      try {
        value = parseScore(await call(cfg, `/v1/agents/${agent}/score`, { method: "GET" }));
      } catch {
        value = null;
      }
      cache.set(agent, { at: now(), value });
      return value;
    },
  };
}
