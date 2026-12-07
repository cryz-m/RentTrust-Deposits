# Issue #77 rate-limiting dependency

Rate limiting for public deposit endpoints is intentionally **not** implemented on
`fix/issue-77-public-api-hardening`.

PR #92 adds `frontend/lib/rate-limit.ts` (edge-compatible fixed-window limiter),
its middleware enforcement, tests, and the `docs/security/rate-limiting.md`
runbook. It is not part of this branch's base, so duplicating it here would create
two competing implementations.

Before this PR can close issue #77, rebase it after #92 (or merge #92 first) and
confirm the public deposit routes and admin MFA endpoints are included in the
rate-limit route policy. This branch covers slug expiration, admin case scoping,
admin MFA, and admin audit events only.
