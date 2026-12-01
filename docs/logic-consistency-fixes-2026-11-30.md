# Logical consistency fixes

## Scope

Based on review of main a6df9d9. No production data has been modified.

- Initial deposits: a required request key and payload hash reuse the atomic operation_requests result.
  The old overload remains callable only by privileged server commands, preserving sale creation.
  The modal retains its key after an unsuccessful request; a confirmed collection starts a new operation.
- Attendance: approved records only, one contribution per employee/date, capped at the panel's
  eight-hour day. Zero hours count as zero; four hours count as half a day. Duplicate entries
  use the highest recorded hours for that date, not their sum. Overtime is not added to ordinary salary.
- Closed payroll: new records store the complete calculation and source inputs. Legacy records
  retain saved totals; unavailable employer costs and deductions are explicitly unknown, not
  recalculated from the current salary. Existing historical data is not rewritten.
- Rescheduling: installment status, contract status, collection stage and risk are recomputed
  in the same transaction, using the Asia/Baku business date. Accrued penalties are preserved.
- CRM: closed contracts and non-reversed payments remain visible in customer history.
  Closed/cancelled contracts do not contribute to current overdue risk.
- Journal: bounded range reads prevent the API's row cap from truncating expanded results.

## Deployment

Apply 20261128114224_credit_replay_and_reschedule_consistency.sql before publishing the frontend.
Old clients must reload: unkeyed direct deposit calls intentionally fail closed after migration.
Local PGlite tests verify replay, permissions, sale creation compatibility and bidirectional rescheduling.
Live staging/production migration and deployment are separate from these local checks.

## Verification

- Full local suite: 243 files, 1128 tests passed.
- Final focused regression run: 10 files, 40 tests passed.
- Lint, TypeScript, JavaScript type-error ratchet and production build passed.
- JavaScript baseline decreased from 330 to 329 existing errors; no new errors.
- Migration ordering: 254 files passed.
- Transaction hardening: 54 checks; security posture: 9 checks; recovery: 20 checks passed.
- Initial bundle size: 420.2 KB, below the 500 KB budget.
- Build ran without live Supabase environment values; it verifies compilation, not live connectivity.
