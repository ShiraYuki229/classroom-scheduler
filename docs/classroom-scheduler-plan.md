---
cursor:
  subagentId: "bc-9a66f2bd-795e-5867-989d-da36bcd13504"
---

# MME Classroom Scheduler: plan

**Goal.** A webpage that turns the MME curriculum into a term timetable (which section meets where and when) and shows, in plain numbers, why each course got the slot it did. The priority rules are visible and adjustable.

**Status.** Plan only. Nothing is built yet. The open questions at the end come with recommended defaults, so building can start without waiting on them.

## 1. What the curriculum file contains

Each row is **one course in one program's curriculum version, at a year level and term**. For example: "BSME, 2025 version, Year 2, Term 1, MATH177 Calculus 2, 3.5 lecture hours, 0 lab hours." The file has 1,252 rows covering 592 distinct course codes.

- **Programs.** BSME (415 rows), BSNRGE (393), BSMFGE (378), plus three graduate programs: MSME, MSME-O, and DME (66 rows together).
- **Curriculum versions 2023 to 2026.** Each is a complete four-year plan for the three BS programs. The natural reading is that in AY 2026–27, Year 1 students follow the 2026 version, Year 2 the 2025 version, and so on. The scheduler uses this mapping by default, and you can change it.
- **Hours look like weekly contact hours** (an inference from the numbers). A 3-unit lecture is 4.5 hours a week in the 2026 version and 3.5 in the 2025 version, which fits a 10-week term and a 13-week term respectively. The 2026 version has four terms a year, while 2024 and 2025 have three.
- **Course types.** 852 rows are lecture-only, 238 lab-only, 109 have both, and 53 have no contact hours (exit exams, qualifying exams, research mentoring).
- **Shared courses.** 88 courses (general education, math, physics, chemistry) appear in all three BS programs.
- **Owning departments ("Care Taker").** MME owns about 40% of rows. The rest belong to service departments such as MATH, PHYSICS, EECE, DLA, and ATHLETICS.
- **Prerequisite chains are long.** College Algebra, Trigonometry, and Calculus 1 each unlock about 300 later courses, and the longest chain is 12 courses deep.
- **Lab rooms are the tight resource.** With one section per program and year level, Term 2 alone needs about 82 hours a week of MME engineering lab time. A room open Monday to Saturday, 7:00 to 21:00, offers 84 hours. Add a second section per cohort and the labs overflow.

### Data problems the app will handle

| Problem | How the app handles it |
| --- | --- |
| The "Paired" column is empty in every row | Pairs come from the co-requisite column and from code naming: `PHY104` and `PHY104L` are a lecture and its lab. This finds 15 pairs, 5 of them missing from the co-requisite column. |
| The same course code has different hours in different versions (138 codes) | Hours always come from the row's own version and are never merged. |
| Department name variants (`DLA - I`, `DLA  - I`, `DAL-1`, `MMES`, one blank) | An editable list of aliases, shown on the Data screen. |
| Prerequisites written as text (`2nd Year Standing`, `FOR GRADUATING STUDENTS ONLY`) | Kept as notes. They do not block scheduling. |
| References to codes that don't exist (`ME150-4`, probably `ME150P-4`; `CPE100l`) | Flagged for you to fix, with a suggested match. |
| Elective placeholders with a blank code or the code `ELECTIVES`, plus 18 elective-pool rows with no year or term | Each placeholder becomes a generic "Professional Elective" slot. You can swap in specific electives. |
| On-the-job training rows with 250 to 320 total hours, and dissertations at 15 hours | Treated as no-classroom courses and left off the timetable. |
| Hours like 3.7 or 2.34 that don't fit a clock grid | Rounded up to the next 15 minutes, with the rounding shown. |
| Spelling slips in titles ("GEOMMETRY") and stray spaces | The most common spelling is shown, and spaces are trimmed. |

The full profiling output and the script that produced it are in `/cursor/stores/bc-600b96a1-8e23-4016-8945-e51ccfaf3e6a/internal/scheduler-profiling/`.

## 2. The prioritization mechanism

### What gets scheduled

The scheduler works in **sessions**. A session is one weekly meeting of one course for one section. A 4.5-hour lecture becomes two 2¼-hour meetings on paired days (Monday and Thursday, Tuesday and Friday, or Wednesday and Saturday). A lab becomes one continuous block. A **section** is a block of students, such as "BSME 2-A," who take the same courses together.

### Fixed rules first, then scores

Some things are rules, not priorities:

1. **Pinned sessions go first and never move.** These are sessions you have fixed by hand, or service courses whose times another department has already set.
2. **A lecture and its lab are scheduled together** as one unit, so the pair is never split across a bad gap.
3. **Department ownership decides what gets a room, not what goes first.** By default, MME-owned courses get both a time and a room. Service courses (MATH, PHYSICS, and so on) get a time on the section's timetable so students have no clashes, and the owning department assigns the room. You can change which departments get rooms.

Everything else is ordered by a **priority score from 0 to 100**. The score is a weighted average of the factors below. Each factor measures one thing on a 0-to-1 scale, and each weight is a slider from 0 to 10.

| Factor | What it measures | Why it matters | Default weight |
| --- | --- | --- | --- |
| Room scarcity | Demand for this room type divided by the hours available | Labs are the bottleneck. Lab sessions placed late find no room. | 10 |
| Coupled courses | Whether the session belongs to a lecture-lab pair or a co-requisite group | A pair needs two slots that fit together, which is harder than finding one. | 7 |
| Long block | Session length compared with the longest session | A 4½-hour lab block is harder to fit than a 1½-hour lecture. | 6 |
| Graduating year | Year level, with Year 4 highest | Graduating students must not lose a required course. | 5 |
| Bottleneck course | How many later courses depend on this one | Delaying Calculus 1 delays about 300 downstream courses. | 4 |
| Many sections | How many sections need the same course | Offering a widely taken course at spread-out times helps irregular students. | 3 |
| Manual boost | Your per-course adjustment, from −5 to +5 | Local knowledge the data lacks, such as a visiting lecturer's availability. | on |

The Priorities screen lists every session in its scheduled order. Each session has a bar showing how much each factor contributed, such as "PHY104L, BSME 1-A: 87 = room scarcity 40 + coupled 25 + long block 22." Moving a slider reorders the list immediately, before anything is scheduled.

Ties are broken by fewest possible slots, then by course code. The same inputs always produce the same timetable.

### How sessions are placed

The scheduler goes down the ordered list. For each session or pair, it considers every combination of day, start time, and room that passes the **hard rules**:

- A room holds one session at a time.
- A section attends one session at a time.
- An instructor teaches one session at a time, once faculty are entered.
- The room type matches the course (a physics lab goes in a physics lab), and the room seats the whole section.
- The session fits inside the teaching day and avoids blocked times, such as a college-wide activity period.

Among the slots that pass, it picks the one that best meets the **preferences**:

- A lab sits on the same day as its lecture, or the next day.
- A course's two weekly meetings are on non-consecutive days.
- A section has at most 8 class hours a day, no gap longer than 3 hours, and a lunch break.
- A section's lectures stay in one building where possible.
- Different sections of a shared course meet at different times.

When a session fits nowhere, the scheduler tries one swap. It moves a lower-priority session somewhere else if that frees a slot. If the swap fails, the session goes on an **Unplaced** list with the reason in plain words, for example: "No physics lab is free for 4½ hours at a time when BSME 1-A is free. Add a lab, add an evening slot, or lower the priority of BSME 1-A's other labs."

## 3. Information the curriculum file doesn't have

Each item is an editable table in the app. Each starts with a sensible default and can be imported or exported as a spreadsheet (CSV).

| Missing input | Default | Notes |
| --- | --- | --- |
| Term being scheduled and academic year | Term 1, AY 2026–27 | One term at a time. |
| Which version each year level follows | Year 1 → 2026, Year 2 → 2025, Year 3 → 2024, Year 4 → 2023 | Editable per program. |
| Sections per program and year | 1 section of 40 students each | Or enter enrollment, and the app computes sections at 40 per section. |
| Rooms | A clearly labeled sample set: 10 lecture rooms (45 seats), 3 MME engineering labs, 2 computer/drafting labs, and one each of physics, chemistry, and electrical labs (30 to 40 seats) | Replace with the real room list. Each room has a type, a capacity, a building, and blocked times. |
| Room type each lab course needs | Guessed from the department and title. For example, PHYSICS courses need a physics lab, and CAD or drawing courses need a computer lab. | You review the guesses once, and the app keeps your answers. |
| Weekly time grid | Monday to Saturday, 7:00 to 21:00, in 15-minute steps | Blocked times are editable. |
| Meeting pattern | Lectures twice a week on paired days, labs once as one block | Lectures of 2 hours or less meet once. |
| Courses to leave off | Zero-hour courses, on-the-job training, dissertations, graduate programs | Graduate programs can be switched on. MSME-O may be online. |
| Faculty and teaching loads | Not in the first version | Added in a later phase. The hard rule against double-booking an instructor is already part of the design. |

## 4. The webpage

**Technology.** A static web app built with Vite, React, and TypeScript. It has no server. Your data stays in your browser, saved automatically, and you share results by exporting files. It can be published as a private link through Cursor. The scheduling logic is a separate, tested module that runs in the background, so the page never freezes. With one section per program and year level, a term has about 85 BS course offerings, so even several sections each is a small job for the scheduler.

**Screens**

1. **Data.** Load the curriculum CSV (the current file is built in). See the health report from section 1, fix aliases and bad references, and choose which programs to include.
2. **Setup.** Choose the term, the version mapping, section counts, rooms, room types for labs, the time grid, and which departments get rooms.
3. **Priorities.** Set the weight sliders and see the ordered session list with each session's score breakdown. Set per-course boosts and pins.
4. **Timetable.** Generate a timetable and view it by section (the student's weekly grid) or by room (each room's week). The Unplaced list shows reasons and suggested fixes. Drag a session to move it, with clashes shown live. Pin anything you want kept, then regenerate around it.
5. **Export.** Download CSV files per section and per room, plus printable weekly grids.

**How data flows.** The curriculum CSV is cleaned into a course list. The course list, the Setup inputs, and the selected term together produce the term's sessions. The weights give each session a score and an order. The scheduler then places the sessions and produces the timetable and the Unplaced list. Every step is recomputed from your saved inputs, so changing a room or a weight and regenerating always gives a consistent result.

## 5. Build phases

Each phase ends in something you can see and check. Phases land in order. Phase 3 can start once phase 2's data types are in place.

**Phase 1: Load and clean the curriculum.** This adds the project scaffold, the CSV reader, the cleaning rules, and the Data screen.
- [ ] Automated check: tests on the real file reproduce the profiling counts (1,252 rows, 592 codes, 15 lecture-lab pairs, every issue in the table above).
- [ ] Live check: open the page, load the file, and the health report lists each issue with its count.

**Phase 2: Setup inputs.** This adds the term choice, version mapping, sections, rooms, and grid, saved in the browser, along with the sample rooms and the lab room-type guesses.
- [ ] Automated check: Term 1 with default inputs produces the expected session count for each section.
- [ ] Live check: edit a room, reload the page, and the edit is still there. Import and export of rooms round-trips.

**Phase 3: Priority scores.** This adds the factor list, the weighted score, and the Priorities screen.
- [ ] Automated check: each factor's value on known courses (PHY104L scores high on room scarcity, MATH176 high on bottleneck), and scores stay within 0 to 100.
- [ ] Live check: raise "Room scarcity" and lab sessions move to the top. Set it to 0 and they drop.

**Phase 4: The scheduler.** This adds placement with the one-swap repair, the Unplaced reasons, and the Timetable screen with section and room views.
- [ ] Automated check: on the real curriculum, with many random weight settings, no generated timetable breaks a hard rule, and the same inputs always give the same timetable.
- [ ] Live check: generate Term 2 with the sample rooms and inspect the BSME 1-A grid and one lab's grid. Remove a lab, and the Unplaced list explains the affected sessions.
- [ ] Speed check: measure the time to generate one term with 3 sections per cohort. It fails above 2 seconds.

**Phase 5: Manual edits.** This adds dragging sessions to move them, pinning, and regenerating around pinned sessions.
- [ ] Automated check: pinned sessions keep their slot on regeneration.
- [ ] Live check: drag a lecture onto a section's existing class, and the clash is shown and the move is refused. Pin a session, regenerate, and it stays put.
- [ ] Your review before release, because this phase changes how the page is used.

**Phase 6: Export and publish.** This adds CSV export per section and per room, printable grids, and a published private link.
- [ ] Live check: exported files open in a spreadsheet, and a printed section grid fits one page.

**Later: faculty.** Add instructors, their teaching loads, and their availability, which switches on the instructor rule.

## 6. Open questions

Each question would change the design. Building starts with the recommended default unless you say otherwise.

1. **Which version does each year level follow, and which term comes first?** Default: Year N follows version 2027 minus N, starting with Term 1 of AY 2026–27.
2. **Does the school run three or four terms, and are the hours weekly?** The 2026 version has four terms, and the 2024 and 2025 versions have three, so Term 4 would include only Year 1. Default: hours are weekly contact hours, and each term is scheduled on its own.
3. **Which courses does MME assign rooms for?** Default: MME-owned courses get a time and a room. Service-department courses get a time only, or are pinned if that department has already set the times.
4. **What rooms and labs are there, and which lab does each lab course use?** Default: the labeled sample rooms and the guessed lab types, to be replaced with the real list.
5. **How many sections per program and year, and how large?** Default: 1 section of 40 students, or enrollment divided by 40 when enrollment is entered.
6. **Can students from different programs share a section of a common course, such as Calculus?** Default: no. Each section keeps its own block timetable.
7. **Should faculty be in the first version?** Default: no. Faculty come in the later phase.
8. **What meeting pattern and teaching hours apply?** Default: lectures twice a week on paired days, labs once as one block, Monday to Saturday, 7:00 to 21:00.
9. **Are graduate programs and electives included?** Default: graduate programs are off. Each elective placeholder is one generic slot until you choose specific electives.
10. **What was the "Paired" column meant to hold?** Default: once it's filled in, paired courses are scheduled back-to-back, the same as a lecture and its lab.
11. **Do graduating students come first?** Default: yes, at a moderate weight (5 out of 10) that you can adjust.
