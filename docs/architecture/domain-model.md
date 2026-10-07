# Domain Model

```mermaid
erDiagram
  Organization ||--o{ User : has
  Organization ||--o{ Course : owns
  Organization ||--o{ LearningPath : owns
  Organization ||--o{ Assignment : owns
  Organization ||--o{ Enrollment : owns
  Organization ||--o{ Certification : owns
  Organization ||--o{ ComplianceSnapshot : owns
  User ||--o{ User : manages
  User ||--o{ Course : authors
  User ||--o{ Assignment : creates
  User ||--o{ Enrollment : takes
  User ||--o{ Certification : receives
  Course ||--o{ LearningPathCourse : included_in
  LearningPath ||--o{ LearningPathCourse : includes
  Assignment ||--o{ Enrollment : expands_into
  Course ||--o{ Enrollment : assigned_for
  Enrollment ||--o| Certification : issues
```

Entities:

- `Organization`
  Schema: `prisma/schema.prisma` model `Organization`
  Primary service owner: tenant boundary is enforced across services through `src/services/serviceHelpers.ts` and repository `organizationId` filters.

- `User`
  Schema: `prisma/schema.prisma` model `User`
  Primary service owner: `src/services/complianceService.ts` uses manager relationships, and `src/services/assignmentService.ts` validates assignees through `src/repositories/userRepository.ts`.

- `Course`
  Schema: `prisma/schema.prisma` model `Course`
  Primary service owner: `src/services/courseService.ts`

- `LearningPath`
  Schema: `prisma/schema.prisma` model `LearningPath`
  Primary service owner: `src/services/learningPathService.ts`

- `LearningPathCourse`
  Schema: `prisma/schema.prisma` model `LearningPathCourse`
  Primary service owner: `src/services/learningPathService.ts`

- `Assignment`
  Schema: `prisma/schema.prisma` model `Assignment`
  Primary service owner: `src/services/assignmentService.ts`

- `Enrollment`
  Schema: `prisma/schema.prisma` model `Enrollment`
  Primary service owner: `src/services/assignmentService.ts` creates assigned enrollments and `src/services/enrollmentService.ts` transitions them.

- `Certification`
  Schema: `prisma/schema.prisma` model `Certification`
  Primary service owner: `src/services/enrollmentService.ts`

- `ComplianceSnapshot`
  Schema: `prisma/schema.prisma` model `ComplianceSnapshot`
  Primary service owner: `src/services/complianceService.ts`

- `AuditLog`
  Schema: `prisma/schema.prisma` model `AuditLog`
  Primary service owner: written from `src/services/courseService.ts`, `src/services/assignmentService.ts`, `src/services/enrollmentService.ts`, `src/services/learningPathService.ts`, and `src/services/complianceService.ts`

Why this model matters:

- `Assignment` is intentionally separate from `Enrollment`. The assignment is the management intent; the enrollment rows are the learner-level execution records. You can see that split in `src/services/assignmentService.ts` where `createAssignment()` writes one assignment row and then upserts many enrollments in a transaction.
- `Certification` is intentionally separate from `Enrollment`. Completion status and compliance artifacts are related but not identical. `src/services/enrollmentService.ts` issues a certification only after a passing assessment and stores the artifact in `src/repositories/certificationRepository.ts`.
- `ComplianceSnapshot` is a derived reporting entity, not a source-of-truth entity. `src/services/complianceService.ts` computes it from live enrollment data and stores it via `src/repositories/complianceRepository.ts`.

## Enrollment and certificate: one-to-one

An earlier version of the diagram drew Enrollment-to-Certification as one-to-many. The current schema makes it at most one: `Enrollment.certification Certification?` (`prisma/schema.prisma:191`) and `Certification.enrollmentId String @unique` (line 203). The additive migration `prisma/migrations/202609190001_one_certificate_per_enrollment/migration.sql` creates the matching unique index. It deliberately fails on an existing database that already has duplicate certificates, rather than deleting any.

## State machines as implemented

| Entity | Declared states (schema line) | Written by code | Never written |
|---|---|---|---|
| Course | DRAFT, PUBLISHED, ARCHIVED (23-27) | DRAFT by default on create; DRAFT → PUBLISHED in `courseService.publishCourse` (`courseService.ts:75-84`) | ARCHIVED |
| Assignment | ACTIVE, CANCELLED (29-32) | ACTIVE on create; ACTIVE → CANCELLED with a conditional `updateMany` (`assignmentRepository.ts:39-46`) | — |
| Enrollment | NOT_STARTED, IN_PROGRESS, COMPLETED, OVERDUE, EXPIRED (44-50) | NOT_STARTED on create; {NOT_STARTED, IN_PROGRESS, OVERDUE} → IN_PROGRESS or COMPLETED (`enrollmentService.ts:18-29`) | OVERDUE (only by the uncalled `expirePastDueEnrollments`, `enrollmentRepository.ts:103-115`), EXPIRED |
| LearningPath | `isPublished` boolean (126) | set on create from the request | never toggled afterwards. No publish endpoint exists for paths |

Because no code writes `EXPIRED`, the `EXPIRED` branch in `transitionEnrollmentStatus` (lines 22-24) is reachable only through direct database edits or future code. A certificate whose `expiresAt` has passed leaves its enrollment `COMPLETED`.

## Constraints that do real work

| Constraint | Line | Prevents | Gap |
|---|---|---|---|
| `Course @@unique([organizationId, slug])` | 116 | duplicate slugs in a tenant | the service pre-checks by listing (`courseService.ts:42-46`), so a race surfaces as a Prisma error and a 500 |
| `LearningPathCourse @@unique([learningPathId, courseId])` and `([learningPathId, sortOrder])` | 145-146 | duplicate members and positions | same pattern (`learningPathService.ts:78-86`) |
| `Enrollment @@unique([userId, courseId, assignmentId])` | 193 | duplicate assigned enrollments. It is the upsert key in `enrollmentRepository.ts:24-28` | `assignmentId` is nullable, and PostgreSQL treats NULLs as distinct, so it does not dedupe `SELF_SERVE` rows |
| `Certification.enrollmentId @unique` | 203 | a second certificate for one enrollment | needs the migration on existing databases |
| `User.email @unique` | 72 | duplicate emails across **all** tenants | one person cannot belong to two organizations with the same email |

`LearningPathCourse` has no `organizationId` column. Tenant safety for path membership depends entirely on `learningPathService.addCourseToLearningPath` reading both the path and the course through org-scoped repositories first (`learningPathService.ts:61-64`).

## Exercise

**Goal:** Explain what happens to a learner's enrollment when its assignment is cancelled.
**Check:** Nothing. `cancelAssignment` (`assignmentService.ts:133-148`) changes only the assignment row and writes one audit. The enrollment keeps its status, and its `assignmentId` still points at the now-`CANCELLED` assignment. Then decide whether the team-compliance view should keep counting such enrollments. Today it does, because `listEnrollmentsForUsers` never filters on assignment status (`enrollmentRepository.ts:83-101`).
