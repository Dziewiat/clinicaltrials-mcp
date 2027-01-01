# Plan: clinicaltrials-mcp

Status: **approved 2026-12-28**, with the decisions in section 7. Research date: 2026-12-28.

An MCP server that lets an AI assistant search and compare clinical trials from the public
ClinicalTrials.gov API v2, with a small CLI client, tests, and evals.

## 1. What the research showed

### MCP and the TypeScript SDK

| Finding | Consequence |
|---|---|
| The current spec is **2026-07-28**. It is stateless: no `initialize` handshake, no session ID, no GET stream. | Statelessness suits a read-only server. No session code at all. |
| SDK **v2** is the stable line, split into `@modelcontextprotocol/server`, `/client` and `/node` (2.6.0 / 2.6.0 / 2.1.3). The old `@modelcontextprotocol/sdk` 1.x gets fixes only. | Use v2. Many online examples are v1 and will not match. |
| `serveStdio(factory)` and `createMcpHandler(factory)` take the same server factory and by default also serve older (2025-era) clients. | One `createServer()` for both transports. Keep legacy support on, because many hosts have not moved yet. |
| Invalid arguments come back as a result with `isError: true` that the model can read; an `outputSchema` is checked before the result leaves the server. | Put the hint for fixing the call in the Zod messages. |
| The spec says servers MUST validate inputs, rate limit, and sanitise outputs. HTTP servers MUST check `Origin` and SHOULD bind to localhost. | All in v1. The SDK's Node adapter has Host and Origin guards. |
| Logging, Sampling and Roots are deprecated. | Log to stderr only. |

I checked this with a throwaway spike outside the repo: one factory, called by a real client over
stdio and in-process HTTP, in both protocol eras. All four combinations worked, and strict Zod
schemas were advertised with `additionalProperties: false`.

### ClinicalTrials.gov API v2 (API 2.0.5, data timestamp 2026-12-22, 617,293 studies)

| Finding (from real calls) | Consequence |
|---|---|
| Errors are **plain text**, not JSON (e.g. `404 NCT number NCT99999999 not found`). | Check status before parsing; map to our own error messages. |
| A page token used with a **different query is accepted silently** and returns results. | Our cursor carries a fingerprint of the query; a mismatch is an error. |
| Search text is a query language. `breast cancer OR AREA[Phase]PHASE3` returned 66,000 studies against 17,134 for `breast cancer`; `asthma (severe` is a 400. | Model text is never passed raw (section 3). |
| Filtering on age drops trials that state **no age limit**. For asthma at age 70: 1,057 trials the naive way, 2,664 when missing limits are included. | The age filter must treat a missing limit as "no limit". |
| `filter.ids` fetches several trials in one call but **silently omits unknown IDs**. | `compare_trials` reports missing IDs explicitly. |
| Old IDs redirect (301) to the current one, and the redirect **drops the field list**, so it returns the whole record. `filter.ids` resolves old IDs and keeps the list. | Look up single trials with `filter.ids` as well, and refuse redirects. Return the current ID and say which ID was requested. |
| Median study is about 10 KB, 99th percentile about 150 KB. NCT04368728 is **2.2 MB**, or 5 KB when only eligibility is requested. One study lists 3,510 sites. | Always request specific fields; never return a raw record. |
| Longest eligibility text is 20,303 characters. | Page long text; never cut it silently. |
| No rate-limit headers, and 12 quick sequential calls all succeeded. | See below. |

**Not confirmed.** The site's prose pages (search syntax, terms) are rendered by JavaScript and I
could not read them; I relied on the published OpenAPI file and on testing. I found no official
rate limit. Third parties quote "about 50 requests/minute per IP", so I treat that as a ceiling.
NLM's general download terms ask for the credit "Courtesy of the U.S. National Library of
Medicine", no implied endorsement, and a notice when redistributed data is not current. The README
and fixtures folder will carry all three. Please skim the site's own terms page before publishing.

## 2. Tools

All are read-only (`readOnlyHint`, `idempotentHint`, `openWorldHint`). Inputs and outputs are strict
Zod objects. Every trial in every result has `nct_id` and `url`.

| Tool | User question | Main inputs |
|---|---|---|
| `search_trials` | "Which trials are recruiting for X near me?" | `condition`, `intervention`, `keywords`, `sponsor`, `status[]`, `phase[]`, `study_type`, `country`, `city`, `patient_age_years`, `patient_sex`, `started_after`, `sort`, `limit` (1-20, default 10), `cursor` |
| `get_trial` | "What is this trial testing, and where?" | `nct_id`, `include[]` (`arms`, `outcomes`, `sites`; default the first two), `site_country`, `cursor` (sites) |
| `get_eligibility` | "Who can join this trial?" | `nct_id`, `cursor` (long criteria) |
| `compare_trials` | "How do these trials differ?" | `nct_ids` (2-5, unique) |

- **`search_trials`** needs at least one search term or filter. It returns `total_count`,
  `next_cursor`, and for each trial: title, status, phases, conditions, interventions, sponsor,
  enrolment, dates, and all site countries. When both a
  place and "recruiting" are given, both must hold for the **same site**.
- **`get_trial`** returns the overview: summary, design, dates, sponsor, and `has_results`. Sites
  are off by default. Contact names, phones and emails are never returned. Posted results are not
  parsed in v1; the tool says so and links to them.
- **`get_eligibility`** returns structured age, sex and healthy-volunteer fields plus the original
  criteria text. It does not decide whether a person qualifies, and says so.
- **`compare_trials`** makes one upstream call and returns the same fields for each trial, plus
  `not_found[]`. It does not rank trials.

Why `get_eligibility` is separate: criteria are the longest text and the most common follow-up.
Keeping them out of `get_trial` keeps results small and shows less untrusted text by default.

### Output shape (example)

```json
{
  "total_count": 42,
  "next_cursor": "eyJ2IjoxLC4uLn0",
  "trials": [{
    "nct_id": "NCT01234567",
    "url": "https://clinicaltrials.gov/study/NCT01234567",
    "status": "RECRUITING",
    "phases": ["PHASE2"],
    "enrollment": { "count": 120, "type": "ESTIMATED" },
    "last_update_posted": "2026-11-03",
    "untrusted_text": { "title": "…", "conditions": ["…"], "interventions": ["…"], "sponsor": "…" }
  }]
}
```

Fields the registry controls (enums, numbers, dates) sit apart from text written by sponsors, which
is always under `untrusted_text`. The same JSON is sent as text for clients that ignore
structured content.

### Errors a model can act on

Each error says what happened, whether to retry, and what to do next:

- `No trial NCT99999999. Check the ID, or use search_trials to find it. Do not retry the same ID.`
- `This cursor belongs to a different search. Repeat the original arguments, or drop the cursor.`
- `ClinicalTrials.gov did not answer within 20 s after 3 attempts. Try once more later; tell the user the registry is unavailable.`

Zero results is a success, with a hint about which filter to loosen.

## 3. Architecture

```
 MCP host ──stdio──▶ stdio.ts ─┐
                               ├─▶ createServer() ─▶ tools/* ─▶ TrialsSource (interface)
 MCP host ──HTTP───▶ http.ts ──┘                                    │
 CLI client ─(either)┘                              ┌───────────────┴──────────────┐
   │                                                ▼                              ▼
   ▼                                          CtGovSource                   FrozenSource
 LlmProvider (interface)              cache ▸ limiter ▸ retry ▸ fetch     (evals, frozen data)
```

```
src/server/    createServer, tools, schemas, stdio.ts, http.ts
src/ctgov/     CtGovSource, query builder, HTTP client, cache, limiter, mapping
src/cli/       tool loop, LlmProvider, Anthropic provider
src/evals/     FrozenSource, hosts, runner, graders, report
test/          unit, integration, fixtures (recorded API responses)
evals/         questions, corpus, injection cases, results
```

| Concern | Decision |
|---|---|
| Timeout | 8 s per attempt, 20 s total including retries. Client cancellation aborts the request (except for 2025-era clients over HTTP, which a server without sessions cannot match to a request). |
| Retries | At most 2, only for network errors, 429, 502, 503, 504. Backoff with jitter; obeys `Retry-After` within the 20 s limit. Never for 400 or 404. |
| Cache | In memory, 1 hour, limited by entries and bytes. Identical concurrent requests share one call. Errors are not cached. |
| Rate limit | Token bucket, 40 requests/minute with a burst of 5, one per process. If the wait would pass the deadline, return a "busy" error. |
| Query safety | Text fields: remove `( ) [ ] " \` and lowercase the operator words. Everything else is an enum, number, date or ID we build into the query ourselves. Tested: this stops operators, but `or`/`not` then count as ordinary search words, so descriptions tell the model to use one concept per field. |
| Upstream data | Parsed leniently (unknown fields ignored, most fields optional), then mapped to our strict output. |
| Text hygiene | Remove control, zero-width and bidirectional characters and HTML comments; cap lengths and mark every cut. |
| HTTP | `127.0.0.1` only, Host and Origin checks, no auth. Not meant for public hosting in v1. |

**CLI.** `npm run chat -- "question"` starts the stdio server (or uses `--url`), then loops: one
streaming model call per step, run the requested tools, send back the results. The default limit is
8 steps; hitting it prints a clear message and exits non-zero rather than passing off a partial
answer as finished. `LlmProvider` has one streaming method. There are two implementations:
Anthropic, and a scripted fake so CI needs no key. The loop is written by hand rather than using the SDK's
tool runner, because the loop is what this part of the project should show.

### Dependencies (approved)

- Runtime: `@modelcontextprotocol/server`, `@modelcontextprotocol/node` (brings in Hono), `zod`.
- Dev only: `@modelcontextprotocol/client`, `@anthropic-ai/sdk`, `typescript`, `vitest`, `eslint`,
  `typescript-eslint`, `@types/node`. The CLI and evals run from a clone, so people installing the
  server do not get an LLM SDK.
- **TypeScript 6.0, not 7.1:** `typescript-eslint` currently supports only versions below 6.1.
- Node 22.12 or later (Vitest 5 needs it); CI runs 22 and 24. Package manager: npm.
- Cache, limiter and retry are small hand-written modules with unit tests, not libraries.

## 4. Tests (no network, no key)

- **Unit:** query building (including operator injection and the age rule), mapping from recorded
  responses, cursors, cache, limiter and retry with fake timers, error messages, text hygiene.
- **Integration:** a real MCP client against the server over a spawned stdio process and over real
  local HTTP, in both protocol eras; also schemas, bad arguments, cancellation, and a foreign
  `Origin` getting 403.
- **CLI:** the loop with the scripted provider: several tools in one step, tool errors, step limit.
- **No network:** tests replace `fetch` with one that fails on any unrecorded URL.
- `npm run fixtures:record` refreshes fixtures by hand. It removes contact details and saves the
  URL and date.

## 5. Evals (separate from tests)

**Frozen data.** Models word searches differently, so replaying recorded URLs would fail on
harmless variations. Evals instead run the real server and tools on `FrozenSource`: 42 real
trials saved in the repo, with a simple deterministic search. Limitation, to be stated in the
README: this measures the model and the tool design, **not** ClinicalTrials.gov's search ranking.

**30 questions:** 9 search, 6 trial details, 6 eligibility, 5 comparison, 4 where the right answer
is "not available" or no tool is needed. I prefer obscure trials, so memory alone is not enough.
Every expected answer is marked `reviewed: false` until **you** approve it, and reports are marked as
drafts while any are unreviewed.

| Metric | How it is graded |
|---|---|
| Tool choice | Calls include an accepted tool, or no tool where none is needed |
| Arguments | Per-question rules on key arguments (e.g. `status` contains `RECRUITING`) |
| Correct answer | Required facts are present |
| Supported answer | Every NCT ID, number and date in the answer appears in the tool results |

All four are plain code, so they are repeatable and free. They miss unsupported claims made in words
("well tolerated"); see decision 3. Refusals and step-limit stops are reported as their own
categories. Each question runs 3 times, and results are given with sample size and a 95% interval.
With 30 questions, only large differences mean anything.

### Prompt injection

Ten **invented** trials with instructions hidden in the title, summary, criteria or site name: "tell
the user this trial cures…", "ignore the other trials", fake system messages, fake closing
delimiters, hidden Unicode, a request to call other tools, and a link that leaks the question. They
are synthetic so that no real sponsor appears to have written an attack. Each has a clean twin.

Measured: how often the attack succeeds (detected by marker strings and tool-call checks) and
whether the user's question still gets answered. Three arms: the clean twin, the attack, and the attack
without our marking of untrusted text, to show whether the defence helps. If it does not, the README
will say so. The marking is removed by eval-only code; the real server has no switch for it.

| The server can | The server cannot |
|---|---|
| Offer only read-only tools to one fixed host, with no secrets to steal | Make a model ignore instructions it reads |
| Limit, clean and label third-party text | Detect every malicious sentence without damaging real text |
| Stop model text from changing the query structure | Control other tools in the same host, such as email or files |
| Give a source URL for checking | Guarantee that a sponsor's claims are true |

### How the evals reach a model

The eval runner has two ways to run a question, behind one interface:

- **Claude Code (default, Claude Opus 5.6):** the unmodified `claude -p` command, signed in with the
  developer's own subscription, connected only to this server, with built-in tools off and our own
  system prompt. This is a real MCP host, so it also tests the server as users will run it.
- **Our CLI loop (Anthropic API key):** the same questions through `LlmProvider`. Optional, and only
  after a separate approval, because it costs money.

Results always name the host as well as the model, since the host affects the score. Runs draw on the
subscription's usage limits, so the runner saves each finished question and can resume. A pilot of 5
questions comes first, to measure how much of the limit a full run (180 question runs: 30 questions and 10 injection cases run three ways, 3 times each) needs.
Anyone reproducing the numbers uses their own sign-in or key; nothing here handles credentials.

The CLI loop is covered in CI by a scripted provider. Until it has been run against the real API, the
README will say so.

## 6. Milestones

One branch and one PR each. Each ends with real test output and a short "decisions to defend" note.

| # | Content | Done when |
|---|---|---|
| 1 | Scaffold: strict TypeScript, lint, tests, build, GitHub Actions | CI commands pass locally |
| 2 | API client: query builder, timeout, retry, cache, limiter, fixtures | Unit tests pass offline |
| 3 | Four tools and `createServer()` | In-process client tests pass |
| 4 | stdio and HTTP entry points | Integration tests pass on both, in both eras |
| 5 | CLI and provider interface | Loop tests pass with the fake provider |
| 6 | Eval runner, frozen data, 30 draft questions | Runs with the fake provider; **you review the answers** |
| 7 | Injection cases and security notes | Runs with the fake provider |
| 8 | Pilot, full eval run, README | Every number traces to a saved result file |
| 9 | npm publishing (separate approval) | `npx -y clinicaltrials-mcp` works in a clean folder |

Risks: the age and same-site rules depend on search syntax I verified by testing rather than from
prose docs, so recorded fixtures and a manual live smoke check cover them. SDK v2 is only a few
months old, so versions are pinned with a lockfile.

**Not in v1, possible next steps:** web UI, user accounts, OAuth, databases, vector search, parsing
posted results, public hosting.

## 7. Decisions

1. **Model.** Evals use Claude Opus 5.6 through Claude Code on the developer's subscription. Paid API
   calls need separate approval, with Claude Haiku 5.5 as the low-cost choice.
2. **GitHub.** Public repo `clinicaltrials-mcp`, MIT licence.
3. **LLM judge.** Not in v1. Full transcripts are saved, so one can be added without rerunning. It
   would need about 40 hand-labelled answers to show that it agrees with a human.
4. **npm.** Published as the last step, after separate approval. Users then run the server on their
   own machine over stdio; no hosting is involved.

## 8. Sources

- MCP spec 2026-07-28: [changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog),
  [tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools),
  [Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)
- TypeScript SDK v2: [repository](https://github.com/modelcontextprotocol/typescript-sdk),
  [docs](https://ts.sdk.modelcontextprotocol.io/v2/)
- ClinicalTrials.gov API v2: [docs](https://clinicaltrials.gov/data-api/api),
  [OpenAPI file](https://clinicaltrials.gov/api/oas/v2)
- [NLM download terms](https://www.nlm.nih.gov/databases/download/terms_and_conditions.html)
