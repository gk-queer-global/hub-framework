# AI coding-agent evaluation report

Score: pass@1 = resolved attempts / graded attempts (Chen et al. 2021). Resolved = builds, every hidden FAIL_TO_PASS case passes, every original PASS_TO_PASS case passes and the stack's own tests pass (SWE-bench, Jimenez et al. 2024). The code-quality judge score is reported separately.

## Per task

| Task | Stack | Attempts | Resolved | pass@1 | FAIL_TO_PASS | PASS_TO_PASS | Own tests | Solver tokens | Tool calls | Wall time (s) |
| --- | --- | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| add-endpoint | a | 1 | 1 | 1.00 | 1/1 | 1/1 | 1/1 | 235846 | 27 | 221 |
| add-endpoint | b | 1 | 1 | 1.00 | 1/1 | 1/1 | 1/1 | 296758 | 35 | 421 |
| add-field | a | 1 | 1 | 1.00 | 1/1 | 1/1 | 1/1 | 245286 | 35 | 268 |
| add-field | b | 1 | 1 | 1.00 | 1/1 | 1/1 | 1/1 | 243702 | 27 | 220 |
| add-filter | a | 1 | 1 | 1.00 | 1/1 | 1/1 | 1/1 | 219885 | 32 | 223 |
| add-filter | b | 1 | 1 | 1.00 | 1/1 | 1/1 | 1/1 | 265911 | 37 | 401 |
| fix-bug | a | 1 | 1 | 1.00 | 1/1 | 1/1 | 1/1 | 198363 | 15 | 91 |
| fix-bug | b | 1 | 1 | 1.00 | 1/1 | 1/1 | 1/1 | 199781 | 17 | 150 |
| tighten-validation | a | 1 | 1 | 1.00 | 1/1 | 1/1 | 1/1 | 229147 | 31 | 227 |
| tighten-validation | b | 1 | 1 | 1.00 | 1/1 | 1/1 | 1/1 | 263306 | 29 | 295 |

## Per stack

pass@1 here is the mean of the per-task pass@1 over tasks with at least one attempt.

| Stack | Tasks attempted | Attempts | Resolved | Mean pass@1 | Solver tokens | Tool calls | Wall time (s) |
| --- | --: | --: | --: | --: | --: | --: | --: |
| a | 5 | 5 | 5 | 1.00 | 1128527 | 140 | 1030 |
| b | 5 | 5 | 5 | 1.00 | 1269458 | 145 | 1487 |
