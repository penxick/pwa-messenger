# Owned PostgreSQL container metrics Implementation Plan

Goal: observe the DB component separately from Windows JVM resources during the existing bounded load.
Architecture: PG-only read-only Docker stats sampler resolves verified nonce-owned container to immutable ID; local endpoint only, bounded hidden CLI processes, no stats for other containers. Node awaits readiness/phase coverage and captures raw CLI values/timestamps; default H2 does not start Docker sampler. No new dependencies or app changes.

- [x] Add parser/ownership tests and an owned busybox smoke before formal load.
- [x] Integrate optional PG sampler, lifecycle/coverage/source hashes; review isolation/cleanup and metrics semantics.
- [x] Repeat disposable PG regression/restore/load, verify raw/phase stats and working-container snapshot, run full regression and checkpoint. No production capacity/leak/before-after claims.
