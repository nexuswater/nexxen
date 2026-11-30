export type Decider = "VEREV" | "MOCK" | "POLICY";

export type BlockRequest = {
  agent: string;
  blockRlusd: string;
  availableRlusd: string;
  spentRlusd: string;
};

export type BlockDecision = {
  decidedBy: Decider;
  decision: "APPROVE" | "ASK_OWNER" | "DECLINE";
  reason: string;
  code?: number;
  ref?: string;
};

export interface BlockApprover {
  approveBlock(req: BlockRequest): Promise<BlockDecision>;
}

export type VerevConfig = {
  url?: string;
  apiKey?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
};

export type AgentScore = { score: number; source: "VEREV" | "MOCK"; asOf: string | null };

export const SCORE_MIN: number;
export const SCORE_MAX: number;
export const SCORE_CACHE_MS: number;
export function parseDecision(body: unknown): BlockDecision | null;
export function parseScore(body: unknown): AgentScore | null;
export function createVerevApprover(cfg: VerevConfig, ownerPolicy: BlockApprover): BlockApprover;
export function createVerevScorer(cfg: VerevConfig, now?: () => number): { score(agent: string): Promise<AgentScore | null> };
