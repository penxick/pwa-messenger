# Pin order and limit acceptance Implementation Plan

Goal: verify scenario10 order/limit10 in actual UI/API, including reload and freeing a slot.
Architecture: existing UUID H2/loopback RealBrowserHttpTest. Synthetic owner/11peers,11messages,9service-seeded pins; UI handles tenth, blocked eleventh, unpin and replacement. No app/SQL/Docker/Push changes absent a reproduced defect.

- [x] Add owned fixtures/cleanup and Java persisted pin assertions.
- [x] Verify exact API/DOM order, limit/no extra mutation, reload and slot reuse through UI.
- [x] Targeted/full checks and independent review; update acceptance evidence and scoped checkpoint, without deriving progress from test count.
