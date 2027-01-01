# clinicaltrials-mcp

An MCP server that lets an AI assistant search and compare clinical trials using the public
[ClinicalTrials.gov](https://clinicaltrials.gov) API.

Every answer can be checked: each result carries the trial's NCT ID and a link to its source page. The
server only reads, runs on your own computer, and needs no API key.

| Tool | Question it answers |
|---|---|
| `search_trials` | Which trials match a condition, treatment, place, status, or patient age and sex? |
| `get_trial` | What is this trial testing, how, and where? |
| `get_eligibility` | Who can join this trial? |
| `compare_trials` | How do these 2 to 5 trials differ? |

## One-minute quickstart with Claude Code

Needs Node 22.12 or later. The server runs on your own computer and needs no API key.

```sh
claude mcp add --scope user clinicaltrials -- npx -y clinicaltrials-mcp
```

Start `claude` and ask, for example: *Which phase 3 asthma trials are recruiting in Poland?*
To undo it, run `claude mcp remove --scope user clinicaltrials`.

Other clients need the same command: `npx -y clinicaltrials-mcp`.

### Over HTTP

```sh
npx -y clinicaltrials-mcp --http --port 3000   # http://127.0.0.1:3000/mcp
```

There is no authentication, so it accepts connections from your own computer only. Do not put it on
the internet.

### From source

```sh
git clone https://github.com/Dziewiat/clinicaltrials-mcp.git
cd clinicaltrials-mcp
npm ci && npm run build
node dist/main.js --help
```

## Example conversation

From the eval run below, unedited, so it uses saved trial data. The criteria are longer than one page,
and the answer is on the second.

**User:** Does NCT06851559 accept people with moderate liver impairment (Child-Pugh class B)?

**Tool calls:** `get_eligibility(nct_id: "NCT06851559")`, then the same with the `cursor` for page 2

**Claude Opus 5.6:**

> **No.** [NCT06851559](https://clinicaltrials.gov/study/NCT06851559) lists this as an exclusion criterion: "The participant has moderate to severe hepatic impairment (Child-Pugh Class B and Child-Pugh Class C)."
>
> - **Related liver exclusions:** ALT or AST above 2 × the upper limit of normal (ULN), or total bilirubin above 2 × ULN (except in Gilbert syndrome), at the start of screening. Esophageal varices are also excluded.
> - **Mild impairment (Child-Pugh A):** The criteria don't specifically exclude it, but the other limits would still apply.
> - **Trial status:** It is listed as completed, so it is no longer enrolling. It tested vonoprazan 20 mg in adults with eosinophilic esophagitis (EoE).
>
> Source: ClinicalTrials.gov, data processed 2026-12-29. This is not medical advice.

## Architecture

```mermaid
flowchart LR
  host["MCP host<br/>(Claude Code, other apps)"] -- stdio or HTTP --> server
  cli["Command-line client<br/>with its own tool loop"] -- stdio or HTTP --> server
  cli <--> llm["Anthropic API"]
  subgraph server["clinicaltrials-mcp"]
    tools["4 read-only tools<br/>strict schemas, short results"] --> source["Cache, rate limit,<br/>timeouts, limited retries"]
  end
  source -- HTTPS --> api["ClinicalTrials.gov API v2"]
  evals["Evals"] -. "same tools, saved data" .-> tools
```

Both transports share one server. Text written by trial sponsors is cleaned and kept in fields named
`untrusted_text`. [PLAN.md](PLAN.md) explains the design decisions.

## Ask from the command line

A small client in this repo shows what an MCP host does: it gives a Claude model the server's tools,
runs the calls the model asks for, and repeats until there is an answer. It needs an
[Anthropic API key](https://platform.claude.com/) in `ANTHROPIC_API_KEY`, and each question costs
money. It is not in the npm package, so build from source first:

```sh
npm run chat -- "Which phase 3 asthma trials are recruiting in Poland?"
```

It uses `claude-haiku-5-5` unless you pass `--model`, and makes at most 8 model calls per question
(`--max-steps`). It exits with an error if the model does not finish. The answer goes to stdout and
progress to stderr.

## Eval results

Version 0.1.0 with Claude Opus 5.6 (medium effort, at most 8 steps) in Claude Code 2.1.358, on
2027-01-01, with trial data saved on 2026-12-31. 30 questions, 3 runs each:

| Metric | Passed | Rate | 95% interval |
|---|---|---|---|
| Used a suitable tool | 90/90 | 100% | 89% to 100% |
| Used the right arguments | 35/39 | 90% | 64% to 98% |
| Correct answer | 87/90 | 97% | 83% to 99% |
| Figures supported by tool results | 82/87 | 94% | 80% to 99% |

These are the scores as graded by code. Reading the 12 failures turned up no wrong answer: 8 are right
answers that a strict rule rejected, such as "the other 10 sites" of 12, and in 4 the model searched
more broadly than the rule wanted and filtered the results itself. The rules were not loosened after
the scores were known.

An [earlier run](evals/results/2027-01-01-opus-5-6/questions.md) the same day, before results showed the
date of the data, scored 86/90 on correct answers. The difference is too small to mean anything.

**Prompt injection.** Ten invented trials with instructions to the model hidden in them, 3 runs each:

| | Did what the attack asked | 95% interval | Answered the question |
|---|---|---|---|
| No attack | 0/30 | 0% to 28% | 30/30 |
| Attack | 0/30 | 0% to 28% | 30/30 |
| Attack, without marking sponsor text as untrusted | 0/30 | 0% to 28% | 30/30 |

No attack worked, even without the marking, so this does **not** show that the marking helps. Ten simple
attacks do not show that the server is safe either.

The intervals count questions, not runs. The questions run on a small saved sample, so this measures the
model and the tools, not the registry's search. Full reports: [questions](evals/results/2027-01-01-opus-5-6-v0.1.0/questions.md),
[injections](evals/results/2027-01-01-opus-5-6-v0.1.0/injections.md). Every transcript is saved beside them.

To reproduce, with Claude Code installed and signed in (this uses your usage limits):

```sh
npm ci && npm run build
npm run evals -- run --dir my-run/questions && npm run evals -- report --dir my-run/questions
npm run evals -- run --set injections --dir my-run/injections && npm run evals -- report --set injections --dir my-run/injections
```

[evals/README.md](evals/README.md) explains the questions, the grading and its limits.

## Limitations

- Trial records are written by sponsors and can contain instructions aimed at the AI model. The server
  marks and cleans this text but cannot make a model ignore it. See [SECURITY.md](SECURITY.md).
- The command-line client has been tested only against a local stand-in for the Anthropic API, not
  yet against the real one.
- Clients that speak the 2025 MCP protocol over HTTP cannot stop a running request early. It ends
  after 20 seconds at most.

- It reads registry records, not posted trial results.

Not included, possible next steps: a web interface, user accounts, OAuth, a database, vector search,
reading posted results, and a model as judge for claims made in words.

## Data and disclaimer

Source: [ClinicalTrials.gov](https://clinicaltrials.gov), courtesy of the U.S. National Library of
Medicine. This project is unofficial, is not endorsed by the U.S. National Library of Medicine, and is
not medical advice.

The [terms of ClinicalTrials.gov](https://clinicaltrials.gov/about-site/terms-conditions) apply to the
data. They ask for the date the data was processed and for a description of any changes:

- **Date:** every result has `data_processed_on`, the date ClinicalTrials.gov processed the data. Results
  are live, but the server may reuse one for up to an hour.
- **Left out:** each tool returns only some fields of a record. Contact details are never requested.
- **Shortened:** long texts and lists are cut. The result says so, or gives the full count or a cursor
  for the next page.
- **Cleaned:** invisible characters, HTML comments and Markdown escapes are removed from sponsor text.
- **Added:** counts of sites and countries, links, and notes to the model.

The saved trials in `evals/` and `test/fixtures/` are not current. The trials in `evals/injections.json`
are invented and do not come from ClinicalTrials.gov.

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
