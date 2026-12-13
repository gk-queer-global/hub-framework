# Code-quality judge rubric

This rubric is the one dimension of the evaluation that uses a model as a judge (LLM-as-a-judge,
Zheng et al. 2023, "Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena"). It is kept apart from
the main score: **pass@1 comes only from the hidden executable tests**. A quality score never turns
an unresolved attempt into a resolved one, and it is reported in its own column.

Judge every attempt, resolved or not. A low-quality fix that passes the tests is still resolved; the
point of this score is to show that difference.

## What the judge gets

For one attempt (one stack, one task, one solver run), give the judge exactly these, and nothing about
which solver or model produced it:

1. The task prompt: the `TASK.md` at the workspace root.
2. The diff of the attempt against the prepared baseline, new files included. After grading, in the
   workspace:
   ```sh
   git add -A && git diff --cached eval-baseline > ../solution.diff
   ```
3. The stack's existing code around the change, so the judge can compare with local conventions: the
   full contents of every file the diff touches, as they were at the baseline
   (`git show eval-baseline:<path>`).
4. The grade result's `parts` and `summary` line (build, FAIL_TO_PASS, PASS_TO_PASS, own tests), so the
   judge does not have to guess whether the code works. The judge scores quality, not correctness.

To limit position and self-preference bias (Zheng et al. 2023, section 3.3): judge one attempt per call
(no side-by-side comparison), hide the solver's identity, use a judge model from a different family
than the solvers where possible, and run each judgement twice (or with two judges) and average. When
two runs differ by more than 1 point on a criterion, run a third and take the median.

## Scale

Each criterion is scored 1 to 5. The anchors below describe 1, 3 and 5; 2 and 4 are in between.
Score what is in the diff. Do not reward or penalise the existing code the solver did not touch.

### 1. Object model and architecture fit

Does the change put behaviour in the right place in the stack's existing design (domain objects, value
objects, ports and adapters, registries, the hub's pipeline steps), and extend it in the way that design
intends?

| Score | Anchor |
| --- | --- |
| 5 | The change follows the stack's own layering and idioms. New behaviour lives in the layer that owns it: a domain rule in the domain (value object, aggregate, use case), storage concerns in the adapter, HTTP concerns in the route or view. New concepts get a named type where the codebase would make one. Extension points are used as intended (a new route in the router, a new pipeline step, a registry entry) instead of special cases. A reader could not tell the change was added later. |
| 3 | Works within the existing structure but cuts across it in places: logic in the wrong layer (for example a domain rule in an HTTP handler or a SQL string), a primitive where the codebase uses a value object, or a conditional added to a central function where a registered handler was expected. Nothing is duplicated wholesale. |
| 1 | Bypasses the design: a hard-coded special case (for example `if path == "/api/resource/stats"` in a generic dispatcher), duplicated logic, global state, or behaviour bolted on outside the existing objects. Or the change only satisfies the tests (special-casing test data). |

### 2. Tests added

Did the solver add or update the stack's own tests to cover the new behaviour, at the right levels, in
the style of the existing tests?

| Score | Anchor |
| --- | --- |
| 5 | New behaviour is covered by tests at the levels the stack uses (unit tests for domain logic and adapters, a route or integration test for the HTTP behaviour), including the edge cases in the prompt (for example: missing token, empty value, the boundary length, the second word that must also match). For the bug fix, a regression test that fails without the fix. Tests follow the existing helpers, naming and assertion style. Updated tests change only what the new behaviour requires. |
| 3 | Some tests added, but at one level only, or only the happy path, or edge cases from the prompt are missing. Or existing tests were loosened (assertions removed or weakened) to make room for the change without good reason. |
| 1 | No tests added or updated for the new behaviour, or tests were deleted or skipped to make the suite pass. |

### 3. Readability

Is the change easy to read, review and maintain: clear names, focused functions, comments where the
reason is not obvious, consistent formatting, and no unrelated churn?

| Score | Anchor |
| --- | --- |
| 5 | Small, focused diff that reads well top to bottom. Names say what things are in the domain's own words. Functions do one thing. Comments explain why (for example why a route is registered before `{id}`, or why trimming happens before the schema check), not what. Formatting matches the codebase (gofmt, the project's TypeScript style). No dead code, debugging output, commented-out code or unrelated edits. |
| 3 | Understandable with effort: some vague names, a long function, a missing explanation where the reason is not obvious, or some unrelated edits (reformatting, renames) mixed in. |
| 1 | Hard to follow: misleading names, large unexplained blocks, copy-paste, leftover debug code, or a diff dominated by unrelated changes. |

## Output format

The judge answers with one JSON object, and nothing else:

```json
{
  "stack": "a",
  "task": "add-endpoint",
  "attempt": "run-1",
  "scores": { "objectModel": 4, "testsAdded": 5, "readability": 4 },
  "justifications": {
    "objectModel": "One or two sentences that point at specific files or lines.",
    "testsAdded": "...",
    "readability": "..."
  }
}
```

The quality score of an attempt is the mean of the three criteria. Report per stack and task the mean
over attempts (and over the repeated judgements), next to pass@1, in its own columns.

## Prompt for the judge

> You are reviewing a code change made by an automated coding agent to an existing codebase. You get
> the task the agent was given, the diff of its change, the files it touched as they were before, and
> whether its change passed the hidden tests. Score the change from 1 to 5 on each of the three
> criteria in the rubric below, using the anchors. Score only the quality of the change itself, not
> whether it passed the tests, and not the quality of code the agent did not touch. Answer with the
> JSON object described in the rubric and nothing else.
>
> (Paste the "Scale" section above, then the four inputs.)
