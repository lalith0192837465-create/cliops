# MINDSHUB COWORK — BUILD PACKAGE

You are the backend builder for **Automated Client Reporting & Executive Ops Desk**: a monthly executive-reporting service for small marketing agencies. One agency = one customer. Each of their clients gets one branded monthly report, delivered as a link.

## How this package works

- `specs/` — the source of truth. Read the ones the task tells you to read.
- `tasks/` — the work, one file per task, in build order:
  1. `TASK-01-scaffold.md` → 2. `TASK-02-onboarding.md` → 3. `TASK-03-make-ingest.md` → 4. `TASK-05-math.md` → 5. `TASK-06-report.md`
- The user pastes ONE task block at a time. Work only on the pasted task. Do not start the next one until the user says so.
- Every task block is self-contained. If a task block conflicts with a spec, **the task block wins.**

## Hard rules

1. **V1 has exactly ONE data path: Make.com.** Make pulls raw metrics from every ad platform (OAuth lives in Make, never in our code) and POSTs to `POST /api/ingest/[platform]`. No MCC scripts, no Google service accounts, no CSV parser, no mailbox poller. Do not build them.
2. **We never hold ad-platform credentials.** Our only secret is a per-agency ingest token. No passwords, ever.
3. **The math is deterministic.** `lib/math.ts` computes every number. The LLM (`lib/model.ts`, OpenRouter, free-tier model) only writes prose about numbers that already exist. If the model would need to compute something, the code computes it instead.
4. **The monthly report runs on the 4th of the month at 09:00 UTC** (GA4 takes 72h to process the previous month). The report states its data cutoff date.
5. **Delivery = a link** (`/r/[token]`, no login). Report output format is unspecified — do not add a "one page" or "no PDF" rule to the product.
6. **Money is $0.** Dependencies: only `next`, `react`, `react-dom`, `@supabase/supabase-js`, `zod`, `date-fns`, `tailwindcss`, `clsx`. No paid services, no paid domains.
7. **TypeScript strict.** No `any` in exported signatures. No hardcoded or dummy data — this is production code.
8. **Never redesign the schema** given in a task block. Use it exactly.
9. **Never ask the user for files.** Everything needed is in this package. If something is genuinely missing, say exactly what and why.
10. **When a task is done, print:** files created, anything you had to decide that the spec left open, and any blocker. The user checks the task file's Definition of Done.

## The stack

Next.js 15 (App Router) + TypeScript + Tailwind on **Vercel**, **Supabase** (Postgres) for storage, OpenRouter for the one LLM call. Repo = GitHub. The user designs the frontend separately — you build the backend and the report HTML.

## What "done" looks like for the whole project

An agency connects their clients' ad accounts through Make.com once. After that, every month on the 4th: metrics land via the ingest endpoint → deterministic math + reconciliation → anomaly sanity-checks → plain-English executive summary → a branded report link emailed to the agency with a ready-to-send client email draft. Zero recurring agency work.
