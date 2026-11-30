# VEREV client

VEREV is NETTEN's credit oracle. In NEXXEN it does two jobs for the agent:

1. **Spending blocks.** Before the agent opens a Channel, VEREV approves, declines or sends the block to the owner.
2. **Credit score.** The agent report shows VEREV's score for the agent, on VEREV's own **0 to 100** scale.

The client is `src/lib/ap4m/verev-client.mjs`, wired in through `src/lib/ap4m/verev.ts`.

## Rules

- **The owner's policy runs first, and VEREV can only tighten it.** A block the owner's policy declines or sends
  to the owner never reaches VEREV. VEREV can turn an allowed block into a decline or an owner ask, never the reverse.
- **No VEREV, no guessing.** With `VEREV_API_URL` blank, or when VEREV times out, errors or answers in a shape the
  client doesn't accept, the owner's policy decides and the line is labelled `POLICY`. The report shows no score.
- **Labels are honest.** A decision or score is labelled `VEREV` only when the service answers `source: "VEREV"`.
  The local stand-in (`pnpm verev:mock`) answers `source: "MOCK"` and shows as `MOCK` / "Mock score (not VEREV)".
- **One scale.** Scores are whole numbers from 0 to 100. Anything else (including 300 to 850) is rejected and no
  score shows. The 300 to 850 score in `sim/` is the simulation's own model, not VEREV.

## Configuration

| Key | Meaning |
| --- | --- |
| `VEREV_API_URL` | Base URL of the VEREV service. Blank = owner policy only. |
| `VEREV_API_KEY` | Sent as `Authorization: Bearer …` when set. Never commit a real one. |
| `VEREV_TIMEOUT_MS` | Per-call timeout, default 3000. |

## API contract

### `POST /v1/agents/blocks/decide`

Request (the same `BlockRequest` the agent already builds):

```json
{ "agent": "0x…", "blockRlusd": "0.1", "availableRlusd": "1.9", "spentRlusd": "0.1" }
```

Response:

```json
{ "decision": "APPROVE", "reason": "steady repayment history", "ref": "verev-dec-123", "source": "VEREV" }
```

- `decision`: `APPROVE`, `ASK_OWNER` or `DECLINE`.
- `reason`: short, shown in the live feed (trimmed to 200 characters).
- `ref` (optional): VEREV's reference, saved with the block in the journal.
- `code` (optional): integer, shown with declines.
- `source`: `VEREV` or `MOCK`.

### `GET /v1/agents/{agent}/score`

```json
{ "score": 64, "scale": "0-100", "source": "VEREV", "asOf": "2026-11-30T18:00:00Z" }
```

Scores are cached per agent for 60 seconds, because the wallet panel polls.

## Local run with the mock

```bash
pnpm verev:mock                        # stand-in on 127.0.0.1:4320, NOT VEREV
VEREV_API_URL=http://127.0.0.1:4320 pnpm dev
pnpm test:verev                        # client rules + an end-to-end run against the mock
```

The mock's rules are plain on purpose: approve a block that fits the remaining budget, decline one that doesn't,
and always score 50 (VEREV's starting score before any history counts). It has none of VEREV's scoring logic.
