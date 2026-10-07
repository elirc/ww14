# Expected states and upgrade decisions

A failed fresh attempt becomes IN_PROGRESS without a certificate. The first passing attempt becomes COMPLETED and, when configured, receives one certificate and one assessment audit for that attempt. Later valid retries return the saved completed record. No score, issue time, completion time, expiry or event count changes. A malformed retry still fails validation before that terminal shortcut.

A conditional loser is a conflict. The repository returns null when updateMany affects no row, and the service stops before certificate or audit creation. The predicate contains enrollment ID, organization ID, learner ID and the expected nonterminal status. The code does not infer a successful mutation from an earlier read.

The assignment schema accepts a real boolean false. It rejects an unknown target kind, both IDs, missing selected ID and duplicate normalized assignees. Organization membership and published-course rules are then checked through transaction-bound repositories. Existing enrollment replay changes only the due date; assignment cancellation changes only the assignment lifecycle and its audit, retaining historical progress.

January 31 plus one month becomes February 29 in 2024 and February 28 in 2025, preserving UTC time and milliseconds. Null yields no expiry, whereas zero is rejected. A twelve-month leap-day anniversary clamps to February 28 when the destination year is not a leap year.

For migration review, group Certification rows by enrollmentId and identify duplicate groups before applying the unique index. Resolve them according to an explicit historical-data policy. The supplied SQL intentionally fails on duplicates instead of selecting a survivor or deleting evidence automatically.

## Solutions to exercises 6-9

**6.** The manager's call succeeds. To close it, either remove `COMPLIANCE_MANAGER` and `ORG_ADMIN` from `enrollments:submitAssessment`, or generalize the guard to `if (actor.userId !== enrollment.userId && !isProctor(actor))`. Make that an explicit "proctor" permission rather than a side effect of the role list.

**7.** Add `if (!learningPath.isPublished) throw new ValidationError("Assignments can only target published learning paths.")` after the not-found check at `assignmentService.ts:68-70`. The course-level publish check (79-83) still applies to every member course.

**8.** Count a `COMPLETED` row as compliant only when `expiresAt === null || expiresAt >= now`. Add a fourth bucket, "lapsed", for the rest, or introduce a job that writes `EXPIRED`.

**9.** Wrap `request.json()` in a try/catch that throws `ValidationError("Request body must be JSON.")`, which maps to 422.

## Senior review: findings across the repo

Found by reading this clone. None was reproduced by running the application.

| # | Severity | Location | Finding |
|---|---|---|---|
| 1 | High | `src/lib/permissions/policies.ts:17`, `src/services/enrollmentService.ts:39-41` | Non-learner roles with `enrollments:submitAssessment` can complete any learner's enrollment in their organization and trigger certificate issuance. |
| 2 | High (by design) | `src/app/api/enrollments/[enrollmentId]/attempt/route.ts:18-20` | The score is caller-supplied. A learner can post `{ "score": 100 }`. The course already documents this as a demo trust boundary. |
| 3 | Medium | `src/services/complianceService.ts:25-33` | Lapsed certificates (`expiresAt < now`) on `COMPLETED` rows count as compliant, because nothing transitions enrollments to `EXPIRED`. |
| 4 | Medium | `src/services/complianceService.ts:74,82` | The snapshot job hard-codes `"user_manager"` as the only team it summarizes. Other managers never get snapshots. |
| 5 | Medium | `src/services/assignmentService.ts:66-76` | Learning paths are assignable while `isPublished` is false. |
| 6 | Medium | `src/services/courseService.ts:69-84`, `src/repositories/courseRepository.ts:77-85` | Publish is check-then-act outside a transaction, and `publishCourse` updates by `id` only. Two concurrent publishes both pass the DRAFT check, both write, and both audit `course.published`. Compare the conditional `updateMany` pattern used for enrollments and assignments. |
| 7 | Low | `src/services/courseService.ts:42-52`, `src/services/learningPathService.ts:32-41,78-86` | Slug and sort-order uniqueness are checked by listing rows, then inserting. The database `@@unique` constraints (`schema.prisma:116,133,145-146`) are the real backstop, and a race surfaces as a Prisma error that `fromError` turns into 500, not 409. |
| 8 | Low | `src/lib/api/route.ts:15` | Malformed JSON bodies produce 500. |
| 9 | Low | `prisma/schema.prisma:193` | `@@unique([userId, courseId, assignmentId])` includes a nullable column. PostgreSQL treats NULLs as distinct, so it does not prevent duplicate `SELF_SERVE` enrollments for the same user and course. No self-serve endpoint exists yet. |
| 10 | Low | `src/services/complianceService.ts:18-19` | The 30-day threshold uses local-time `setDate`, while certificate expiry uses UTC (`serviceHelpers.ts:19-34`). This is inconsistent near day boundaries. |
| 11 | Info | `src/repositories/enrollmentRepository.ts:103-115` | `expirePastDueEnrollments` is never called, and it sets `OVERDUE`, not `EXPIRED`, despite its name. |
| 12 | Info | `src/lib/auth/session.ts:32` | Server-rendered pages fall back to the `manager` session when no header or cookie is present. |

## Test blind spots

- No test submits an assessment as a non-learner (finding 1).
- No test covers `courseService.publishCourse`, `learningPathService.addCourseToLearningPath`, or `complianceService`.
- `tests/auth-permissions.test.ts` covers one 403. There is no 401 test, even though `requireSession` is the only thing standing between an anonymous request and the services.
- The completion fixture's `user.findMany` always returns the learner (`completion-workflows.test.ts:25`), so assignee-ownership filtering is not exercised.

## Source excerpt

From [src/repositories/assignmentRepository.ts](../src/repositories/assignmentRepository.ts).

```ts
export async function cancelAssignment(organizationId: string, assignmentId: string, db: DbClient = prisma) {
  const result = await db.assignment.updateMany({
    where: { id: assignmentId, organizationId, status: "ACTIVE" },
    data: { status: "CANCELLED" }
  });
  if (result.count !== 1) return null;
  return findAssignmentById(organizationId, assignmentId, db);
}

// ⚠️ SENIOR NOTE: Assignment status alone does not revoke access; reviewers should verify related enrollment behavior anywhere cancellations are introduced.
```

## Source excerpt

From [src/repositories/enrollmentRepository.ts](../src/repositories/enrollmentRepository.ts).

```ts
export async function upsertAssignmentEnrollment(
  input: UpsertAssignmentEnrollmentInput,
  db: DbClient = prisma
) {
  return db.enrollment.upsert({
    where: {
      userId_courseId_assignmentId: {
        userId: input.userId,
        courseId: input.courseId,
        assignmentId: input.assignmentId
      }
    },
    update: {
      dueDate: input.dueDate
    },
    create: {
      organizationId: input.organizationId,
      userId: input.userId,
      courseId: input.courseId,
      assignmentId: input.assignmentId,
      dueDate: input.dueDate,
      source: "ASSIGNED"
    }
  });
}

export async function findEnrollmentById(
  organizationId: string,
  enrollmentId: string,
  db: DbClient = prisma
) {
  return db.enrollment.findFirst({
    where: {
      // Learner progress is tenant-owned and should be filtered before any state transition logic runs.
      organizationId,
      id: enrollmentId
    },
    include: {
      course: true,
      user: true,
```

## Course navigation

[README](README.md) / [01-CODEBASE-MAP](01-CODEBASE-MAP.md) / [02-CONCEPTS](02-CONCEPTS.md) / [03-WORKED-CHANGE](03-WORKED-CHANGE.md) / [04-TESTING-AND-DEBUGGING](04-TESTING-AND-DEBUGGING.md) / [05-PRACTICE](05-PRACTICE.md) / [06-SOLUTIONS-AND-REVIEW](06-SOLUTIONS-AND-REVIEW.md) / [07-TRACE-LAB](07-TRACE-LAB.md) / [VERIFICATION](VERIFICATION.md)
