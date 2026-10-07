# Accepted checks and deployment limits

The accepted records below identify terminal test, type-check, Prisma-generation and production-build results. Test counts come from the runner's actual total. Failed setup or validation attempts remain in the campaign logs and are excluded from the passing evidence. The final checks must correspond to the final source and generated Prisma relation types.

The service tests exercise real repository calls with a Prisma-shaped cloned transaction fixture. They establish direct validation, actor scope, conditional write predicates, stable terminal behavior, certificate and audit sequencing, rollback, assignment replay preservation and UTC month clamping. The fixture serializes its paired calls; it is not evidence of a live PostgreSQL concurrent transaction schedule.

Prisma generation also exposed missing inverse Course relations for assignments and certifications; those collection fields are now declared. They do not add database columns.

The schema now models a single optional certification on an enrollment and a unique enrollmentId on Certification. The additive migration creates the corresponding unique index. On an existing installation, baseline its existing schema before introducing this migration and review any duplicate certificates first. The migration does not delete or merge history. For a new disposable development database, the current schema can be created with the project's normal setup procedure. No original database was reset or upgraded here.

Completion is terminal for this submission endpoint. EXPIRED enrollments still require a separate reassignment or recertification path; cancellation retains linked learning history. Null recertificationMonths means no expiry, and positive integer values are bounded at 120 months.

The submitted score remains a demo trust boundary. Validation prevents malformed values but does not prove a learner earned that score. Secure assessment would require server-owned questions, answer evaluation and attempt authorization beyond this change. Preserve that limitation with the exact source snapshots and accepted verification evidence.

## Source excerpt

From [prisma/migrations/202609190001_one_certificate_per_enrollment/migration.sql](../prisma/migrations/202609190001_one_certificate_per_enrollment/migration.sql).

```sql
-- Additive upgrade. Existing duplicate enrollmentId values must be reviewed before applying.
-- This intentionally fails instead of deleting historical certification records.
CREATE UNIQUE INDEX "Certification_enrollmentId_key" ON "Certification"("enrollmentId");
```

## Source excerpt

From [src/services/enrollmentService.ts](../src/services/enrollmentService.ts).

```ts
export function transitionEnrollmentStatus(
  currentStatus: EnrollmentStatus,
  passedAssessment: boolean
): "IN_PROGRESS" | "COMPLETED" {
  if (currentStatus === "EXPIRED") {
    throw new ConflictError("Expired enrollments cannot transition directly to completed.");
  }

  if (currentStatus === "COMPLETED") return "COMPLETED";
  if (!["NOT_STARTED", "IN_PROGRESS", "OVERDUE"].includes(currentStatus)) throw new ConflictError("Unknown enrollment status.");
  return passedAssessment ? "COMPLETED" : "IN_PROGRESS";
}

export async function submitAssessment(actor: ActorSession, enrollmentId: string, score: number) {
  requirePermission(actor, "enrollments:submitAssessment");
  const organizationId = requireActorOrganization(actor);
  score = submitAssessmentSchema.parse({ score }).score;
  if (!enrollmentId.trim()) throw new ValidationError("Enrollment id is required.");
```

## Course navigation

[README](README.md) / [01-CODEBASE-MAP](01-CODEBASE-MAP.md) / [02-CONCEPTS](02-CONCEPTS.md) / [03-WORKED-CHANGE](03-WORKED-CHANGE.md) / [04-TESTING-AND-DEBUGGING](04-TESTING-AND-DEBUGGING.md) / [05-PRACTICE](05-PRACTICE.md) / [06-SOLUTIONS-AND-REVIEW](06-SOLUTIONS-AND-REVIEW.md) / [07-TRACE-LAB](07-TRACE-LAB.md) / [VERIFICATION](VERIFICATION.md)

## Recorded command evidence

The original run reported that the full suite passed **21 tests**. Counts refer to tests, not commands. The committed JSON records contain exit codes and timings but not test counts, and the `.log` files they name were not committed. You can still check the number against the source: `tests/completion-workflows.test.ts` has 12 `it` blocks plus one `it.each` over 5 scores (17 cases), and the other four test files have one case each, which gives 21. Nothing in this table was re-run for the current documentation revision. The runs were recorded on 2026-09-19 in a staging directory (`cwd` in each JSON), not in this clone.

| Check | Exact command arguments | Exit | Evidence |
|---|---|---:|---|
| `resume14-tests-03` | `["npm.cmd", "test", "--", "--maxWorkers=1", "--testTimeout=30000"]` | 0 | [record](evidence/resume14-tests-03.json), log `resume14-tests-03.log` (not committed) |
| `resume14-types-02` | `["npm.cmd", "run", "typecheck"]` | 0 | [record](evidence/resume14-types-02.json), log `resume14-types-02.log` (not committed) |
| `resume14-build-01` | `["npm.cmd", "run", "build"]` | 0 | [record](evidence/resume14-build-01.json), log `resume14-build-01.log` (not committed) |
| `resume14-generate-02` | `["node", "node_modules/prisma/build/index.js", "generate"]` | 0 | [record](evidence/resume14-generate-02.json), log `resume14-generate-02.log` (not committed) |
