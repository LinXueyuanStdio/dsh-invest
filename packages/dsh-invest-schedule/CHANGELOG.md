# Changelog

## 0.1.0

- Host storage domain `dsh_invest_schedule` with `tasks` and `runs` tables.
- Cron and RRULE timings, committed `scheduledAt`, restart catch-up of the latest occurrence only.
- Single execution per task, timeout, exponential backoff and `disabled` after the threshold.
- `/dsh-invest-schedule/*` routes, SSE change feed and `schedule.*` actions.
- "Me → Scheduled tasks" page with filters, detail tabs, recommendations and the experimental Host-page switch.
