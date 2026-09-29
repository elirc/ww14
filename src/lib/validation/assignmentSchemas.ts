/**
 * What this file does: Validates assignment payloads, including bulk assignment inputs and due-date rules.
 * What calls it: src/app/api/assignments/route.ts.
 * What it calls: Zod only.
 * What a junior engineer would likely get wrong: Letting past due dates through and assuming downstream business logic will clean it up.
 */
import { z } from "zod";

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
