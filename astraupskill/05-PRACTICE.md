# Completion and assignment review exercises

Exercise one: submit a failing score to a fresh enrollment, then a passing score. Save the complete enrollment, certificate list and audit list. Submit another pass and then a failure. Predict which fields may change after the first completion and assert that the entire saved state remains equal afterward.

Exercise two: simulate an IN_PROGRESS read followed by an updateMany result with count zero. Confirm that no certificate or success audit is created. Inspect the production repository query and identify every predicate that must remain present. Explain why retrying an update by enrollment ID alone would undo the protection.

Exercise three: create a course assignment with isMandatory false and one valid assignee. Repeat with an unknown itemType, both target IDs, duplicate assignees, an impossible future calendar date and a string false. Distinguish runtime input validation from the later organization and published-course lookups.

Exercise four: replay upsertAssignmentEnrollment against a completed record using a different due date. Verify that status, score, completion time and certificate issue time do not reset. Cancel its assignment and explain why cancellation does not erase learning history. Then force the cancellation audit to fail and compare the complete transaction state.

Exercise five: add one month to January 31 at 23:45 UTC in 2024 and 2025. Preserve seconds and milliseconds. Contrast the expected February dates with native local setMonth rollover. Finally inspect the unique-index migration and write an upgrade plan that reviews existing duplicate enrollment IDs without silently deleting any certificate records.

## Goals and Checks

Each exercise above has an observable check:

| # | Goal | Check |
|---|---|---|
| 1 | Terminal completion is stable | After the first pass, `structuredClone(h.state)` equals the state after a later pass **and** a later fail. This is exactly the assertion in `tests/completion-workflows.test.ts:41-42`. |
| 2 | A conditional loser writes nothing | With `h.loseEnrollment = true` the call rejects with `status: 409` and the whole state is unchanged (`completion-workflows.test.ts:62-64`). The predicate you list matches `enrollmentRepository.ts:76`: `id`, `organizationId`, `userId`, `status`. |
| 3 | Schema rejects before any transaction | `h.transaction` is never called for the six bad patches (`completion-workflows.test.ts:74-77`). You can name which `superRefine` branch rejects each one (`src/lib/validation/assignmentSchemas.ts:20-51`). |
| 4 | Replay preserves history | `h.queries.find(q => q.upsert).upsert` deep-equals `{ dueDate }`, which proves the update branch carries nothing else (`completion-workflows.test.ts:82`; source `enrollmentRepository.ts:30-32`). |
| 5 | UTC clamping | `addMonths(new Date("2024-01-31T23:45:12.123Z"), 1)` gives `2024-02-29T23:45:12.123Z`, and the 2025 input gives `2025-02-28T23:45:12.123Z` (`completion-workflows.test.ts:95-96`). |

## Further exercises

**6. Manager-issued certificate.**
*Goal:* Show that a `COMPLIANCE_MANAGER` can complete another user's enrollment.
*Check:* Write a test that calls `submitAssessment(manager, "enrollment", 90)` against the fixture, where the enrollment's `userId` is the learner's. It resolves with `status: "COMPLETED"` and one certificate. The path is: `policies.ts:17` grants the permission, and the ownership guard at `enrollmentService.ts:39` only fires for `LEARNER`. The audit row records the manager as `actorUserId` (line 63), so the action is at least attributable.

**7. Unpublished learning path.**
*Goal:* Decide whether `createAssignment` should accept a learning path with `isPublished: false`.
*Check:* Confirm that `assignmentService.ts:66-76` checks only existence and non-empty `courses`, and never reads `learningPath.isPublished` (grep shows `isPublished` appears only in the schema, the validation schema, and the repository input type). Propose the one-line guard and where it goes.

**8. Lapsed certificates count as compliant.**
*Goal:* Predict how `summarizeEnrollments` classifies a `COMPLETED` enrollment whose `expiresAt` is in the past.
*Check:* It is not `OVERDUE`, and the expiring-soon branch requires `expiresAt >= now` (`complianceService.ts:25-29`), so it falls through to `compliantCount` (31-33). Because no code writes `EXPIRED`, a lapsed certificate keeps counting as compliant.

**9. Malformed JSON.**
*Goal:* Predict the status for `POST /api/assignments` with body `not json`.
*Check:* `parseJson` calls `request.json()` before `safeParse` (`src/lib/api/route.ts:15`). The `SyntaxError` is not an `AppError`, so `fromError` returns **500** `INTERNAL_SERVER_ERROR` (`src/lib/api/response.ts:33-41`).

## Source excerpt

From [src/lib/validation/assignmentSchemas.ts](../src/lib/validation/assignmentSchemas.ts).

```ts
export const createAssignmentSchema = z
  .object({
    title: z.string().trim().min(5).max(120),
    itemType: z.enum(["COURSE", "LEARNING_PATH"]),
    courseId: z.string().trim().min(1).nullable(),
    learningPathId: z.string().trim().min(1).nullable(),
    assigneeUserIds: z.array(z.string().trim().min(1)).min(1).max(100),
    isMandatory: z.boolean(),
    dueDate: z.string().datetime().nullable()
  })
  .superRefine((input, ctx) => {
    if (new Set(input.assigneeUserIds).size !== input.assigneeUserIds.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Assignees must be unique.", path: ["assigneeUserIds"] });
    }
    if ((input.itemType === "COURSE" && input.learningPathId !== null) || (input.itemType === "LEARNING_PATH" && input.courseId !== null)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Supply only the selected target id.", path: ["itemType"] });
    }
    if (input.dueDate && (!Number.isFinite(Date.parse(input.dueDate)) || new Date(input.dueDate).toISOString().slice(0,10) !== input.dueDate.slice(0,10))) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Due date must be a real calendar timestamp.", path: ["dueDate"] });
    }
    if (input.itemType === "COURSE" && !input.courseId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "courseId is required when assigning a course.",
        path: ["courseId"]
      });
    }

    if (input.itemType === "LEARNING_PATH" && !input.learningPathId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "learningPathId is required when assigning a learning path.",
        path: ["learningPathId"]
      });
    }

    if (input.dueDate && new Date(input.dueDate).getTime() <= Date.now()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Assignments must have a due date in the future.",
        path: ["dueDate"]
      });
    }
  });

export const cancelAssignmentSchema = z.object({
  assignmentId: z.string().trim().min(1)
});
```

## Course navigation

[README](README.md) / [01-CODEBASE-MAP](01-CODEBASE-MAP.md) / [02-CONCEPTS](02-CONCEPTS.md) / [03-WORKED-CHANGE](03-WORKED-CHANGE.md) / [04-TESTING-AND-DEBUGGING](04-TESTING-AND-DEBUGGING.md) / [05-PRACTICE](05-PRACTICE.md) / [06-SOLUTIONS-AND-REVIEW](06-SOLUTIONS-AND-REVIEW.md) / [07-TRACE-LAB](07-TRACE-LAB.md) / [VERIFICATION](VERIFICATION.md)
