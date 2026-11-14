# Bounded sustained chat HTTP load Implementation Plan

Goal: collect a current-only3minute chat workload with backend-JVM CPU/heap and sampled Windows process memory, separating client CPU.
Architecture: dedicated opt-in Spring UUID H2/loopback test,4owners×12chats/1680seed messages. Existing Node fetch client paced1operation/s per worker: list/head/idle delta/send/read.20s warmup+180s measured+20s idle and recovery. PowerShell Get-Process sampler reads only the known test JVM PID; owned target files, no working services or new dependencies.

- [x] Implement isolated test/client/read-only process sampler with bounded child cleanup and numeric-only reports.
- [x] Validate endpoints/persisted counts, phase CPU/GC/heap and RSS/private-byte samples; dedicated run with no concurrent benchmarks.
- [x] Independently review/verify raw, run normal regression with load opt-in skipped, document workload/provenance/limits and scoped checkpoint. Not production capacity, leak proof or paired baseline.
