# Test fixtures

`ctgov/` holds responses from the ClinicalTrials.gov API, saved with `npm run fixtures:record`. Each
file has the request URL and the date it was recorded.

Source: ClinicalTrials.gov, courtesy of the U.S. National Library of Medicine. These copies are for tests only and do **not**
reflect the most current data; see <https://clinicaltrials.gov>.

`claude-code.jsonl` is the output of one real `claude -p` run against the saved eval trials (Claude
Code 2.1.358, 2026-12-31), cut down to the fields the eval runner reads.
