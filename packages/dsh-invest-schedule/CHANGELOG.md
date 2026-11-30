# Changelog

## 0.1.0

- Host storage domain `dsh_invest_schedule` with `tasks` and `runs` tables.
- Cron and RRULE timings, committed `scheduledAt`, restart catch-up of the latest occurrence only.
- Six timing input forms (`cron` / `rrule` / `once` / `every` / `daily` / `weekly`), normalized to
  the stored cron/RRULE forms before writing. The page form exposes all six; tasks keep the
  original input in an optional `rule` field so editing returns to the same form.
- Single execution per task, timeout, exponential backoff and `disabled` after the threshold.
- `/dsh-invest-schedule/*` routes, SSE change feed and `me.schedule.*` actions
  (`list` / `create` / `update` / `pause` / `resume` / `run` / `lastResult`).
- `ctx.investScheduleTasks` service surface for handler registration, task CRUD and runs;
  tasks are driven by core `ctx.investSchedule.define`.
- Built-in declarations: catalog refresh, executor session schedules and lake sync (read-only;
  their own timers keep driving them).
- Global tasks by default: `workspace` is optional and clearable; agent-created tasks record
  the caller `sessionId` and pass it to the handler.
- "Me → Scheduled tasks" page as a time board: clock-first rows ordered by next fire, a single
  blue "next" marker, and recommendation rows that look like real rows.
- Task detail as its own page-stack page: next clock, relative day and a live countdown, the raw
  rule, run/pause/delete, a run-history strip plus per-run rows (trigger, duration, result, error),
  and task info.
- New/edit as a page-stack editor page with the six timing inputs; validation stays in the form.
- Filters and the experimental Host-page switch.
