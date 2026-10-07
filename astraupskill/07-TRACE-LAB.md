# Trace cancellation without erasing learner history

Start with an administrator or compliance manager in an organization and an ACTIVE assignment. Its linked enrollment has already completed and owns a certificate. The cancellation service first applies the existing capability map, derives organizationId from the session and parses the assignment ID.

Inside the transaction, findAssignmentById scopes the lookup to that organization. A missing row becomes not found without any mutation. A non-ACTIVE assignment becomes a conflict. For an active row, the repository repeats organization, ID and ACTIVE in its updateMany predicate. That condition decides whether this request is still allowed to make the transition.

On success, the repository rereads the assignment through the same scoped client. The service records assignment.cancelled in the transaction and returns the updated row. It does not call enrollment expiry or certificate deletion. Cancellation stops the assignment record while preserving the learner's completed work as a historical fact.

Now arrange a final audit failure. The fixture must show the assignment change was attempted, then restore the entire previous graph. A partially canceled assignment without its audit should not remain. Repeat the successful cancellation and confirm that a second request fails the ACTIVE check rather than creating another cancellation event.

Finish by replaying the enrollment upsert with a new due date. Its update branch contains only dueDate, so completion remains intact. This separates assignment administration from assessment lifecycle instead of letting either operation reset the other's history through a convenient but overly broad update object.

## Prediction table

Fill in the last two columns before you read `tests/completion-workflows.test.ts:84-93`.

| Scenario | First failing line | Status | State after |
|---|---|---|---|
| Cancel an ACTIVE assignment | none | 200 | assignment CANCELLED, one `assignment.cancelled` audit, enrollment and certificate unchanged |
| Cancel again | `assignmentService.ts:140` (`status !== "ACTIVE"`) | 409 | unchanged |
| Cancel, but the conditional write loses | `assignmentService.ts:142` (`updated` is null) | 409 | unchanged |
| Cancel, but the audit insert throws | `auditLogRepository.createAuditLog` | 500 (a plain `Error`, so `fromError` returns 500) | the transaction rolls back, so the assignment stays ACTIVE |
| Cancel an assignment from another org | `assignmentService.ts:139` (scoped read returns null) | 404 | unchanged |
| Cancel as `LEARNER` | `requirePermission` (`assignmentService.ts:134`) | 403 | unchanged |

**Check:** Rows 1-4 correspond to the two test cases at lines 84-89 and 90-93. In the test, the "audit throws" case asserts a rejection whose message is `"audit down"`. The 500 status comes from reading `src/lib/api/response.ts:33-41`. The test calls the service directly, so it never sees an HTTP status. Rows 5 and 6 are not covered by any test. Write them.

## Source excerpt

From [src/services/assignmentService.ts](../src/services/assignmentService.ts).

```ts
export async function cancelAssignment(actor: ActorSession, assignmentId: string) {
  requirePermission(actor, "assignments:cancel");
  const organizationId = requireActorOrganization(actor);
  assignmentId = cancelAssignmentSchema.parse({ assignmentId }).assignmentId;
  return prisma.$transaction(async (tx) => {
    const assignment = await assignmentRepository.findAssignmentById(organizationId, assignmentId, tx);
    if (!assignment) throw new NotFoundError("Assignment not found.");
    if (assignment.status !== "ACTIVE") throw new ConflictError("Only active assignments can be cancelled.");
    const updated = await assignmentRepository.cancelAssignment(organizationId, assignmentId, tx);
    if (!updated) throw new ConflictError("Assignment changed; refresh before cancelling again.");
    // Cancellation stops the assignment record; existing learner progress and certificates remain historical facts.
    await auditLogRepository.createAuditLog({ organizationId, actorUserId: actor.userId,
      action: "assignment.cancelled", targetType: "assignment", targetId: updated.id }, tx);
    return updated;
  });
}
```

## Course navigation

[README](README.md) / [01-CODEBASE-MAP](01-CODEBASE-MAP.md) / [02-CONCEPTS](02-CONCEPTS.md) / [03-WORKED-CHANGE](03-WORKED-CHANGE.md) / [04-TESTING-AND-DEBUGGING](04-TESTING-AND-DEBUGGING.md) / [05-PRACTICE](05-PRACTICE.md) / [06-SOLUTIONS-AND-REVIEW](06-SOLUTIONS-AND-REVIEW.md) / [07-TRACE-LAB](07-TRACE-LAB.md) / [VERIFICATION](VERIFICATION.md)
