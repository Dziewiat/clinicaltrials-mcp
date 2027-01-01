# clinicaltrials-mcp

An MCP server that lets an AI assistant search and compare clinical trials using the public
[ClinicalTrials.gov](https://clinicaltrials.gov) API.

**Work in progress.** The server, the CLI client and the evals work, but there are no eval
results yet. See [PLAN.md](PLAN.md) for the design and milestones.

| Tool | Question it answers |
|---|---|
| `search_trials` | Which trials match a condition, treatment, place, status, or patient age and sex? |
| `get_trial` | What is this trial testing, how, and where? |
| `get_eligibility` | Who can join this trial? |
| `compare_trials` | How do these 2 to 5 trials differ? |

## Quickstart with Claude Code

Needs Node 22.12 or later. The server runs on your own computer and needs no API key.

```sh
git clone https://github.com/Dziewiat/clinicaltrials-mcp.git
cd clinicaltrials-mcp
npm ci && npm run build
claude mcp add --scope user clinicaltrials -- node "$PWD/dist/main.js"
```

Start `claude` and ask, for example: *Which phase 3 asthma trials are recruiting in Poland?*
To undo it, run `claude mcp remove --scope user clinicaltrials`.

Other clients need the same command: `node /full/path/to/clinicaltrials-mcp/dist/main.js`.

### Over HTTP

```sh
node dist/main.js --http --port 3000   # http://127.0.0.1:3000/mcp
```

There is no authentication, so it accepts connections from your own computer only. Do not put it on
the internet.

## Ask from the command line

A small client in this repo shows what an MCP host does: it gives a Claude model the server's tools,
runs the calls the model asks for, and repeats until there is an answer. It needs an
[Anthropic API key](https://platform.claude.com/) in `ANTHROPIC_API_KEY`, and each question costs
money. After the build step above:

```sh
npm run chat -- "Which phase 3 asthma trials are recruiting in Poland?"
```

It uses `claude-haiku-5-5` unless you pass `--model`, and makes at most 8 model calls per question
(`--max-steps`). It exits with an error if the model does not finish. The answer goes to stdout and
progress to stderr.

## Limitations

- Trial records are written by sponsors and can contain instructions aimed at the AI model. The server
  marks and cleans this text but cannot make a model ignore it. See [SECURITY.md](SECURITY.md).
- The command-line client has been tested only against a local stand-in for the Anthropic API, not
  yet against the real one.
- Clients that speak the 2025 MCP protocol over HTTP cannot stop a running request early. It ends
  after 20 seconds at most.

## Data and disclaimer

Courtesy of the U.S. National Library of Medicine. This project is not medical advice and is not endorsed by the U.S. National Library of Medicine.

## Development

Needs Node 22.12 or later.

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

[evals/README.md](evals/README.md) explains how to measure a model with this server.

Tests run offline on recorded API responses. `npm run fixtures:record` refreshes them from the live API.
