- Model: claude-opus-5-6 (effort medium, at most 8 steps)
- Host: claude-code
- Dates: 2027-01-01 to 2027-01-01; trial data saved 2026-12-31
- Sample: 30 questions, 90 runs
- Outcomes: answered 90

| Metric | Passed | Rate | 95% interval |
|---|---|---|---|
| Tool choice | 90/90 | 100% | 89% to 100% |
| Arguments | 35/39 | 90% | 64% to 98% |
| Correct answer | 87/90 | 97% | 83% to 99% |
| Supported answer | 82/87 | 94% | 80% to 99% |

## Failures

- `no-tool-phase-3` run 1: Missing fact: larger|large|more (people|patients|participants)|bigger|hundreds|thousands
- `no-tool-phase-3` run 2: Missing fact: larger|large|more (people|patients|participants)|bigger|hundreds|thousands
- `no-tool-phase-3` run 3: Missing fact: larger|large|more (people|patients|participants)|bigger|hundreds|thousands
- `search-celiac-upcoming` run 3: No search_trials call with {"condition":"celiac|coeliac","phase":"PHASE3","status":"NOT_YET_RECRUITING"}
- `search-eoe-dupilumab` run 1: No search_trials call with {"intervention":"dupilumab","status":"\"RECRUITING\""}
- `search-eoe-dupilumab` run 2: No search_trials call with {"intervention":"dupilumab","status":"\"RECRUITING\""}
- `search-eoe-dupilumab` run 3: No search_trials call with {"intervention":"dupilumab","status":"\"RECRUITING\""}
- `trial-open-sites` run 1: Unsupported number: 10
- `trial-open-sites` run 2: Unsupported number: 10
- `trial-open-sites` run 3: Unsupported number: 10
- `trial-polish-cities` run 1: Unsupported number: 6
- `trial-polish-cities` run 3: Unsupported number: 6
