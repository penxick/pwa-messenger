# Real browser cold/warm list Implementation Plan

Goal: measure current-only cold and disk-warm list readiness separately from real API completion.
Architecture: existing opt-in RealBrowserHttpTest UUID H2/loopback/production dist,12synthetic chats. Node/Chrome instrumentation observes12expected role=link rows and two rAF, uses ResourceTiming for list body;30fresh contexts plus reload with verified disk cache. No mocked API, delays, production resources or app changes.

- [x] Add opt-in measurement fixture and cleanup.
- [x] Implement30paired cold/reload samples, actual HTTP/order/cache assertions, resource timing, version/hash provenance.
- [x] Run dedicated series, validate raw statistics and review; full regression skips this separate opt-in measurement, documents limits and scoped checkpoint.
