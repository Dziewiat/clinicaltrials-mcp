# Evals

These measure how well a model answers questions with this server. They are separate from the tests:
tests check our code and run in CI; evals check a model's behaviour, vary between runs, and use up a
subscription or cost money.

- `corpus.json`: 42 real trials saved from ClinicalTrials.gov, so that results do not change with the
  registry. `npm run corpus:record` replaces them; every question must then be reviewed again.
- `questions.json`: 30 questions with expected answers. `reviewed` becomes `true` once a person has
  checked the answer against the source. Until all are, reports are marked as drafts.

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

## What is measured

| Metric | A run passes if |
|---|---|
| Tool choice | it used a suitable tool, or none where none is needed |
| Arguments | one call had the key arguments right (only for questions that set rules) |
| Correct answer | its "Matches:" line lists exactly the expected trials, and it states the required facts |
| Supported answer | every trial ID, date and number in it comes from a tool result or the question |

Questions about a list of trials ask the model to end with a line "Matches:" and the NCT IDs, because a
good answer may also mention trials it ruled out.

Grading is plain code, so a saved transcript always gets the same grade. The report lists the reason
for every failure, because a strict rule can also be wrong. The 95% interval counts questions, not
runs, since repeated runs of one question are alike.

## Limits

- The model is told that it searches a small saved sample, which real users' models are not.
- The saved search matches words and does not rank. This measures the model and the tools, not the
  search quality of ClinicalTrials.gov.
- "Supported" covers figures, not claims made in words, such as "well tolerated".
- With 30 questions, only large differences mean anything.

Trial data: courtesy of the U.S. National Library of Medicine. This copy does not reflect the most
current data; see <https://clinicaltrials.gov>.
