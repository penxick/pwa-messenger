# Chat HTTP measurement Implementation Plan

Goal: fill separate server-ack and chat-list HTTP measurement gaps with explicit current-only/mode comparison provenance.
Architecture: existing TwoClientHttpTest test profile / random loopback. Add30alternating legacy/compact pairs with synthetic avatar-bearing chats and identity/flags checks. Split existing30send samples into send-ack and subsequent receiver GET without browser/polling claims. PostgreSQL only through existing disposable runner.

- [x] Extend measurement and raw report, preserve old aggregate fields and validate returned semantics.
- [x] Add legacy/compact chat-list fixture, bounded cleanup,30pairs, response bytes and percentiles.
- [x] Targeted/full checks and disposable PG if accessible, independently review limits and report all provenance; preserve production resources/staging.
