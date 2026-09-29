/**
 * What this file does: Persists bulk assignment records and tenant-scoped assignment lookups.
 * What calls it: src/services/assignmentService.ts.
 * What it calls: Prisma assignment queries.
 * What a junior engineer would likely get wrong: Storing the assignment row but forgetting that actual learner impact happens through related enrollment rows.
 */
import type { AssignmentItemType } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";
import type { DbClient } from "@/types/database";

type CreateAssignmentInput = {
  organizationId: string;
  assignedByUserId: string;
  itemType: AssignmentItemType;
  courseId: string | null;
  learningPathId: string | null;
  title: string;
  isMandatory: boolean;
  dueDate: Date | null;
};

export async function createAssignment(input: CreateAssignmentInput, db: DbClient = prisma) {
  return db.assignment.create({
    data: input
  });
}

export async function findAssignmentById(organizationId: string, assignmentId: string, db: DbClient = prisma) {
  return db.assignment.findFirst({
    where: {
      // Cancels and follow-up writes must prove tenant ownership before mutating enrollments.
      organizationId,
      id: assignmentId
    }
  });
}

export async function cancelAssignment(organizationId: string, assignmentId: string, db: DbClient = prisma) {
  const result = await db.assignment.updateMany({
    where: { id: assignmentId, organizationId, status: "ACTIVE" },
    data: { status: "CANCELLED" }
  });
  if (result.count !== 1) return null;
  return findAssignmentById(organizationId, assignmentId, db);
}

// ⚠️ SENIOR NOTE: Assignment status alone does not revoke access; reviewers should verify related enrollment behavior anywhere cancellations are introduced.
