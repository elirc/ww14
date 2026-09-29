# Terminal events, conditional writes and UTC month clamping

Completion is an event with durable historical meaning. Once an enrollment is COMPLETED, valid repeated assessment requests return the saved record without changing its score, dates, certificate or audit count. Validation still runs first, and actor scope still applies. Terminal idempotency is not permission to accept malformed commands or reveal another learner's record.

The transition policy is explicit: NOT_STARTED, IN_PROGRESS and OVERDUE can become IN_PROGRESS after a failed score or COMPLETED after a passing score. COMPLETED stays COMPLETED. EXPIRED rejects this submission path and requires a separate reassignment or recertification workflow. Unknown statuses fail rather than silently joining an allowed branch.

A read followed by an unconditional update cannot establish one winner. updateMany repeats organization, user and expected status at the mutation boundary. Once one passing request changes the row to COMPLETED, another request holding an earlier status cannot match. Certificate and audit writes occur only after a successful update, and the unique enrollmentId index adds a database-level backstop.

Calendar months are not fixed day counts and local setMonth can overflow January 31 into March. addMonths temporarily selects UTC day one, advances the month, determines its final day and restores the smaller of the original day and that limit. UTC time-of-day and milliseconds remain unchanged. Positive integer months from one through 120 are accepted; null explicitly means no expiry.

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

## Source excerpt

From [prisma/migrations/202609190001_one_certificate_per_enrollment/migration.sql](../prisma/migrations/202609190001_one_certificate_per_enrollment/migration.sql).

```sql
-- Additive upgrade. Existing duplicate enrollmentId values must be reviewed before applying.
-- This intentionally fails instead of deleting historical certification records.
CREATE UNIQUE INDEX "Certification_enrollmentId_key" ON "Certification"("enrollmentId");
```

## Course navigation

[README](README.md) / [01-CODEBASE-MAP](01-CODEBASE-MAP.md) / [02-CONCEPTS](02-CONCEPTS.md) / [03-WORKED-CHANGE](03-WORKED-CHANGE.md) / [04-TESTING-AND-DEBUGGING](04-TESTING-AND-DEBUGGING.md) / [05-PRACTICE](05-PRACTICE.md) / [06-SOLUTIONS-AND-REVIEW](06-SOLUTIONS-AND-REVIEW.md) / [07-TRACE-LAB](07-TRACE-LAB.md) / [VERIFICATION](VERIFICATION.md)
