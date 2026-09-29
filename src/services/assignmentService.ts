/**
 * What this file does: Expands bulk assignments into learner enrollments with tenant-safe target resolution and audit logging.
 * What calls it: src/app/api/assignments/route.ts and src/app/api/assignments/[assignmentId]/route.ts.
 * What it calls: Permission helpers, repositories, and Prisma transactions.
 * What a junior engineer would likely get wrong: Creating the assignment row and forgetting the transaction that keeps related enrollment rows in sync.
 */
import { AssignmentItemType } from "@prisma/client";

import { ConflictError, NotFoundError, ValidationError } from "@/lib/api/errors";
import { createAssignmentSchema, cancelAssignmentSchema } from "@/lib/validation/assignmentSchemas";
import { prisma } from "@/lib/db/prisma";
import { requirePermission } from "@/lib/permissions/requirePermission";
import * as assignmentRepository from "@/repositories/assignmentRepository";
import * as auditLogRepository from "@/repositories/auditLogRepository";
import * as courseRepository from "@/repositories/courseRepository";
import * as enrollmentRepository from "@/repositories/enrollmentRepository";
import * as learningPathRepository from "@/repositories/learningPathRepository";
import * as userRepository from "@/repositories/userRepository";
import { requireActorOrganization } from "@/services/serviceHelpers";
import type { ActorSession } from "@/types/auth";

type CreateAssignmentInput = {
  title: string;
  itemType: AssignmentItemType;
  courseId: string | null;
  learningPathId: string | null;
  assigneeUserIds: string[];
  isMandatory: boolean;
  dueDate: string | null;
};

export async function createAssignment(actor: ActorSession, input: CreateAssignmentInput) {
  requirePermission(actor, "assignments:create");
  const organizationId = requireActorOrganization(actor);
  input = createAssignmentSchema.parse(input);
  return prisma.$transaction(async (tx) => {
  const users = await userRepository.findUsersByIds(organizationId, input.assigneeUserIds, tx);

  if (users.length !== input.assigneeUserIds.length) {
    throw new ValidationError("Every assignee must belong to the actor's organization and be active.");
  }

  let courseIds: string[] = [];

  if (input.itemType === AssignmentItemType.COURSE) {
    if (!input.courseId) {
      throw new ValidationError("courseId is required for course assignments.");
    }

    const course = await courseRepository.findCourseById(organizationId, input.courseId, tx);

    if (!course) {
      throw new NotFoundError("Course not found.");
    }

    if (course.status !== "PUBLISHED") {
      throw new ValidationError("Assignments can only target published courses.");
    }

    courseIds = [course.id];
  } else {
    if (!input.learningPathId) {
      throw new ValidationError("learningPathId is required for learning path assignments.");
    }

    const learningPath = await learningPathRepository.findLearningPathById(organizationId, input.learningPathId, tx);

    if (!learningPath) {
      throw new NotFoundError("Learning path not found.");
    }

    if (!learningPath.courses.length) {
      throw new ValidationError("Learning paths must contain at least one course before assignment.");
    }

    courseIds = learningPath.courses.map((entry) => entry.courseId);
  }

  const publishedCourses = await courseRepository.findPublishedCoursesByIds(organizationId, courseIds, tx);

  if (publishedCourses.length !== courseIds.length) {
    throw new ValidationError("Assignments may only expand to published courses inside the same organization.");
  }

  const dueDate = input.dueDate ? new Date(input.dueDate) : null;

    const assignment = await assignmentRepository.createAssignment(
      {
        organizationId,
        assignedByUserId: actor.userId,
        itemType: input.itemType,
        courseId: input.courseId,
        learningPathId: input.learningPathId,
        title: input.title,
        isMandatory: input.isMandatory,
        dueDate
      },
      tx
    );

    for (const user of users) {
      for (const courseId of courseIds) {
        // Assignment expansion is transactional so the stored assignment never diverges from the learner enrollments it promises.
        await enrollmentRepository.upsertAssignmentEnrollment(
          {
            organizationId,
            userId: user.id,
            courseId,
            assignmentId: assignment.id,
            dueDate
          },
          tx
        );
      }
    }

    await auditLogRepository.createAuditLog(
      {
        organizationId,
        actorUserId: actor.userId,
        action: "assignment.created",
        targetType: "assignment",
        targetId: assignment.id,
        metadataJson: JSON.stringify({ assigneeCount: users.length, courseCount: courseIds.length })
      },
      tx
    );

    return assignment;
  });
}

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
