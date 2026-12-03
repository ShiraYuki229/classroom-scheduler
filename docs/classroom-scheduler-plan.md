---
cursor:
  subagentId: "bc-9a66f2bd-795e-5867-989d-da36bcd13504"
---

# MME Classroom Scheduler: plan

**Goal.** A webpage that turns the MME curriculum into a term timetable (which section meets where and when) and shows, in plain numbers, why each course got the slot it did. The priority rules are visible and adjustable.

**Status.** Version 1 is built (phases 1 to 6 below, commit `21d5603`) and published at https://classroom-scheduler-wine.vercel.app. Version 2 is planned and not built. It applies the decisions recorded in section 7, which came from a requirements review in December 2026. Where a version 2 decision replaces a version 1 rule, the version 1 text below says so and points to section 7.

## 1. What the curriculum file contains

Each row is **one course in one program's curriculum version, at a year level and term**. For example: "BSME, 2025 version, Year 2, Term 1, MATH177 Calculus 2, 3.5 lecture hours, 0 lab hours." The file has 1,252 rows covering 592 distinct course codes.

- **Programs.** BSME (415 rows), BSNRGE (393), BSMFGE (378), plus three graduate programs: MSME, MSME-O, and DME (66 rows together).
- **Curriculum versions 2023 to 2026.** Each is a complete four-year plan for the three BS programs. In AY 2026–27, Year 1 students follow the 2026 version, Year 2 the 2025 version, and so on. The scheduler uses this mapping by default, and you can change it.
- **Hours are weekly contact hours for an 11-week term.** The school runs one 4-term calendar for every student. The 2026 version has four terms a year. The 2023, 2024, and 2025 versions have three, and section 7.2 says how they fit the 4-term calendar. (Version 1 of this plan guessed 10-week and 13-week terms. That guess was wrong.)
- **Course types.** 852 rows are lecture-only, 238 lab-only, 109 have both, and 53 have no contact hours (exit exams, qualifying exams, research mentoring).
- **Shared courses.** 88 courses (general education, math, physics, chemistry) appear in all three BS programs.
- **Owning departments ("Care Taker").** MME owns about 40% of rows. The rest belong to service departments such as MATH, PHYSICS, EECE, DLA, and ATHLETICS.
- **Prerequisite chains are long.** College Algebra, Trigonometry, and Calculus 1 each unlock about 300 later courses, and the longest chain is 12 courses deep.
- **Lab rooms are the tight resource.** With one section per program and year level, Term 2 alone needs about 82 hours a week of MME engineering lab time. A room open Monday to Saturday, 7:00 to 21:00, offers 84 hours. Add a second section per cohort and the labs overflow.

### Data problems the app handles

| Problem | How the app handles it |
| --- | --- |
| The "Paired" column is empty in every row | Pairs come from the co-requisite column and from code naming: `PHY104` and `PHY104L` are a lecture and its lab. This finds 15 pairs, 5 of them missing from the co-requisite column. |
| The same course code has different hours in different versions (138 codes) | Version 1: hours always come from the row's own version. Version 2: a course that exists in the 2026 version uses the 2026 hours (section 7.2). |
| Department name variants (`DLA - I`, `DLA  - I`, `DAL-1`, `MMES`, one blank) | An editable list of aliases, shown on the Data screen. |
| Prerequisites written as text (`2nd Year Standing`, `FOR GRADUATING STUDENTS ONLY`) | Kept as notes. They do not block scheduling. |
| References to codes that don't exist (`ME150-4`, probably `ME150P-4`; `CPE100l`) | Flagged for you to fix, with a suggested match. |
| Elective placeholders with a blank code or the code `ELECTIVES`, plus 18 elective-pool rows with no year or term | Each placeholder becomes a generic "Professional Elective" slot. You can swap in specific electives. |
| On-the-job training rows with 250 to 320 total hours, and dissertations at 15 hours | Treated as no-classroom courses and left off the timetable. |
| Hours like 3.7 or 2.34 that don't fit the time grid | Version 1: rounded up to the next 15 minutes. Version 2: rounded to the nearest whole 90-minute period (section 7.1). |
| Spelling slips in titles ("GEOMMETRY") and stray spaces | The most common spelling is shown, and spaces are trimmed. |
| Term alignment puts a prerequisite in the same term as its dependent course or later (version 2 only) | Listed on the Data screen for you to fix by hand (section 7.2). |

The full profiling output and the script that produced it are in `/cursor/stores/bc-600b96a1-8e23-4016-8945-e51ccfaf3e6a/internal/scheduler-profiling/`.

## 2. The prioritization mechanism

### What gets scheduled

The scheduler works in **sessions**. A session is one weekly meeting of one course for one section. A **section** is a group of students who take a course together. Version 1 has only block sections, such as "BSME 2-A". Version 2 adds off-term sections and lab groups (section 7.3).

Version 1 meeting pattern: a 4.5-hour lecture becomes two 2¼-hour meetings on paired days (Monday and Thursday, Tuesday and Friday, or Wednesday and Saturday), and a lab becomes one continuous block. Version 2 replaces this with 90-minute periods (section 7.1).

### Fixed rules first, then scores

Some things are rules, not priorities:

1. **Pinned sessions go first and never move.** These are sessions you have fixed by hand.
2. **A lecture and its lab are scheduled together** as one unit, so the pair is never split across a bad gap.
3. **Department ownership decides what gets a room, not what goes first.** By default, MME-owned courses get both a time and a room. Service courses (MATH, PHYSICS, and so on) get a time on the section's timetable so students have no clashes. MME sets these times, and the service departments adapt to them. You can change which departments get rooms.

Everything else is ordered by a **priority score from 0 to 100**. The score is a weighted average of the factors below. Each factor measures one thing on a 0-to-1 scale, and each weight is a slider from 0 to 10.

| Factor | What it measures | Why it matters | Default weight |
| --- | --- | --- | --- |
| Room scarcity | Demand for this room type divided by the hours available | Labs are the bottleneck. Lab sessions placed late find no room. | 10 |
| Coupled courses | Whether the session belongs to a lecture-lab pair or a co-requisite group | A pair needs two slots that fit together, which is harder than finding one. | 7 |
| Long block | Session length compared with the longest session | A 9-hour lab block is harder to fit than a 1½-hour lecture. | 6 |
| Graduating year | Year level, with Year 4 highest | Graduating students must not lose a required course. | 5 |
| Bottleneck course | How many later courses depend on this one | Delaying Calculus 1 delays about 300 downstream courses. | 4 |
| Many sections | How many sections need the same course | Offering a widely taken course at spread-out times helps irregular students. | 3 |
| Enrollment (version 2) | The section's student count compared with the largest section | A full section has fewer rooms that seat it. | to be set |
| Manual boost | Your per-course adjustment, from −5 to +5 | Local knowledge the data lacks, such as a visiting lecturer's availability. | on |

The Priorities screen lists every session in its scheduled order. Each session has a bar showing how much each factor contributed, such as "PHY104L, BSME 1-A: 87 = room scarcity 40 + coupled 25 + long block 22." Moving a slider reorders the list immediately, before anything is scheduled.

Ties are broken by fewest possible slots, then by course code. The same inputs always produce the same timetable.

### How sessions are placed

The scheduler goes down the ordered list. For each session or pair, it considers every combination of day, start time, and room that passes the **hard rules**:

- A room holds one session at a time.
- A section attends one session at a time. In version 2, each lab group counts as its own attendee for labs, and every lab group of a section is also busy during that section's lectures.
- An instructor teaches one session at a time, once faculty are entered.
- The room type matches the course (a physics lab goes in a physics lab), and the room seats the whole section or lab group.
- The session fits inside the teaching day and avoids blocked times.

Among the slots that pass, it picks the one that best meets the **preferences**:

- A lab sits on the same day as its lecture, or the next day.
- A course's meetings are on non-consecutive days.
- A section has at most 8 class hours a day and no gap longer than 3 hours. In version 2, a day that holds one long lab block is exempt from the 8-hour limit.
- A section's lectures stay in one building where possible.
- Different sections of a shared course meet at different times.
- Version 1 also asks for a lunch break between 11:00 and 14:00. Version 2 drops this rule.

When a session fits nowhere, the scheduler tries one swap. It moves a lower-priority session somewhere else if that frees a slot. If the swap fails, the session goes on an **Unplaced** list with the reason in plain words, for example: "No physics lab is free for 4½ hours at a time when BSME 1-A is free. Add a lab, add an evening slot, or lower the priority of BSME 1-A's other labs."

In version 2, the room in each candidate is no longer chosen one session at a time. Section 7.5 describes the room step.

## 3. Information the curriculum file doesn't have

Each item is an editable table in the app. Each starts with a default and can be imported or exported as a spreadsheet (CSV).

| Missing input | Default | Notes |
| --- | --- | --- |
| Term being scheduled and academic year | Term 1, AY 2026–27 | One term at a time, on the 4-term calendar. |
| Which version each year level follows | Year 1 → 2026, Year 2 → 2025, Year 3 → 2024, Year 4 → 2023 | Editable per program. Version 2 aligns older versions to 2026 terms (section 7.2). |
| Block sections per program and year | 1 section of 40 students each | Or enter enrollment, and the app computes sections. Version 2 caps are in section 7.4. |
| Off-term section demand (version 2) | None until a registrar file is imported | Section 7.4. |
| Rooms | A labeled sample set: 10 lecture rooms (45 seats), 3 MME engineering labs, 2 computer and drafting labs, and one each of physics, chemistry, and electrical labs (40 seats each) | Replace with the real room list. Each room has a type, a capacity, a building, and blocked times. The registrar file names 34 real rooms but not their seats. |
| Room type each lab course needs | Guessed from the department and title. For example, PHYSICS courses need a physics lab, and CAD or drawing courses need a computer lab. | You review the guesses once, and the app keeps your answers. |
| Weekly time grid | Version 1: Monday to Saturday, 7:00 to 21:00, in 15-minute steps. Version 2: Monday to Saturday, nine 90-minute periods from 7:30 to 21:00 | Blocked times are editable. |
| Courses to leave off | Zero-hour courses, on-the-job training, dissertations, graduate programs | Graduate programs can be switched on. MSME-O may be online. Each elective placeholder is one generic slot until you choose specific electives. |
| Faculty and teaching loads | Not in versions 1 or 2 | The hard rule against double-booking an instructor is already in the scheduler. |

## 4. The webpage

**Technology.** A static web app built with Vite, React, and TypeScript. It has no server. Your data stays in your browser, saved automatically, and you share results by exporting files. The scheduling logic is a separate, tested module that runs in a background worker, so the page never freezes.

**Publishing.** The app is published on Vercel at https://classroom-scheduler-wine.vercel.app. The link is public, which differs from the private link version 1 planned. The site ships only the built-in curriculum file, which is also public in the repository. Data you enter stays in your browser and is not uploaded.

**Screens**

1. **Data.** Load the curriculum CSV (the current file is built in). See the health report from section 1, fix aliases and bad references, and choose which programs to include. Version 2 adds the registrar file import and the list of term-alignment conflicts.
2. **Setup.** Choose the term, the version mapping, section counts, rooms, room types for labs, the time grid, and which departments get rooms. Version 2 adds the lecture cap, the lab cap, and the overflow allowance.
3. **Priorities.** Set the weight sliders and see the ordered session list with each session's score breakdown. Set per-course boosts and pins.
4. **Timetable.** Generate a timetable and view it by section (the student's weekly grid) or by room (each room's week). The Unplaced list shows reasons and suggested fixes. Drag a session to move it, with clashes shown live. Pin anything you want kept, then regenerate around it.
5. **Export.** Download CSV files per section and per room, plus printable weekly grids.

**How data flows.** The curriculum CSV is cleaned into a course list. The course list, the Setup inputs, and the selected term together produce the term's sessions. The weights give each session a score and an order. The scheduler then places the sessions and produces the timetable and the Unplaced list. Every step is recomputed from your saved inputs, so changing a room or a weight and regenerating always gives a consistent result.

## 5. Build phases

Each phase ends in something you can see and check. Phases land in order.

### Version 1 (built)

**Phase 1: Load and clean the curriculum.** Project scaffold, the CSV reader, the cleaning rules, and the Data screen.

**Phase 2: Setup inputs.** Term choice, version mapping, sections, rooms, and grid, saved in the browser, with the sample rooms and the lab room-type guesses.

**Phase 3: Priority scores.** The factor list, the weighted score, and the Priorities screen.

**Phase 4: The scheduler.** Placement with the one-swap repair, the Unplaced reasons, and the Timetable screen with section and room views.

**Phase 5: Manual edits.** Dragging sessions to move them, pinning, and regenerating around pinned sessions.

**Phase 6: Export and publish.** CSV export per section and per room, printable grids, and the published link.

Version 1 passes 77 automated tests in 6 files. The phase 4 speed check (one term with 3 sections per cohort in under 2 seconds) and the phase 5 live checks have not been run on the published site.

### Version 2 (planned)

Phases 7 and 8 change the data shapes that phases 9 to 11 depend on, so they land first.

**Phase 7: Period grid and meeting patterns.** Sessions last whole 90-minute periods and start on period boundaries. Lecture patterns and long lab blocks follow section 7.1. The lunch rule is removed.
- [ ] Automated check: every generated session starts at one of the nine period starts and ends on a period boundary.
- [ ] Automated check: a 4.5-hour lecture is placed as 1+1+1, 2+1, or 3 periods. A 9-hour lab is one 6-period block on one day.

**Phase 8: Term alignment for older curricula.** Section 7.2.
- [x] Automated check: on the built-in curriculum, 15 courses move term, and the Data screen lists 14 prerequisite conflicts (6 in BSME Year 2, 6 in BSMFGE Year 2, 2 in BSNRGE Year 2).
- [x] Live check: open the Data screen and see the 14 conflicts, each with both course codes and terms.

**Phase 9: Sections from enrollment.** Registrar file import, off-term sections, lab groups, caps, and overflow. Section 7.3 and section 7.4. The checks below use `src/data/tcsi-sample.xlsx` (the July export). Section 7 keeps the October export's counts.
- [x] Automated check: importing the July file reads 161 section rows, skips 4 abolished sections, and keeps each line of a multi-line cell as a separate meeting.
- [x] Automated check: 176 of 176 meeting lines in the July file start and end on a period boundary.
- [x] Automated check: a 40-student section gets 2 lab groups at a lab cap of 24.
- [x] Automated check: on the July file at 10% overflow, 0 of 117 active undergraduate sections are over their cap.

**Phase 10: Room step with the Hungarian algorithm.** Section 7.5.
- [ ] Automated check: on random cases with up to 7 sessions and 7 rooms, the room step finds the same lowest total cost as trying every arrangement.
- [ ] Automated check: on the built-in curriculum with the sample rooms, version 2 leaves no more sessions unplaced than the version 1 scheduler does on the same inputs.
- [ ] Automated check: the same inputs always give the same room assignment.

**Phase 11: Enrollment as a priority factor.** Section 7.4.
- [ ] Automated check: with every other weight at 0, sessions order by enrollment, largest first.
- [ ] Live check: raise the enrollment slider, and full sections move up the Priorities list.

**Later: faculty.** Add instructors, their teaching loads, and their availability, which switches on the instructor rule. Faculty assignment is a candidate second use of the Hungarian algorithm.

## 6. Open questions

Each question would change the design. Building starts with the recommended default unless you say otherwise.

1. **Where does enrollment come from when you plan a future term?** The registrar file is exported after registration, so it can't size the next term's sections on its own. Options: import the previous term's file as a forecast, type projected headcounts per course, or import the real file once registration closes. Default: import the previous term's file as a forecast.
2. **How many seats does each real room have?** The registrar file names 34 rooms (in the N, NW, SW, and W buildings) but has no capacities. The room step needs seat counts. Default: keep the sample rooms until a room list with seats is loaded.
3. **Do a section's lab groups meet at the same time or at different times?** Default: the scheduler chooses (section 7.3).
4. **Do 2026 hours apply to every course that exists in 2026, or only when the course is in the same year level?** Default: every course that exists in 2026 (section 7.2).
5. **How much overflow is allowed before a new section opens?** Default: 10%, editable (section 7.4).
6. **Should small sections merge?** The registrar file has 21 active undergraduate sections with fewer than 10 students. Default: no merging. The app reports them.
7. **How are online and field meetings scheduled?** The registrar file has 29 online and 25 field meeting lines that need a time but no room, including courses that meet once in a room and once online. Default: version 2 schedules every meeting in a room. Online and field meetings are a later phase.
8. **Can students from different programs share a section of a common course, such as Calculus?** Answered: no for block sections. Off-term sections are per course and can mix programs, as they do in the registrar file.
9. **What was the "Paired" column meant to hold?** Default: once it's filled in, paired courses are scheduled back-to-back, the same as a lecture and its lab.

## 7. Version 2 decisions

These decisions came from a requirements review in December 2026. The sample period template is `Exit Exam Schedule Template - Quarter.xlsx`. The enrollment example is the registrar's Tabulated Course Schedule Information for 2026 Term 1 (`TCSI_20261002123306.xlsx`, exported 2026-10-02), which lists 189 sections of the School of Mechanical, Manufacturing, and Energy Engineering.

### 7.1 Periods and meeting patterns

- **Periods.** A day has nine 90-minute periods starting at 7:30, 9:00, 10:30, 12:00, 13:30, 15:00, 16:30, 18:00, and 19:30. The last period ends at 21:00. Every session starts on a period boundary and lasts whole periods. All 196 meeting lines in the registrar file follow this grid.
- **Hours to periods.** A course's weekly hours become periods by rounding to the nearest whole period, with a minimum of 1 period. An exact half rounds up. 3.5 hours and 2.34 hours both become 2 periods (3 hours). This rounding gives some older courses up to half an hour less class time a week. The Data screen lists those courses.
- **Lectures.** A 3-period (4.5-hour) lecture meets in any of three patterns: three 1-period meetings on three days, a 2-period and a 1-period meeting on two days, or one 3-period block. The scheduler picks the pattern with the lowest preference cost. In the 2026 version, 213 of 215 lecture rows are 1, 2, or 3 periods.
- **Long labs.** A lab meets in one block on one day, up to 6 periods (9 hours). That day is exempt from the 8-hour daily limit. The registrar file has 11 such 9-hour lab days, for example 7:30 to 16:30.
- **Daily limits.** At most 8 class hours a day and no gap longer than 3 hours stay as fixed preferences. The lunch preference is removed.

### 7.2 Older curricula on the 4-term calendar

- **Term.** A 2023, 2024, or 2025 course takes the term it has in the 2026 version, but only when the 2026 version has the same course code in the same program and the same year level. Otherwise the course keeps its own term.
- **Hours.** A course that exists in the 2026 version uses the 2026 weekly hours. A course with no 2026 version keeps its own hours.
- **Measured effect on the built-in curriculum.** 15 courses move, all in Year 2 and Year 3. The moves create 14 prerequisite conflicts, where a prerequisite lands in the same term as its dependent course or later: 6 in BSME Year 2, 6 in BSMFGE Year 2, and 2 in BSNRGE Year 2. The curriculum file has none of these conflicts before alignment. Example: PHY105 moves from Term 2 to Term 1 for BSME Year 2, while its prerequisite PHY104 stays in Term 1.
- **Load.** BSME Year 2 Term 1 grows from 30.8 to 47.3 weekly class hours. The 8-hour daily limit over six days allows 48.
- **Handling.** The app applies the moves and lists the conflicts on the Data screen. You fix them by hand.
- **Separate data issue.** BSMFGE Year 3 Term 3 (2024 version) already lists 70.4 weekly class hours before alignment, more than a 48-hour week holds. The cause is not yet checked. Elective alternatives listed in the same term are a likely cause.

### 7.3 Sections and lab groups

- **Two kinds of section.** Block sections carry regular students through their program's term, one block per program and year, as in version 1. Off-term sections are per course, sized by enrollment, and can mix programs. In the registrar file, 77 of 138 active undergraduate sections are off-term (the `E` section prefix).
- **Lab groups.** A section splits into lab groups of at most the lab cap. Each lab group is its own lab session. A 40-student section at a lab cap of 24 has 2 lab groups. The scheduler decides whether a section's lab groups meet at the same time in different rooms or at different times.

### 7.4 Enrollment

Enrollment acts in three places.

1. **Section count.** Sections per course = enrollment divided by (cap × (1 + overflow)), rounded up. Default caps: 30 for lectures and 24 for labs. These are the most common caps in the registrar file: 99 of 138 sections have 30, and 18 of 26 lab sections have 24. Orientation courses use 40.
2. **Room fit.** The room step prefers the smallest room that seats the section's actual enrollment.
3. **Priority.** A new "Enrollment" factor ranks larger sections earlier.

**Overflow.** A soft cap allows overflow before another section opens. The default is 10%, editable on the Setup screen. In the registrar file, 34 of 138 active undergraduate sections are over their cap. At 10% overflow, 19 are over. At 20%, 4 are over. The largest real overflow is 40 students in a 30-slot section (ME133-3 E01).

### 7.5 Room step with the Hungarian algorithm

The Hungarian algorithm finds the lowest-cost one-to-one matching between two sets. Here the sets are sessions and rooms.

- **Where it runs.** The scheduler still chooses each session's day and periods. For each day and period, the room step matches the sessions that start in that period to the rooms that are free for their whole length. Sessions that started in an earlier period keep their room. The matching is optimal for the sessions that start in a period, given the rooms already held. It is not proven optimal across a whole day.
- **Cost of a pairing.** The existing room costs: spare seats (which favors the smallest room that fits) and a lecture held outside the section's usual building.
- **Pairings not allowed.** The wrong room type, or fewer seats than the section or lab group needs.
- **Feasibility during placement.** A candidate time is accepted only if every session that starts in that period can still get a room. This replaces version 1's choice of a room one session at a time, where an early session could take a lab that a later session needed more.
- **Who is left out.** Sessions that need a time but no room, mainly service-department courses, do not enter the matching.
- **What it does not do.** It does not choose days or periods. Those choices are linked across sessions by the section-clash, meeting-day, and daily-hour rules, which a one-to-one matching can't express.
- **Ties.** Ties are broken by session ID, then by room ID, so the same inputs always give the same rooms.
