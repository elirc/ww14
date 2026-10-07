# Testing Rationale

`tests/auth-permissions.test.ts` - `rejects a learner trying to create a course with 403`

This test matters because course creation is a privileged write and the frontend alone cannot be trusted to block it. The failure mode it guards against is classic: someone hides the button for learners, but the backend route still accepts the request. A more thorough production suite would test every protected permission boundary, not just one route, and would verify both `403` and `401` paths.

`tests/validation-boundary.test.ts` - `rejects assignments with a past due date`

This behavior matters because due dates shape compliance state immediately. If the API accepts past-dated assignments, the system can create instant overdue work and confuse reporting from the first insert. A stronger production suite would test bad combinations of `itemType`, `courseId`, `learningPathId`, oversized assignee lists, and time-zone edge cases around "future" dates.

`tests/status-transition.test.ts` - `rejects moving an expired enrollment directly to completed`

This test protects a subtle workflow bug: invalid state resurrection. Without it, a learner or admin could bypass the intended recertification path and make expired training appear compliant again. A fuller suite would cover every allowed and disallowed transition, plus the coupled certificate side effects for passing and failing assessments.

`tests/tenant-isolation.test.ts` - `includes organizationId when looking up a course by id`

This is the highest-severity safety test in the repo because the biggest real SaaS failure here is cross-tenant access through a guessed identifier. The test is intentionally small and direct: it verifies the repository includes `organizationId` in the query shape. A more production-grade suite would add integration tests that seed multiple tenants and prove no cross-tenant reads or writes can succeed through API routes or service calls.

`tests/completion-workflows.test.ts` — 17 cases across assessment, assignment, and date math

This is the largest and most valuable file in the suite. It imports the **real** services (`enrollmentService`, `assignmentService`) and the real repository functions. It mocks only `@/lib/db/prisma` (line 8), replacing `$transaction` with a fixture that:

- serializes transactions through a promise queue (`h.queue`, lines 34-36)
- hands each transaction a `structuredClone` of the state (a "draft")
- commits the draft only if the callback resolves

That last property is what makes the rollback assertions meaningful. When an audit insert throws, the draft is discarded and `h.state` stays byte-for-byte equal to the saved copy (lines 65-66, 90-93).

What it protects:

- Terminal completion: later passes and fails cannot change a `COMPLETED` row (lines 40-44).
- The conditional write predicate includes `id`, `organizationId`, `userId`, and the expected `status` (line 48).
- Malformed scores are rejected before any transaction opens (lines 50-52).
- Foreign owner gets 403, another tenant gets 404, and `EXPIRED` gets 409 (lines 53-57).
- One certificate and one audit come out of two fixture-serialized passes (58-61).
- A conditional loser and a late audit failure both leave state untouched (62-67, 90-93).
- Assignment schema rejections happen before any transaction (72-78).
- Replay updates only `dueDate` (79-83). Cancellation preserves history and rejects a repeat (84-89).
- UTC month clamping (94-99).

What it cannot protect:

- The "two concurrent passes" case is serialized by the fixture's queue, so it shows correct orchestration, not PostgreSQL behavior under a real race (the comment at line 33 says so).
- The fixture's `user.findMany`, `course.findFirst`, and `learningPath.findFirst` ignore their `where` arguments and always return the same rows (lines 25-27), so tenant filtering for assignees and targets is not exercised here.
- It never submits as a non-learner. A `COMPLIANCE_MANAGER` completing a learner's enrollment (`enrollmentService.ts:39-41` only guards `LEARNER`) goes untested.

A more complete production suite would run the same scenarios against a real PostgreSQL schema, with two connections racing the same enrollment, and would add the non-learner submission case as an explicit policy test, whichever way the policy is decided.
