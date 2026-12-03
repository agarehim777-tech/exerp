# Credit and cashbook regression verification

## Changes

- Credit lists default to all years so December activation does not hide a contract whose first installment falls in January. Explicit year filters remain available.
- Cashbook tab updates use the latest browser location via usePageQuery.
- Loading and failed reads are distinguished from an empty cashbook. Retry is available, and unfinished forms survive a refresh failure.
- Cashbook summary columns adapt to narrow screens without clipping large amounts.
- Deposit lifecycle tests send an idempotency key and verify replay does not create another ledger entry.
- Business-flow audits locate the credit-detail link by its accessible name.
- The lockfile upgrades cross-spawn from 7.0.6 to 7.1.2.

## Local evidence

- Layout: 18/18 Playwright tests passed (credit workspace/detail, cashbook, HR structure, sales reversal).
- Focused unit regressions: 3 files, 14 tests passed.
- Opening-balance SQL tests: 4/4 passed in isolation.
- Lint and TypeScript passed. JavaScript ratchet reports no new errors; 329 baseline errors remain.
- Production build passed; initial JS is 420.3 KB against a 500 KB limit.
- Cashbook screenshots at 375px and 1440px were inspected.
- The full unit-suite rerun did not produce a final report and was interrupted. Do not count it as passed; its outstanding result remains a release blocker.

Unit tests require the same offline environment as CI: VITE_SUPABASE_URL=https://offline-ci.invalid and VITE_SUPABASE_PUBLISHABLE_KEY=offline-ci. These are placeholders, not live credentials. An initial run without them failed during Supabase client initialization.

## Release boundary

These checks do not establish live database connectivity, migration success, all 21 business-flow results, or production deployment. Those release gates must pass on the published commit before promotion.
