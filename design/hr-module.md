# Mini HR Module — Design

## 1. Purpose

Add a lightweight people-operations layer on top of the existing auth/staff system. Staff already have roles, departments, branches and a salary; this module adds employee records, attendance, leave, payroll with overtime/bonus/deductions, payslips and document uploads.

Explicitly out of scope: recruitment, onboarding workflows, performance reviews, training, tax engines and employee self-service portals.

## 2. Who can do what

| Action | HR Officer | Business Admin | Manager | Employee |
|---|---|---|---|---|
| Add/edit staff | ✓ | ✓ | — | — |
| Edit HR profiles, upload documents | ✓ | ✓ | — | — |
| Attendance | ✓ | ✓ | ✓ | ✓ (self) |
| Request leave | ✓ | ✓ | ✓ | ✓ |
| Approve leave | ✓ | ✓ | ✓ (team) | — |
| Generate/verify payroll | ✓ | ✓ | — | — |
| Approve payroll | ✓ | ✓ | — | — |
| View reports and payslips | ✓ | ✓ | ✓ | ✓ (own) |

A new **HR Officer** role holds `staff.view/create/edit` plus all `hr.*` permissions. `StaffController::store` is already gated by `staff.create`, so only HR Officers and Business Admins can add staff.

## 3. Data model

- **`hr_profiles`** — employee code, job title, employment type, hire date, date of birth (age derived), sex, marital status, nationality, address, city, state, postal code, emergency contact, next of kin, notes.
- **`hr_attendance`** — user, date, check-in/out, computed hours, late flag, note.
- **`hr_leave_types`** — name, code, annual days, paid flag.
- **`hr_leave_balances`** — user, type, year, opening, used (remaining derived).
- **`hr_leave_requests`** — user, type, from/to, working days, reason, status, decision trail.
- **`hr_payroll_runs`** — month, reference, status (`draft|verified|approved`), totals, actors.
- **`hr_payroll_lines`** — basic, working days, days present, paid/unpaid leave days, overtime hours/rate/amount, bonus, deductions (JSON array of label/amount), total deductions, net, frozen snapshot.
- **`hr_documents`** — user, name, type, storage path, uploader.

## 4. Workflows

### 4.1 Employee records
Creating a User in Staff creates the auth record; HR profiles are ensured lazily or edited from the HR Employee page. Documents are uploaded to `storage/app/public/hr-documents` and served via `/storage/...`.

### 4.2 Attendance
Check-in and check-out are explicit (not derived from shifts). Hours are computed from the timestamps; a check-in after 08:00 is flagged late. One record per user per day. Staff log their own attendance; HR, Business Admin, Store Managers and Branch Managers (permission `hr.attendance.manage`) can also log check-in/out **on behalf of a staff member**. Each record can carry optional GPS coordinates and a photo captured at check-in/check-out, plus a note; the actor (`recorded_by`) is always stored separately from the employee.

### 4.3 Leave
Leave days count weekdays only. Paid leave requires sufficient balance at request time; on approval the balance `used` increases. Unpaid leave is flagged for payroll. Approvals notify the requester.

### 4.4 Payroll
1. HR generates a monthly run: working days = weekdays in month; days present from attendance; paid/unpaid leave from approved requests.
2. Per employee: `hourly_rate = basic / (working_days × 8)`; `overtime_amount = overtime_hours × hourly_rate × 1.5`; `bonus` from input; `deductions` from input plus an auto "Unpaid leave" line `basic / working_days × unpaid_days`.
3. `gross = basic + overtime + bonus`; `net = gross − total deductions`.
4. Verify (Finance/HR) → approve (Business Admin/HR) → salary `Expense` rows are posted with category **Salaries** and `salary_month`.
5. Payslip is generated from the frozen line snapshot.

## 5. Payslip document

`GET /hr/payroll/payslips/{line}` returns a document carrying **business name, address, employee name, position, month**, earnings (basic, overtime, bonus), deductions, gross, total deductions and net. It is rendered through the shared supplier document view and exported as PDF or PNG with the established download helper; print CSS isolates the payslip.

## 6. Pages

- **HR** (`/hr`) — KPI strip and tabs: Employees, Attendance, Leave, Payroll.
- **Employee detail** (`/hr/employees/{id}`) — detailed personal information, leave balances, document upload/list, payslip download.
- Dialogs for leave request and payroll generation with per-employee overtime and bonus.
- All lists use `CardList`/`ListCard` with 15-per-page pagination.

## 7. API

`GET /hr/overview`, `GET/PUT /hr/employees[/{id}]`, `POST /hr/employees/{id}/documents`, `DELETE /hr/documents/{id}`, `GET /hr/attendance`, `POST /hr/attendance/check-in|check-out`, `GET /hr/leave-types`, `POST /hr/leave/seed-balances`, `GET/POST /hr/leave-requests`, `POST /hr/leave-requests/{id}/approve|reject`, `GET/POST /hr/payroll/runs`, `POST /hr/payroll/runs/{id}/verify|approve`, `GET /hr/payroll/payslips/{line}`, `GET /hr/payroll/employees/{user}/payslip`.

## 8. Decisions / risks

- **HR is not a separate user store.** All people remain `User` records; HR data is an attached profile, so auth, roles and permissions stay single-source.
- **Attendance is explicit** in v1; deriving it from shifts can be added later without changing the schema.
- **Payroll is intentionally simple**: prorated basics are handled through the unpaid-leave deduction line, overtime uses a flat 1.5 multiplier, and no tax engine is included.
- **Payslips are snapshots.** Editing a payroll line after approval does not change an issued payslip.
- **Salary posting creates expense rows** on approval so accounting and payroll stay consistent.

## 9. Implementation

Implemented in `HrService`, `HrController`, the routes above, `HR Officer` role, `HrSeeder` (Annual 20 days, Sick 10 paid, Casual 5 unpaid), frontend API client and `/hr` pages. Tests cover staff-create permission, detailed profiles, attendance hours, leave balance updates, and payroll with overtime/bonus/deductions plus payslip output.
