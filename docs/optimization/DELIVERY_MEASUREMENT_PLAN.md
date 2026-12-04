# Natural polling delivery measurement Implementation Plan

Goal: measure current HTTP send ack→receiver DOM readiness and one complete60s request window without focus/refetch forcing or SSE.
Architecture: opt-in RealBrowserHttpTest UUID H2/loopback/production dist; two synthetic JWT/browser contexts, B foreground once. Sender uses real fetch from A, B receives via existing polling. Two warmups+30samples with deterministic phase delays; MutationObserver excludes sidebar previews, verifies unique viewport message and double rAF. No API mocks or application changes.

- [x] Add owned fixture/cleanup, opt-in delivery flag and persisted33message uniqueness assertion.
- [x] Measure separate epoch-based send/body ack/receiver DOM timings, validate matching natural history GET IDs, record60s classified request counts and provenance.
- [x] Dedicated run, raw verification/review and full regression with separate measurement skipped; update remaining baseline/device/load limits and scoped checkpoint.
