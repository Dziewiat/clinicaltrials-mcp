# clinicaltrials-mcp

An MCP server that lets an AI assistant search and compare clinical trials using the public
[ClinicalTrials.gov](https://clinicaltrials.gov) API.

**Work in progress.** No tools are available yet. See [PLAN.md](PLAN.md) for the design and milestones.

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
