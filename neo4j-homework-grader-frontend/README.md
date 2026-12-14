# Graphwork Frontend Prototype

Frontend-only prototype for a Neo4j/Cypher homework submission, grading, TA verification, and attendance workflow. All records and grading outcomes are mock data held in browser state and persisted to `localStorage`.

## Run locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite. Every page has its own URL (React Router, routes in `src/App.tsx`):

| Student (no login; enter student ID) | TA (sign in at `/ta/login`, old `/loginTA` redirects there) |
|---|---|
| `/` dashboard | `/ta/overview` |
| `/assignments`, `/assignments/:id`, `/assignments/:id/questions/:qid` | `/ta/assignments`, `/ta/questions[/:assignmentId[/:questionId]][?tab=Grading\|Preview]`, `/ta/datasets` |
| `/history`, `/history/:submissionId` | `/ta/submissions[?assignment=&grade=&verify=&q=]`, `/ta/submissions/:id`, `/ta/verification[/:studentId[/:submissionId]][?assignment=&verify=&q=]` |
| `/check-queue` | `/ta/check-queue`, `/ta/attendance[?attendance=&q=]`, `/ta/reports[?assignment=]` |
| `/profile` | `/ta/students[?q=]`, `/ta/students/:id`, `/ta/settings` |

There is no role switch in the student UI, and the TA code is a separate lazy-loaded chunk. When deploying as static files, make the host serve `index.html` for every path (SPA fallback).

## Prototype boundaries

- No backend, Neo4j connection, authentication service, or external API is included.
- Query submission produces a deterministic mock grading result; it does not execute Cypher.
- Assignment, question, dataset, verification, and attendance edits remain in local browser storage.
- Use **Settings → Reset demo data** to restore the original sample records.

## Main structure

- `src/App.tsx` — shell, navigation, role switching, local state, and mock CRUD handlers
- `src/StudentViews.tsx` — student dashboard, assignment pages, query editor, history, and profile
- `src/TaViews.tsx` — TA overview, setup, submissions, verification, attendance, reports, and student records
- `src/components.tsx` — shared controls, badges, dialogs, and icons
- `src/mock.ts` — sample roster, assignments, datasets, and submissions
- `System.md` — product scope and system workflow specification
