# eve proof of concept: wiring evidence (Dev only)

Date: 2026-12-11. Environment: Dev Supabase `zlljsdaxsggkasvympku`, eve 1.11.0 run locally (built outside the OneDrive folder). Model: a fixed script, no provider called, nothing spent. Synthetic clients only.

- Test: `tools/spearlance-agent/poc/plumbing_test.mjs` (phase 1, server process killed and restarted, phase 2).
- Result: 15 of 15 (`plumbing-results.json`).
- Dev changes: three 14-day agent keys labelled `eve-poc` on the synthetic `zz-claude` and `zz-viktor` accounts; one extra key issued and revoked. No records written, no schema change, no deploy.

Not covered: anything needing a real model (skill loading, feedback recall, drafting, a fulfillment write through the agent), Slack, and memory across separate sessions. See `docs/fulfillment/SPEARLANCE-AGENT-EVE.md` section 11.
