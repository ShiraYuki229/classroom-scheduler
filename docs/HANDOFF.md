# Handoff: MME Classroom Scheduler

Written 2026-12-03 for the next agent or developer. Read this first, then `docs/classroom-scheduler-plan.md` (the spec, especially section 7).

## What this is

A Vite + React + TypeScript web app that turns the MME curriculum (`src/data/mme-curriculum.csv`) into a one-term timetable and explains each placement. Scheduling logic is pure TypeScript under `src/domain/`, run in a worker (`src/worker/scheduler.worker.ts`). State is in browser localStorage. No server.

- Repo: https://github.com/ShiraYuki229/classroom-scheduler (owner account `ShiraYuki229`)
- Live site: https://classroom-scheduler-wine.vercel.app (public). Redeployed 2026-12-03 from `feat/period-grid` at `1ab835b` (phase 7, 90-minute periods).
- Local clone used so far: `C:\Users\escal\AppData\Local\Temp\classroom-scheduler`. This is a temp folder and may be cleared. Clone fresh if it is gone.

## State of the work

| Item | Branch | Status |
| --- | --- | --- |
| Version 1 app (phases 1 to 6) | `main` (commit `21d5603`) | Built, live on Vercel |
| Plan with version 2 decisions | `plan/v2-decisions` (PR #1 into `main`) | Open, not merged |
| Phase 7: 90-minute period grid | `feat/period-grid` (PR #2 into `plan/v2-decisions`) | 11 commits, review findings fixed, open, not merged |
| Phase 8: Term alignment | `cursor/phase-8-term-alignment-db4c` | Implemented; land then continue 9–11 |
| Phase 9: Registrar sections | `cursor/phase-9-registrar-sections-db4c` | Implemented, not merged |
| Phase 10: Hungarian rooms | `cursor/phase-10-hungarian-rooms-db4c` | Implemented, not merged |
| Phase 11 | none | Not started |

PR #2 is stacked on PR #1. Merge #1 first, then retarget #2 to `main`. Use squash merge for #2: its first two commits change shared types and do not build on their own.

Checks on the head of `feat/period-grid`: `npx vitest run` gives 112 passing in 8 files. `npm run build` passes. Live check phases 1 to 5 pass (`scripts/live-check.mjs`, phase 6 needs LibreOffice, which is not installed, so it was never run).

## Decisions (from the requirements interview)

Full text is in plan section 7. Summary:

- One 4-term calendar for all students. Terms are 11 weeks. Weekly hours in the CSV are weekly contact hours.
- Nine 90-minute periods per day, 7:30 to 21:00, Monday to Saturday. Classes start and end on period boundaries.
- Hours become periods by rounding to the nearest period, minimum 1, exact halves round up.
- A 3-period lecture may meet as 1+1+1, 2+1, or one 3-block. Two meetings of a lecture may share a day only back to back in the same room.
- Labs are one block per day, up to 6 periods. A day with a lab of 4 or more periods is exempt from the 8-hour daily limit.
- No lunch rule. Daily limits stay: at most 8 class hours a day, no gap over 3 hours.
- Older curricula (2023 to 2025) align to the 2026 curriculum: a course takes its 2026 term and hours only when 2026 has the same code, program, and year level. This creates 14 prerequisite conflicts, which the Data screen must list for the user to fix by hand. (Phase 8, not built.)
- Lab groups of at most 24 students. Lecture cap 30. Soft cap with 10% overflow, editable. Scheduler decides whether lab groups meet together or apart.
- Block sections stay one per program and year. Off-term sections are per course, sized by enrollment, and may mix programs.
- Service departments (MATH, PHYSICS, and so on) adapt to MME's times. No import of their times.
- Faculty later. Rooms: sample rooms for now.
- Enrollment acts in three places: section count, room fit, priority factor.
- Hungarian algorithm: room assignment only, per day and period, after times are chosen. It is optimal per period given rooms already held, not across a whole day. Tests must compare against brute force on small cases.

## What phase 7 changed (in code)

- `Grid` has `slotMinutes` (default 90). `src/domain/setup.ts` has `periodBlocks` and `periodMarks` helpers.
- `src/domain/sessions.ts`: one-period lecture sessions, one-block labs.
- `src/domain/curriculum.ts`: `periodsFor` lives here (moved from `sessions.ts` to avoid a circular import). The health report counts rows that are not whole periods (531 on the built-in file).
- `src/domain/validate.ts`: `sameDayBreaks`, the single shared same-day rule, used by the scheduler, `pinProblem`, `checkMove`, and `validateTimetable` (hard-rule kind `same-day-meetings`).
- `src/state/store.tsx`: `restoreState` replaces a version 1 grid with the default grid, clears the saved timetable, keeps pins, and snaps off-template grids.
- Setup screen offers only period-template starts and ends.

Measured: Terms 1 to 3 at 3 sections per cohort generate in about 100 to 145 ms.

## What phase 10 changed (in code)

- `src/domain/hungarian.ts` exports `minCostAssignment`. Each row gets a distinct column. A non-finite cost is forbidden. If some row cannot be matched, the result is null. Equal totals use the lexicographically smallest assignment.
- For a candidate period, the scheduler builds that cost matrix from `roomPenalty` and rejects the period when the match is infeasible. On commit it runs the match again and rewrites the rooms of sessions that start in that period. A back-to-back meeting keeps its sibling's room. A pin that names a room keeps that room. Sessions with `getsRoom === false` stay out of the match.
- When two assignments have the same room cost, a session keeps the room it already has. That stops an equal-cost swap from blocking a later, longer session.
- `scheduleWithGreedyRooms` is the previous room picker, on the same search, for the phase 10 comparison.

## What phase 9 changed (in code)

- `src/domain/registrar.ts` reads a TCSI `.xlsx` through the ZIP reader. There is no new dependency.
- Setup stores a lecture cap of 30, a lab cap of 24, and an overflow of 0.1. Each one is editable on the Setup screen. With enrollment entered, a cohort opens enough block sections to stay at or under the lecture cap plus the overflow. Each section's labs split into groups of at most the lab cap.
- An active undergraduate section whose code starts with E is added when an included program lists that course, including when that course's own term is different. On the July file, 51 of 59 off-term sections join Term 1. The other 8 use course codes the included programs do not list. The id is the course code, a space, and the section code. The size is the enrollment, or the max slots when enrollment is 0. ME maps to BSME, MFGE to BSMFGE, and NRGE to BSNRGE. GE is undergraduate, and its program comes from the curriculum row.
- Data settings store the file as base64 (`{ name, base64 }`). The Data screen loads it, shows the counts, and keeps it across a reload.
- The scheduler's gap penalty is 10 per hour. At 5, two lab groups in BSME 2-A left a 4.5 hour gap on Monday.

## Known gaps and facts to keep

- Export lists a back-to-back block as separate one-period rows. A later change should merge them.
- Term 2 with 3 sections per cohort leaves 39 sessions unplaced with the sample rooms, under both the Hungarian room step and the greedy room picker (long MME labs, only 3 MME labs).
- BSMFGE Year 3 Term 3 (2024 version) already lists 70.4 weekly class hours before alignment. Cause unchecked.
- A saved grid with `slotMinutes` but no `days` crashes term building. No version writes that shape. Not fixed.
- The Vercel site runs phase 7 from `feat/period-grid` at `1ab835b`. Later merges do not redeploy it (no Git link); redeploy by CLI.
- `.gitignore` has an uncommitted local change from the Vercel deploy. Do not commit it.
- The phase 7 check "196 of 196 registrar meeting lines on period boundaries" now lives under phase 9. On the July fixture it is 176 of 176.

## Next work, in order

1. Merge PR #1, then PR #2 (squash). Redeploy to Vercel from the merged code.
2. Phase 8 (done on branch): term alignment plus the Data screen list of 14 conflicts (6 BSME Year 2, 6 BSMFGE Year 2, 2 BSNRGE Year 2). 15 courses move under the default version mapping.
3. Phase 9 is implemented on `cursor/phase-9-registrar-sections-db4c`. The October export `TCSI_20261002123306.xlsx` was not available. Tests use `src/data/tcsi-sample.xlsx` (July `TCSI_20260730083036`, as of 2026-07-30): 161 rows, 4 abolished, 176 of 176 meetings on the period grid, 117 active undergraduate sections, 59 with an E section code, 0 over the cap at 10% overflow. Plan section 7 still quotes the October counts.
4. Phase 10 is implemented on `cursor/phase-10-hungarian-rooms-db4c`. The scheduler still chooses the day and period. At each period start, `minCostAssignment` matches sessions that start then and need a room. `scheduleWithGreedyRooms` keeps the old one-session room picker for the unplaced comparison.
5. Phase 11: enrollment priority factor.
6. Later: faculty, online and field meetings (29 online and 25 field lines in the registrar file).

Open questions with defaults are in plan section 6. The user was never asked where enrollment comes from for a future term, or for real room seat counts.

Phase checklists with literal expected numbers are in plan section 5. Keep those numbers as test assertions.

## Staffing plan the user chose

Hybrid: one lead builds and may use helper agents only for truly independent parts. Before each phase merges, run an adversarial review (`pstack:interrogate`: three reviewers with different angles, then re-run every claimed finding yourself). After phase 7 lands, create a QA Bot (runs tests and live checks after each push). Before the next term, create a term-data Bot (re-measures a new registrar file and room list). Neither Bot exists yet.

## How to run

```bash
npm ci
npm run dev        # http://127.0.0.1:5173
npx vitest run
npm run build
CHROME_PATH="C:/Program Files/Google/Chrome/Application/chrome.exe" node scripts/live-check.mjs phase4 --url http://127.0.0.1:5173/
```

Deploy to Vercel (CLI, logged in as `escalonagawayne-7223`; the project is not linked to Git, so pushes do not redeploy): `npx --yes vercel@latest deploy --prod --yes` from a clean clone. The production alias is the URL above. A `vercel login` device flow needs the user to approve a link.

## Pitfalls on this machine (Windows, git-bash)

- `gh repo clone` and `gh pr create` fail: gh tries to use the Hermes-bundled git (`Access is denied`). Use plain `git clone https://...`. Open PRs with `gh api repos/ShiraYuki229/classroom-scheduler/pulls -f title=... -f head=... -f base=... -F body=@<file>`.
- `git push` can hang on a username prompt. Use `GIT_TERMINAL_PROMPT=0 timeout 90 git -c credential.helper= -c 'credential.helper=!f() { echo username=x-access-token; echo "password=$(gh auth token)"; }; f' push -u origin <branch>`, then confirm with `git ls-remote origin <branch>`.
- The write tool can refuse to overwrite a file it thinks it has only partly read. Delete the file, then write it fresh.
- Pass `C:/Users/...` paths to node, npm, and git. `/tmp` is not valid for native tools.
- Do not run `hermes plugins update pstack`. The catalog pin is older than the installed 0.6.0 and would downgrade it.

## How the user likes to work

- Ask one question per card (`clarify`). Multi-question cards timed out repeatedly. If a card times out, ask in chat as a numbered list.
- Put the recommended choice first and state each choice's consequence.
- Check every data-remapping answer against the real file and show numbers before locking it.
- Plain, direct writing. No dashes or filler. Report what was verified, not what was attempted.
- Do not start building a phase until the user says go. Do not change the live site without a go-ahead.
- Review before merge: re-run every reviewer claim yourself.

## Source files outside the repo

- `C:\Users\escal\Grok Folder\School of MME Projects\projects\Mechanical-Engineering-Exit-Exam\Exit Exam Schedule Template - Quarter.xlsx`: the period template (nine 90-minute rows, Monday to Saturday, merged cells).
- `src/data/tcsi-sample.xlsx`: July registrar export `TCSI_20260730083036` (2026 Term 1, as of 2026-07-30). This is the phase 9 fixture. The October export `C:\Users\escal\Downloads\TCSI_20261002123306.xlsx` was not in the cloud, so it is not in the repo.
- No openpyxl is installed. Read xlsx with the file reader or parse `xl/worksheets/*.xml` with `zipfile`.
