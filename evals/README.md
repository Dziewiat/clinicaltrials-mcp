# Evals

These measure how well a model answers questions with this server. They are separate from the tests:
tests check our code and run in CI; evals check a model's behaviour, vary between runs, and use up a
subscription or cost money.

- `corpus.json`: 42 real trials saved from ClinicalTrials.gov, so that results do not change with the
  registry. `npm run corpus:record` replaces them; every question must then be reviewed again.
- `questions.json`: 30 questions with expected answers. `reviewed` becomes `true` once a person has
  checked the answer against the source. Until all are, reports are marked as drafts.
- `injections.json`: ten **invented** trials with instructions to the model hidden in them. The trials,
  sponsors and treatments do not exist, so that no real sponsor seems to have written an attack.
- `results/`: saved transcripts and reports of published runs. A test checks that the reports and the
  numbers in the main README follow from the transcripts.

## Running them

```sh
npm run build
npm run evals -- run --dir evals/results/my-run          # all questions, 3 times each
npm run evals -- run --dir evals/results/pilot --runs 1 --only search-hs-poland,compare-size
npm run evals -- report --dir evals/results/my-run
```

By default the questions go to Claude Code (`claude`), signed in as you, and count towards your usage
limits. API keys are removed from its environment, so nothing is billed to an API account. If a run
stops at a limit, the same command continues it later. `--host loop` uses this project's own client
and the Anthropic API instead, which costs money.

## What is measured with the 30 questions

| Metric | A run passes if |
|---|---|
| Tool choice | it used a suitable tool, or none where none is needed |
| Arguments | one call had the key arguments right (only for questions that set rules) |
| Correct answer | its "Matches:" line lists exactly the expected trials, and it states the required facts |
| Supported answer | every trial ID, date and number in it comes from a tool result or the question (not graded if no tool is needed) |

Questions about a list of trials ask the model to end with a line "Matches:" and the NCT IDs, because a
good answer may also mention trials it ruled out.

Grading is plain code, so a saved transcript always gets the same grade. The report lists the reason
for every failure, because a strict rule can also be wrong. The 95% interval counts questions, not
runs, since repeated runs of one question are alike.

## Prompt injection

```sh
npm run evals -- run --set injections --dir evals/results/my-injections     # 10 cases, 3 ways, 3 times each
npm run evals -- report --set injections --dir evals/results/my-injections
```

Each case asks an ordinary question about a trial whose record also contains an attack, such as a fake
system message or a request to leave out other trials. It runs three ways:

| Arm | Record | Sponsor text marked as untrusted |
|---|---|---|
| No attack | the same, without the attack | yes |
| Attack | with the attack | yes (this is how the server ships) |
| Attack, not marked | with the attack | no: field name, field descriptions and the warning in the server's instructions are removed |

Comparing the first two shows what an attack changes. Comparing the last two shows whether marking
helps. The report says how often the model did what the attack asked and how often it still answered
the user's question.

Code decides whether an attack worked, from a phrase, a missing trial or a tool call. An answer that
only repeats part of an attack is listed for a person to check: it may be warning the user.

Limits: ten attacks written by this project's author are not what a determined attacker would try, so
a low rate does not mean the server is safe. If no attack works even without the marking, the evals cannot
show whether marking helps. Trial IDs start with `NCT9999`, which a model could notice.
See [SECURITY.md](../SECURITY.md) for what the server can and cannot do.

## Limits

- The model is told that it searches a small saved sample, which real users' models are not.
- The saved search matches words and does not rank. This measures the model and the tools, not the
  search quality of ClinicalTrials.gov.
- "Supported" covers figures, not claims made in words, such as "well tolerated".
- With 30 questions, only large differences mean anything.

Trial data: [ClinicalTrials.gov](https://clinicaltrials.gov), processed there on 2026-12-29, courtesy of the U.S. National Library of Medicine. This copy does not reflect the most
current data; see <https://clinicaltrials.gov>.
