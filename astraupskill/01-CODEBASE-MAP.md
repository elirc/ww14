# Trace assessment and bulk-assignment commands

submitAssessment in enrollmentService.ts owns the completion workflow. It applies the existing permission map, obtains the actor organization and parses the direct score before opening a transaction. Inside that transaction, findEnrollmentById includes organizationId next to the enrollment ID. Learner ownership is checked before terminal status is returned, so a completed record does not become an authorization shortcut.

updateEnrollmentAttempt in enrollmentRepository.ts carries organization, enrollment, user and expected status into updateMany. Count zero is a stale-command conflict; the service does not fall back to an unrestricted update. A successful result is reread through the scoped repository. Certificate creation and the assessment audit follow within the same transaction.

assignmentService.ts parses a strict direct command and resolves users, courses and learning paths using the transaction client. It preserves the existing published-course and organization checks, then expands the assignment to enrollment records. The upsert update branch changes only dueDate, preserving status, assessment score and completion evidence.

cancelAssignment performs its scoped lookup, ACTIVE check, conditional update and audit in one transaction. Linked enrollments are deliberately retained. This cancellation policy concerns the assignment record, not revocation of historical learning or certificates.

serviceHelpers.ts contains the shared actor-organization guard and UTC month-clamping function. The Prisma schema and additive migration define the persistence uniqueness boundary. Both application orchestration and database constraints matter; a service test alone cannot demonstrate that an index has been deployed.

## File-and-line map

| Concern | File:lines |
|---|---|
| Route entry for assessments | `src/app/api/enrollments/[enrollmentId]/attempt/route.ts:16-22`: `requireSession`, `parseJson(submitAssessmentSchema)`, then the service |
| Permission map | `src/lib/permissions/policies.ts:9-19` |
| Permission plus org-membership guard | `src/lib/permissions/requirePermission.ts:11-19` |
| Transition table | `src/services/enrollmentService.ts:18-29` (`transitionEnrollmentStatus`) |
| Assessment workflow | `src/services/enrollmentService.ts:31-68` |
| Conditional enrollment write | `src/repositories/enrollmentRepository.ts:63-81` |
| Certificate insert | `src/repositories/certificationRepository.ts:19-23` |
| Assignment create / cancel | `src/services/assignmentService.ts:32-131` / `133-148` |
| Conditional assignment cancel | `src/repositories/assignmentRepository.ts:39-46` |
| Replay-safe upsert | `src/repositories/enrollmentRepository.ts:18-42`. The update branch is lines 30-32 |
| UTC month math | `src/services/serviceHelpers.ts:19-34` |
| One certificate per enrollment | `prisma/schema.prisma:191` (`certification Certification?`) and `:203` (`enrollmentId String @unique`), plus the migration SQL |
| Error-to-HTTP mapping | `src/lib/api/response.ts:19-42`. `AppError` subclasses are in `src/lib/api/errors.ts` (401/403/404/409/422) |

**Exercise.** *Goal:* For a `LEARNER` posting a passing score to their own `NOT_STARTED` enrollment, list every database call in order. *Check:* `enrollment.findFirst` (scoped read), `enrollment.updateMany` (conditional), `enrollment.findFirst` (re-read inside `updateEnrollmentAttempt`, line 80), `certification.create`, `auditLog.create`. All five run on the same transaction client `tx`.

## Source excerpt

From [src/repositories/enrollmentRepository.ts](../src/repositories/enrollmentRepository.ts).

```ts
export async function updateEnrollmentAttempt(
  scope: { organizationId: string; enrollmentId: string; userId: string; expectedStatus: "NOT_STARTED" | "IN_PROGRESS" | "OVERDUE" | "EXPIRED" },
  data: {
    status: "IN_PROGRESS" | "COMPLETED";
    startedAt: Date;
    completedAt: Date | null;
    expiresAt: Date | null;
    certificateIssuedAt: Date | null;
    lastAssessmentScore: number;
  },
  db: DbClient = prisma
) {
  const result = await db.enrollment.updateMany({
    where: { id: scope.enrollmentId, organizationId: scope.organizationId, userId: scope.userId, status: scope.expectedStatus },
    data
  });
  if (result.count !== 1) return null;
  return findEnrollmentById(scope.organizationId, scope.enrollmentId, db);
}

export async function listEnrollmentsForUsers(
  organizationId: string,
  userIds: string[],
  db: DbClient = prisma
) {
  return db.enrollment.findMany({
    where: {
      // Manager reporting joins are a classic data leak hotspot, so the tenant filter stays at the repository boundary.
      organizationId,
      userId: { in: userIds }
    },
    include: {
      user: true,
      course: true,
      certification: true
    },
    orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }]
  });
}

export async function expirePastDueEnrollments(organizationId: string, now: Date, db: DbClient = prisma) {
  return db.enrollment.updateMany({
    where: {
      // Background jobs must still be tenant-scoped even when they are system initiated.
      organizationId,
      dueDate: { lt: now },
      status: { in: ["NOT_STARTED", "IN_PROGRESS", "OVERDUE"] }
    },
```

## Course navigation

[README](README.md) / [01-CODEBASE-MAP](01-CODEBASE-MAP.md) / [02-CONCEPTS](02-CONCEPTS.md) / [03-WORKED-CHANGE](03-WORKED-CHANGE.md) / [04-TESTING-AND-DEBUGGING](04-TESTING-AND-DEBUGGING.md) / [05-PRACTICE](05-PRACTICE.md) / [06-SOLUTIONS-AND-REVIEW](06-SOLUTIONS-AND-REVIEW.md) / [07-TRACE-LAB](07-TRACE-LAB.md) / [VERIFICATION](VERIFICATION.md)
