# Stable training completion and assignment history

This compliance learning demo assigns courses and learning paths to organization members, records assessment outcomes and issues certificates. The completed work makes successful completion a stable terminal event and keeps assignment changes from silently erasing learner history.

Previously, a completed enrollment could move back to IN_PROGRESS when a later failing score arrived. Its completion fields could be cleared while its certificate remained. A second passing score could instead create another certificate and replace dates. The completed service validates the direct score, reads enrollment and ownership inside its transaction, and returns an already completed record unchanged. A first completion uses a conditional organization, learner and expected-status update before issuing its certificate and audit.

A unique enrollmentId index now expresses one certificate per enrollment in the Prisma schema and an additive SQL migration. Existing duplicate records must be reviewed before applying that index; the migration deliberately does not delete history. No original database was changed by this delivery.

Assignment commands now validate the selected item type, exclusive target ID, unique assignees, real future due date and boolean flag. False remains false. Assignment expansion checks tenant-owned targets in the transaction, and enrollment upsert updates only the due date when the record already exists. Cancellation conditions its write on ACTIVE and commits its audit together while preserving linked learner progress and certificates.

The expiry helper uses UTC calendar months and clamps to the final day of the destination month. Null means no expiry; zero or malformed month counts are invalid. Assessment scores are still supplied by a trusted demo caller, so this is not a secure exam-grading implementation. Read the tests and verification limits with that distinction in mind.

## Source excerpt

From [src/services/serviceHelpers.ts](../src/services/serviceHelpers.ts).

```ts
export function addMonths(date: Date, months: number | null) {
  if (!Number.isFinite(date.getTime())) throw new ValidationError("Invalid certificate issue date.");
  if (months === null) return null;
  if (!Number.isSafeInteger(months) || months < 1 || months > 120) {
    throw new ValidationError("Recertification months must be 1 through 120 or null.");
  }
  const next = new Date(date);
  const day = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + months);
  const last = new Date(next);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  next.setUTCDate(Math.min(day, last.getUTCDate()));
  if (!Number.isFinite(next.getTime())) throw new ValidationError("Certificate expiry is out of range.");
  return next;
}

// ⚠️ SENIOR NOTE: Centralizing tenant-context rules reduces the chance of one service quietly becoming less strict than the others.
```

## Course navigation

[README](README.md) / [01-CODEBASE-MAP](01-CODEBASE-MAP.md) / [02-CONCEPTS](02-CONCEPTS.md) / [03-WORKED-CHANGE](03-WORKED-CHANGE.md) / [04-TESTING-AND-DEBUGGING](04-TESTING-AND-DEBUGGING.md) / [05-PRACTICE](05-PRACTICE.md) / [06-SOLUTIONS-AND-REVIEW](06-SOLUTIONS-AND-REVIEW.md) / [07-TRACE-LAB](07-TRACE-LAB.md) / [VERIFICATION](VERIFICATION.md)
