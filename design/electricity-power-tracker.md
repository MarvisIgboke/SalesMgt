# Electricity Power Tracker — Design

## 1. Purpose

Track how long each electricity source (MAINS, GENERATOR, INVERTER, or any custom source) is **ON** per day. Store Managers log ON/OFF events as they happen; Business Admin sees daily duration totals, trends and cost/runtime context.

This is an operational log, not billing: it answers *how long was each source running today*, *when did we switch*, and *how does today compare with yesterday*.

## 2. Roles & permissions

New permissions:

| Permission | Meaning |
|---|---|
| `power.view` | View sources, logs and daily summaries |
| `power.record` | Start/stop a source and edit/correct own events |
| `power.manage` | Create/edit/deactivate power sources and configure rates |

| Role | View | Record ON/OFF | Manage sources |
|---|---|---|---|
| Business Admin | ✓ | — | ✓ |
| Store Manager | ✓ | ✓ | — |
| Finance Officer | ✓ | — | — |
| Auditor | ✓ | — | — |
| Sales Rep | — | — | — |

## 3. Data model

**`power_sources`**
- `id`, `business_id`, `branch_id` (nullable = all branches), `name` (MAINS, GENERATOR, INVERTER…), `code`, `type` (`mains` | `generator` | `inverter` | `solar` | `other`), `description`, `hourly_cost` (nullable decimal), `fuel_unit` optional, `is_active`, sort order, timestamps.
- Unique `(business_id, branch_id, name)`.
- Seeded defaults: MAINS, GENERATOR, INVERTER.

**`power_logs`**
- `id`, `business_id`, `branch_id`, `power_source_id`, `started_at`, `stopped_at` (nullable), `started_by`, `stopped_by`, `start_note`, `stop_note`, `status` (`running` | `completed` | `cancelled`), `duration_minutes` (computed/stored), `created_at`, `updated_at`.
- Invariant: at most one **running** log per source per branch at a time.
- An ON event with no OFF yet shows as "Running" with a live elapsed timer.

**`power_daily_summaries`** (materialised per day, optional but recommended)
- `id`, `business_id`, `branch_id`, `power_source_id`, `date`, `total_on_minutes`, `total_off_minutes`, `sessions`, `longest_on_minutes`, `estimated_cost`, computed_at.
- Unique `(branch_id, power_source_id, date)`. Rebuilt on each log change and on read (lazy refresh).

## 4. Recording workflow (Store Manager)

1. **Start source** — select source, optional note, timestamp defaults to now (editable within today). System checks no running log exists for that source; if one exists it returns `SOURCE_ALREADY_ON` and shows the elapsed time.
2. **Stop source** — select the running log (or source), optional note, timestamp defaults to now. Validations: stop must be after start; cannot be in the future; if stop is before start → error.
3. **Corrections** — manager can edit times of their own completed logs on the same day; older logs are locked. Corrections write an audit entry with old/new values.
4. **Cancellation** — a mistaken ON with no time can be cancelled; a completed log can be voided by Business Admin with a reason.

Switching is recorded as separate events: e.g. MAINS OFF at 08:00 + GENERATOR ON at 08:00. Gaps between all sources are highlighted as **"No power"** in the daily timeline.

## 5. Calculations

For each completed log:
```
duration_minutes = (stopped_at - started_at) in minutes
```
Per source per day:
```
total_on_minutes   = SUM(duration_minutes of completed logs overlapping the day)
total_off_minutes  = 1440 - total_on_minutes   (clamped to [0, 1440])
sessions           = COUNT(logs)
longest_on_minutes = MAX(duration_minutes)
estimated_cost     = SUM(duration_minutes / 60 * hourly_cost) when configured
```
For a running log, elapsed time is `now - started_at` and is included live in the day total.

Day boundaries are business-local (`config('app.timezone')`), 00:00–23:59. Logs spanning midnight are split across days by clipping the interval to each day.

## 6. Frontend

- **Sidebar**: **Operations → Power Tracker** (`power.view`).
- **Sources page / tab**: list of sources with status (ON now / OFF), code, type, hourly cost, active flag; **Add source** button for Business Admin (`power.manage`) with fields name/code/type/cost/description.
- **Today dashboard**:
  - KPI tiles: total ON hours today, generator hours, mains hours, inverter hours, estimated cost.
  - Source cards with a live ON/OFF state, elapsed timer, and a **Start / Stop** button for Store Managers.
  - Timeline bars for the day showing each source's ON intervals and gaps labelled "No power".
- **Daily summary table**: date, source, ON duration, OFF duration, sessions, longest run, estimated cost; filters by date range and source.
- **Log table**: individual ON/OFF events with start/stop times, notes, actor, duration and edit action (manager, same day only).

## 7. API

| Method | Endpoint | Permission | Purpose |
|---|---|---|---|
| GET | `/power/sources` | view | List sources |
| POST | `/power/sources` | manage | Create source |
| PUT | `/power/sources/{id}` | manage | Edit/deactivate source |
| POST | `/power/logs/start` | record | Start a source |
| POST | `/power/logs/{id}/stop` | record | Stop a running log |
| PUT | `/power/logs/{id}` | record | Correct times (same-day, own) |
| POST | `/power/logs/{id}/cancel` | record | Cancel a log |
| GET | `/power/daily?date=&from=&to=&branch_id=&source_id=` | view | Daily summaries |
| GET | `/power/logs?date=&source_id=` | view | Raw events |
| GET | `/power/daily/export?format=csv|pdf` | view | Export |

## 8. Notifications

- `power.source_left_on` — Business Admin notified if a source has been running longer than a configurable threshold (e.g. 12h).
- `power.no_power_gap` — Business Admin notified when a gap longer than 30 minutes occurs across all sources in a day.
- `power.source_started` / `power.source_stopped` — optional activity notifications to admin.

Types classify as `inventory`/`system` in the notification centre.

## 9. Reports & integration

- Daily power summary can be included in the End of Day report under "Power Sources".
- Cost estimate can feed the accounting expense module as a manual entry (not automatic, to avoid double counting fuel/diesel expenses already recorded).

## 10. Audit trail

- `AuditLog` entries for source create/update, log start/stop/edit/cancel with old/new timestamps.
- Corrections retain original values in history.

## 11. Implementation sequence

1. Permissions + migration + models + seeder.
2. `PowerService` (start/stop/correct/summary) + `PowerController` + routes.
3. Notifications and audit logging.
4. Frontend sources/today/summary pages and API client.
5. Tests: one running log per source, midnight split, overlong run, correction permissions, daily totals.

## 12. Limitations / decisions

- Manual logging depends on the manager recording events; no IoT/hardware integration in this version.
- `total_off_minutes = 1440 - on` assumes a 24-hour day; it is a derived figure, not measured.
- Cost estimates use a static `hourly_cost` per source and are informational only.
