# clinicaltrials-mcp

An MCP server that lets an AI assistant search and compare clinical trials using the public
[ClinicalTrials.gov](https://clinicaltrials.gov) API.

**Work in progress.** The tools below work, but there is no way to connect a client to them yet. See
[PLAN.md](PLAN.md) for the design and milestones.

| Tool | Question it answers |
|---|---|
| `search_trials` | Which trials match a condition, treatment, place, status, or patient age and sex? |
| `get_trial` | What is this trial testing, how, and where? |
| `get_eligibility` | Who can join this trial? |
| `compare_trials` | How do these 2 to 5 trials differ? |

This project is not medical advice and is not endorsed by the U.S. National Library of Medicine.

## Development

Needs Node 22.12 or later.

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

Tests run offline on recorded API responses. `npm run fixtures:record` refreshes them from the live API.
