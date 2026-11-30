import { env } from "./store";
import {
  createVerevApprover,
  createVerevScorer,
  type BlockApprover,
  type BlockDecision,
  type BlockRequest,
  type Decider,
} from "./verev-client.mjs";

/**
 * Spending-block approval. The agent asks once per block (one Channel); inside
 * it, 0.001 RLUSD vouchers stream without further checks and the Channel's
 * on-chain cap enforces the block.
 *
 * The owner's policy always runs first and VEREV can only tighten it. With
 * VEREV_API_URL set, blocks the owner's policy allows go to VEREV. A stand-in
 * service answers MOCK and is labelled MOCK; only VEREV is labelled VEREV.
 * Without VEREV_API_URL, or if VEREV can't answer, the owner's policy decides
 * and the decision is labelled POLICY.
 */

export type { BlockApprover, BlockDecision, BlockRequest, Decider };

/** The owner's policy from .env.local: block size within the owner's limit and the remaining budget. */
const ownerPolicy: BlockApprover = {
  async approveBlock(req) {
    const ownerLimit = Number(env().maxChannelCap);
    const block = Number(req.blockRlusd);
    if (block > Number(req.availableRlusd)) {
      return { decidedBy: "POLICY", decision: "DECLINE", reason: "block exceeds the remaining budget" };
    }
    if (block > ownerLimit) {
      return { decidedBy: "POLICY", decision: "ASK_OWNER", reason: `over the owner's ${ownerLimit} RLUSD block limit` };
    }
    return { decidedBy: "POLICY", decision: "APPROVE", reason: "within the owner's block limit" };
  },
};

const verevConfig = () => ({
  url: process.env.VEREV_API_URL || undefined,
  apiKey: process.env.VEREV_API_KEY || undefined,
  timeoutMs: Number(process.env.VEREV_TIMEOUT_MS) || 3000,
});

export const blockApprover: BlockApprover = {
  approveBlock: (req) => createVerevApprover(verevConfig(), ownerPolicy).approveBlock(req),
};

const scorer = createVerevScorer({
  get url() {
    return verevConfig().url;
  },
  get apiKey() {
    return verevConfig().apiKey;
  },
  get timeoutMs() {
    return verevConfig().timeoutMs;
  },
});

/** The agent's VEREV score (0 to 100), or null when there is none to show. */
export const agentScore = (agent: string) => scorer.score(agent);
