# Registration UI acceptance Implementation Plan

Goal: close local registration/verification UI gap with actual API and mock mail transport.
Architecture: separate opt-in RegistrationBrowserHttpTest Spring context with forced UUID H2/test profile, synthetic uploads and Mockito EmailService. Synthetic code is handed to Node via owned temporary target file and removed in finally; never logged. No SMTP/production credentials.

- [x] Implement isolated Java fixture/mail capture and real UI register→bad code→verify→first login.
- [x] Verify persisted emailVerified/password hash, mail invocation, child cleanup and missing API/page errors.
- [x] Targeted/full checks, document exact proof and remaining SMTP/device/resend/expiry limits; preserve application/Docker/DB/Push/SSE and staging.
