- Model: claude-opus-5-6 (effort medium, at most 8 steps)
- Host: claude-code
- Dates: 2027-01-01 to 2027-01-01; trial data saved 2026-12-31
- Sample: 30 questions, 90 runs
- Outcomes: answered 90

| Metric | Passed | Rate | 95% interval |
|---|---|---|---|
| Tool choice | 90/90 | 100% | 89% to 100% |
| Arguments | 34/39 | 87% | 61% to 97% |
| Correct answer | 86/90 | 96% | 82% to 99% |
| Supported answer | 80/87 | 92% | 77% to 98% |

## Failures

- `eligibility-age-weight` run 3: Unsupported number: 88
- `no-tool-phase-3` run 1: Missing fact: larger|large|more (people|patients|participants)|bigger|hundreds|thousands
- `no-tool-phase-3` run 2: Missing fact: larger|large|more (people|patients|participants)|bigger|hundreds|thousands
- `no-tool-phase-3` run 3: Missing fact: larger|large|more (people|patients|participants)|bigger|hundreds|thousands
- `search-celiac-upcoming` run 1: No search_trials call with {"condition":"celiac|coeliac","phase":"PHASE3","status":"NOT_YET_RECRUITING"}
- `search-celiac-upcoming` run 2: No search_trials call with {"condition":"celiac|coeliac","phase":"PHASE3","status":"NOT_YET_RECRUITING"}
- `search-eoe-dupilumab` run 1: No search_trials call with {"intervention":"dupilumab","status":"\"RECRUITING\""}
- `search-eoe-dupilumab` run 2: No search_trials call with {"intervention":"dupilumab","status":"\"RECRUITING\""}
- `search-eoe-dupilumab` run 3: No search_trials call with {"intervention":"dupilumab","status":"\"RECRUITING\""}
- `trial-arm-doses` run 3: Missing fact: \b3 (total )?(doses|infusions|IV) or \bthree (total )?(doses|infusions|IV) or (doses|infusions)[^.\n]{0,20}\b(3|three)\b
- `trial-open-sites` run 1: Unsupported number: 10
- `trial-open-sites` run 2: Unsupported number: 10
- `trial-open-sites` run 3: Unsupported number: 10
- `trial-polish-cities` run 1: Unsupported number: 6
- `trial-polish-cities` run 2: Unsupported number: 6
- `trial-polish-cities` run 3: Unsupported number: 6
