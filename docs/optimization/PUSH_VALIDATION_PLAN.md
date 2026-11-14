# Push validation regression plan

Goal: reproduce invalid client subscriptions returning500 rather than400, preserve valid subscriptions and ownership behavior.
Scope: existing validation only, no new crypto/URL policy/config or delivery changes. Test profile/H2 transactional synthetic records; sendTest suppressed by existing spy.
- [x] RED: missing keys/endpoint/key material, HTTP endpoint and oversized fields must400, without changing persisted valid subscription.
- [x] Minimal domain BadRequestException in existing validation branches; no blanket IllegalArgumentException handler and no change to unconfigured server failure.
- [x] Focused/full regression, independent review, evidence/scoped checkpoint. No working Docker/DB/data/deployment.
