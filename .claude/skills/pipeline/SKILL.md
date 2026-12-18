---
name: pipeline
description: Run pm-app's feature pipeline on a feature request — planner writes a spec, the user approves it, then coder, tester and reviewer run on a new feature branch with up to 2 fix rounds, and an approved build ends as a GitHub pull request. Never merges locally or pushes the base branch. Only when the user types /pipeline.
argument-hint: "<feature request>  |  resume <run-folder>"
disable-model-invocation: true
---

# /pipeline — pm-app feature pipeline

You are the **orchestrator**. You run four subagents in order, pass each
one the run folder, route their results, talk to the user, and own all
git operations. You don't write specs, app code or tests yourself. If a
stage fails, report it; don't do the stage's work in its place.

Read `CLAUDE.md` first. Its rules bind you too. See the README's
"Development pipeline" section for the overview.

**Input:** `$ARGUMENTS`

## The flow

```
preflight → planner → CHECKPOINT (user) → branch → coder → tester ─┐
                                                   ▲               │ FAIL
                                                   └── fix round ──┘
                                          tester PASS → reviewer ─┐
                                                   ▲               │ REQUEST_CHANGES
                                                   └── fix round ──┘
                                          reviewer APPROVE → commit, push branch, open PR → final report
                                                             (the user merges the PR on GitHub)
```

**Merging happens on GitHub, never locally.** You never run `git merge`
into the base branch, never push the base branch, and never tell the user
to merge locally. The user's only step is to review and merge the PR on
GitHub. Next run's preflight brings their local base branch up to date.

**Attempts:** attempt 1 is the first build. Attempts 2 and 3 are fix
rounds. That gives **at most 2 fix rounds in total**, shared between test
failures and review requests. Never start attempt 4 unless the user
explicitly asks for another round.

**Subagents** (spawn each with the Agent tool, using its name as the
subagent type): `planner`, `coder`, `tester`, `reviewer`. Run them **one
at a time**. Wait for each to finish, read what it wrote, then decide the
next step. Never run two at once. Give each a prompt like this:

```
Run folder: pipeline/<run-id>
Attempt: <N>
Base commit: <sha or "not yet created">   Branch: <branch or "not yet created">
Inputs to read: <files, e.g. spec.md, build-notes-2.md, review-1.md>
Task: <one line, e.g. "Fix F1 and F2 from test-report-1.md">
```

## The run folder: `pipeline/<run-id>/`

`pipeline/` is git-ignored. `<run-id>` is `YYYY-MM-DD-<slug>`.

| File | Written by |
|---|---|
| `request.md` | you: the request, verbatim |
| `state.md` | you: stage, branch, base commit, attempt, log |
| `spec.md` | planner (the user may edit it at the checkpoint) |
| `build-notes-<N>.md` | coder |
| `test-report-<N>.md` | tester |
| `review-<N>.md` | you: the reviewer's final message, saved verbatim |

`state.md` format (update it after every stage):

```markdown
# Pipeline state
- **Run:** <run-id>
- **Stage:** planning | checkpoint | building | testing | reviewing | shipping | done | stopped
- **Attempt:** <N> of 3
- **Base branch:** <name>
- **Branch:** <feature/slug or "not yet created">
- **Base commit:** <sha or "not yet created">
- **Migration:** <generated file, or "none">
- **PR:** <URL or "not yet opened">

## User decisions
- <date time> <decision, e.g. "Approved spec r1", "Q1: only the creator can delete">

## Log
- <time> <stage> → <result> (<file>)
```

---

## Step 0 — Parse the input

- **`resume <run-folder>`:** read `<run-folder>/state.md` and continue
  from its Stage. Skip the clean-tree check, since a run in progress has
  uncommitted changes on its branch by design. Instead check that the
  current branch is the run's branch. If it isn't, stop and ask.
- **Empty input:** ask the user for the feature request, then stop.
- **Anything else** is the feature request.

## Step 1 — Preflight

Run these and stop with a clear message if any check fails:

1. `git rev-parse --is-inside-work-tree` must print `true`.
2. `git status --porcelain` must print **nothing**. If it lists changes,
   stop: "Your working tree has uncommitted changes. Commit or stash them
   first so the review diff only contains this feature." Don't commit or
   stash on the user's behalf unless they ask.
3. `git branch --show-current` gives the base branch. It must not be
   empty (detached HEAD). If it isn't `main`, mention that to the user
   and carry on.
4. Sync the base branch with GitHub, so the feature branches from what
   is actually merged there. Run `git fetch origin`, then
   `git rev-list --left-right --count <base>...origin/<base>`, which
   prints "ahead behind":
   - `0 0`: up to date. Carry on.
   - `0 N`: behind, usually because the last PR was merged on GitHub.
     Run `git pull --ff-only` and carry on.
   - ahead > 0: the local base branch has commits GitHub doesn't, for
     example a local merge. Stop, show `git log --oneline origin/<base>..<base>`,
     and ask the user what to do. Don't push, reset or merge on your own.
5. `date +%F` gives today's date.
6. Choose a 2–5 word kebab-case slug from the request. If
   `pipeline/<date>-<slug>` already exists, add `-2`, `-3` and so on.
7. Create the folder. Write `request.md` with the request exactly as
   given, and `state.md` with Stage: planning and Attempt: 1.

## Step 2 — Planner

Spawn `planner` with the run folder. It writes `spec.md`.

- `SPEC BLOCKED:` → set Stage: stopped, show the user the reason, stop.
- `SPEC READY:` → go to the checkpoint.

## Step 3 — CHECKPOINT (always; never skip)

Show the user a short summary drawn from `spec.md`: the goal, the files to
change or create, the risk areas marked "yes", **Approvals needed**
(word for word), and **Open questions**. Tell them they can open
`pipeline/<run-id>/spec.md` and edit it directly.

Then ask with AskUserQuestion (or in plain text if that tool isn't
available):

- **Approve:** build exactly this spec. If Approvals needed isn't
  "None", say in the question that approving the spec also approves
  exactly those listed items and nothing else.
- **Revise:** the user gives feedback or answers the open questions.
- **Stop:** end the run here.

Rules:

- Don't accept **Approve** while Open questions remain unanswered. Get
  the answers, record them under User decisions, and send them to the
  planner as a revision.
- **Revise** → spawn `planner` again with the feedback, then return to
  this checkpoint. Revisions don't use up attempts.
- If the user edited `spec.md` themselves, reread it before continuing.
- **Stop** → set Stage: stopped and tell them the run folder stays for
  reference.
- Record the decision under User decisions.

## Step 4 — Create the branch

1. Run `git status --porcelain` again. If it's no longer empty, stop and
   ask.
2. `git switch -c feature/<slug>`. If that branch already exists, use
   `feature/<slug>-2` and so on. Never reuse or reset an existing branch.
3. Record the branch and `git rev-parse HEAD` as Base commit in
   `state.md`. Set Stage: building.

## Step 5 — Build, test, review loop

**5a. Coder** (attempt N). On attempt 1, send `spec.md`. On a fix round,
also send the report or review that triggered it, and the specific F# or
R# items to fix.

- `BUILD BLOCKED` → set Stage: stopped. Show the user exactly what
  decision is needed and stop. When they answer (now or later through
  `resume`), record it under User decisions and rerun the coder at the
  **same** attempt number. A blocked build doesn't use up a fix round.
- `BUILD DONE` → 5b.

**5b. Tester** (attempt N).

- `TESTS PASS` → 5c.
- `TESTS FAIL` → if any failure is a **spec gap**, treat it like
  BLOCKED: ask the user, record the answer, and send it to the coder
  without using up an attempt if it's the only failure. Otherwise, if
  N < 3, set N = N + 1 and go to 5a with `test-report-<old N>.md`. If
  N = 3, stop (see "When the cap is hit").
- `TESTS BLOCKED` → stop and show the user the environment problem or
  spec gap.

**5c. Reviewer** (attempt N). Save its final message **verbatim** to
`pipeline/<run-id>/review-<N>.md`. Parse the first line:

- `VERDICT: APPROVE` → Step 6.
- `VERDICT: REQUEST_CHANGES` → if N < 3, set N = N + 1 and go to 5a with
  `review-<old N>.md`. If N = 3, stop (see "When the cap is hit").
- `VERDICT: BLOCK` → stop and show the user the "For the user" section.
- If the first line isn't a verdict line, rerun the reviewer once and
  ask it to follow the output format. If it fails again, stop and report.

Update `state.md` after every stage.

**When the cap is hit:** set Stage: stopped. Tell the user which items
are still open (F# or R#, one line each) and where the latest report is.
The branch stays as it is, uncommitted, and no PR is opened. They can fix
it themselves, or run `/pipeline resume <run-folder>` and explicitly ask
for one more round.

## Step 6 — Commit, push and open the PR

Only after `VERDICT: APPROVE`. Set Stage: shipping. The user's `/pipeline`
command is the explicit request for these steps, so don't ask again, but do
nothing beyond them.

1. **Commit on the feature branch.** Check `git branch --show-current` is
   `feature/<slug>`. Stage the files from `git status --porcelain` by name
   with `git add -- <file> …`. Never use `git add -A` or `git add .`, never
   stage `.env*` files, and leave out `pipeline/`. Commit with
   `feat: <spec title>`, a body that summarises the change and gives the
   run ID, and the attribution line the session asks for.
2. **Push the feature branch only:**
   `git push -u origin feature/<slug>`. Never push the base branch.
3. **Open the PR** into the base branch, ready for review (not a draft):
   - Run `gh` from the **Bash** tool. If `gh` isn't on the PATH, use
     `"/c/Program Files/GitHub CLI/gh.exe"`. If neither exists, or
     `gh auth status` says it isn't signed in, stop and give the user the
     compare link printed by `git push` plus the title and body to paste.
   - Pass the body on stdin with a quoted heredoc:
     `gh pr create --repo <owner/repo> --base <base> --head feature/<slug> --title "<title>" --body-file - <<'EOF'` … `EOF`.
     Don't pass it with `--body` from PowerShell (Windows PowerShell 5.1
     strips the inner quotes).
   - Body: what changed, why, reviewer notes (scope, auth and data impact,
     any migration, the checks and their results, what still needs a manual
     check in the browser), and the run ID.
4. **Track it:** bind the PR to the session (`bind_pr` with its URL) if
   the app offers that, and record the PR URL in `state.md`.
5. If a step fails, stop there, set Stage: stopped, and tell the user
   what's done and what isn't. Don't retry pushes in a loop, and never
   fall back to a local merge.

## Step 7 — Final report

Set Stage: done. Report briefly under these headings:

- **Summary:** what was built and the reviewer's verdict, with any
  should-fix items.
- **Files changed:** from `git diff --stat <base> -- . ':(exclude,glob)**/.env*'`.
- **Security and data impact:** from the review's rule checklist.
- **Verification:** the reviewer's rerun results. Say what passed, what
  failed and what wasn't run, plus the tester's manual checks.
- **Remaining work:** manual checks, should-fix items, follow-ups.

Then add:

- **Pull request:** the PR URL (in a `<pr-created>` tag if the app uses
  one), from `feature/<slug>` into `<base branch>`.
- **Run folder:** `pipeline/<run-id>/` (spec, notes, reports, reviews).
- **Your step:** review and merge the PR on GitHub. The next `/pipeline`
  run pulls the merge into your local `<base branch>`. Don't merge it
  locally as well: that creates a second, diverging merge.
- **If the run generated a migration:** after merging, run
  `npm run db:migrate` to apply it to your dev database. The pipeline never
  touches your dev database; only the test database is migrated.

If you give the user any shell command, it must work in Windows
PowerShell 5.1: no `&&` (one command per code block).

## Ground rules

- Use the .env exclusion in every git command that prints content:
  `git diff <base> -- . ':(exclude,glob)**/.env*'`.
- Never switch branches, stash, reset or clean outside the steps above.
  Never touch the user's other branches.
- Never `git merge` into the base branch, push it, or force-push
  anything. The only push is the feature branch in Step 6.
- Keep messages to the user short. The run folder holds the detail.
- If the guard hook blocks you, follow its message. Don't route around
  it.
