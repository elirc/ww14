# Commit completion, certificate and audit together

Begin with an IN_PROGRESS enrollment that awards a certificate. The service reads it inside the transaction and verifies learner ownership. It validates the stored passing-score rule, compares the accepted submitted score, computes the next state and derives expiry from the course's recertification configuration.

The repository receives the expected status from that scoped read. Its conditional update writes completion fields, the original-or-new startedAt, the score and certificate issue time only if the row still matches. Count zero produces a conflict before certificate or audit creation. The caller must refresh instead of forcing the stale write through.

After a winning update, createCertification stores the issue time and expiry for that specific enrollment. createAuditLog records the submitted score and pass result in the same transaction. A failure in either later operation rolls back the enrollment change as well, avoiding a completed row without its intended certificate or audit.

A later valid request finds COMPLETED after its scope checks and returns immediately. Even a failing score cannot reverse the historical completion. The saved score is the score that completed the enrollment, not the latest retry value.

The fixture tests invoke actual service and repository functions. They check the query predicate, stable retries, a conditional loser and a final audit failure. Their cloned-state transaction model is explicit; a separately serialized fixture test demonstrates orchestration but is not presented as a live PostgreSQL race.

## Source excerpt

From [src/services/enrollmentService.ts](../src/services/enrollmentService.ts).

```ts
export async function submitAssessment(actor: ActorSession, enrollmentId: string, score: number) {
  requirePermission(actor, "enrollments:submitAssessment");
  const organizationId = requireActorOrganization(actor);
  score = submitAssessmentSchema.parse({ score }).score;
  if (!enrollmentId.trim()) throw new ValidationError("Enrollment id is required.");
  return prisma.$transaction(async (tx) => {
    const enrollment = await enrollmentRepository.findEnrollmentById(organizationId, enrollmentId, tx);
    if (!enrollment) throw new NotFoundError("Enrollment not found.");
    if (actor.role === "LEARNER" && actor.userId !== enrollment.userId) {
      throw new ForbiddenError("Learners may only submit assessments for their own enrollments.");
    }
    // Completion is terminal: retries cannot change score, issue time, expiry or certificate.
    if (enrollment.status === "COMPLETED") return enrollment;
    if (!Number.isInteger(enrollment.course.passingScore) || enrollment.course.passingScore < 0 || enrollment.course.passingScore > 100) {
      throw new ValidationError("Invalid stored passing score.");
    }
    const passedAssessment = score >= enrollment.course.passingScore;
    const nextStatus = transitionEnrollmentStatus(enrollment.status, passedAssessment);
    const now = new Date();
    const expiresAt = passedAssessment && enrollment.course.awardsCertificate
      ? addMonths(now, enrollment.course.recertificationMonths) : null;
    const updated = await enrollmentRepository.updateEnrollmentAttempt(
      { organizationId, enrollmentId: enrollment.id, userId: enrollment.userId, expectedStatus: enrollment.status },
      { status: nextStatus, startedAt: enrollment.startedAt ?? now,
        completedAt: passedAssessment ? now : null, expiresAt,
        certificateIssuedAt: passedAssessment && enrollment.course.awardsCertificate ? now : null,
        lastAssessmentScore: score }, tx);
    if (!updated) throw new ConflictError("Enrollment changed; refresh before submitting again.");
    if (passedAssessment && enrollment.course.awardsCertificate) {
      await certificationRepository.createCertification({ organizationId, userId: enrollment.userId,
        courseId: enrollment.courseId, enrollmentId: enrollment.id, issuedAt: now, expiresAt }, tx);
    }
    await auditLogRepository.createAuditLog({ organizationId, actorUserId: actor.userId,
      action: "enrollment.assessmentSubmitted", targetType: "enrollment", targetId: enrollment.id,
      metadataJson: JSON.stringify({ score, passedAssessment }) }, tx);
    return updated;
  });
}
```

## Course navigation

[README](README.md) / [01-CODEBASE-MAP](01-CODEBASE-MAP.md) / [02-CONCEPTS](02-CONCEPTS.md) / [03-WORKED-CHANGE](03-WORKED-CHANGE.md) / [04-TESTING-AND-DEBUGGING](04-TESTING-AND-DEBUGGING.md) / [05-PRACTICE](05-PRACTICE.md) / [06-SOLUTIONS-AND-REVIEW](06-SOLUTIONS-AND-REVIEW.md) / [07-TRACE-LAB](07-TRACE-LAB.md) / [VERIFICATION](VERIFICATION.md)
