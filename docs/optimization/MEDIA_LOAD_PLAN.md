# Media HTTP measurement Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for inline execution and verification.

**Goal:** Measure the transfer/CPU/latency tradeoff of encrypted PNG/JPEG previews on isolated real HTTP.
**Architecture:** Opt-in Spring random loopback port, unique forced H2 and uploads. Same file/token/client for alternating original/preview pairs; bounded eight-request bursts. Save raw metrics without credentials or payloads.
**Tech Stack:** Existing Java21, JUnit, Spring test, JDK HttpClient/management, Jackson; no dependencies.
**Spec:** STATUS.md stages4/6/9: actual server CPU/load still unmeasured after ATTACHMENT_PREVIEWS.md.

## Constraints
- No application, Docker, production DB, uploads, keys, Push or SSE changes.
- Opt-in property only; test profile and UUID datasource always forced.
- Three warmup pairs and thirty measured alternating pairs per PNG/JPEG; four bursts of eight preview requests per format.
- Report actual response bytes/classification, latency, process CPU, sampled JVM heap and GC. Heap samples are not peak RSS or per-request allocation. Loopback H2 is not production throughput.

## Tasks
- [x] Implement isolated benchmark and validate fixture, byte identity, reduction and bounded results.
- [x] Run twice independently; inspect raw samples and distinguish CPU cost from network savings.
- [x] Independent methodology/security review, necessary regression, documentation and separate-index checkpoint.

Ruling: measurements exposed ~0.5s local GET and high GC; investigate per-request BouncyCastleProvider construction. After BOTH baseline runs finish, reuse a lazy local Provider while keeping a new Cipher/key/IV per operation. Do not register/reorder global providers. Add different-key concurrent roundtrip/global-provider-order coverage, compare two AFTER runs under the same JVM limits, then full H2/browser and disposable PG regression. This is a measured, minimal application change extending the initial measurement-only scope; no data/format/key/API changes.

Completed: identical test selection for final BEFORE/AFTER2runs each; preliminary differently warmed AFTER discarded.74backend:72passed/2expected skips;37Node/lint/build;68dev/61production+7expected skips;27PG with restore and cleanup. Review findings recovery/finally/provider identity corrected. Results MEDIA_LOAD.md; checkpoint codex/optimization-media-provider through separate index.
