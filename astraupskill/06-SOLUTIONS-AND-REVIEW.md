# Expected states and upgrade decisions

A failed fresh attempt becomes IN_PROGRESS without a certificate. The first passing attempt becomes COMPLETED and, when configured, receives one certificate and one assessment audit for that attempt. Later valid retries return the saved completed record. No score, issue time, completion time, expiry or event count changes. A malformed retry still fails validation before that terminal shortcut.

A conditional loser is a conflict. The repository returns null when updateMany affects no row, and the service stops before certificate or audit creation. The predicate contains enrollment ID, organization ID, learner ID and the expected nonterminal status. The code does not infer a successful mutation from an earlier read.

The assignment schema accepts a real boolean false. It rejects an unknown target kind, both IDs, missing selected ID and duplicate normalized assignees. Organization membership and published-course rules are then checked through transaction-bound repositories. Existing enrollment replay changes only the due date; assignment cancellation changes only the assignment lifecycle and its audit, retaining historical progress.

January 31 plus one month becomes February 29 in 2024 and February 28 in 2025, preserving UTC time and milliseconds. Null yields no expiry, whereas zero is rejected. A twelve-month leap-day anniversary clamps to February 28 when the destination year is not a leap year.

For migration review, group Certification rows by enrollmentId and identify duplicate groups before applying the unique index. Resolve them according to an explicit historical-data policy. The supplied SQL intentionally fails on duplicates instead of selecting a survivor or deleting evidence automatically.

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
