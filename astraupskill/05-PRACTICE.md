# Completion and assignment review exercises

Exercise one: submit a failing score to a fresh enrollment, then a passing score. Save the complete enrollment, certificate list and audit list. Submit another pass and then a failure. Predict which fields may change after the first completion and assert that the entire saved state remains equal afterward.

Exercise two: simulate an IN_PROGRESS read followed by an updateMany result with count zero. Confirm that no certificate or success audit is created. Inspect the production repository query and identify every predicate that must remain present. Explain why retrying an update by enrollment ID alone would undo the protection.

Exercise three: create a course assignment with isMandatory false and one valid assignee. Repeat with an unknown itemType, both target IDs, duplicate assignees, an impossible future calendar date and a string false. Distinguish runtime input validation from the later organization and published-course lookups.

Exercise four: replay upsertAssignmentEnrollment against a completed record using a different due date. Verify that status, score, completion time and certificate issue time do not reset. Cancel its assignment and explain why cancellation does not erase learning history. Then force the cancellation audit to fail and compare the complete transaction state.

Exercise five: add one month to January 31 at 23:45 UTC in 2024 and 2025. Preserve seconds and milliseconds. Contrast the expected February dates with native local setMonth rollover. Finally inspect the unique-index migration and write an upgrade plan that reviews existing duplicate enrollment IDs without silently deleting any certificate records.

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
