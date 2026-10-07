# Request Lifecycle

Request: Create a new course as a course author
1. `src/app/api/courses/route.ts` — `POST()` starts the handler, calls `requireSession()`, and parses the body with `createCourseSchema`.
2. `src/lib/api/route.ts` — `requireSession()` resolves the actor through `getSessionFromRequest()`, and `parseJson()` runs Zod validation.
3. `src/lib/auth/session.ts` — `getSessionFromRequest()` turns the demo header into an `ActorSession`.
4. `src/lib/validation/courseSchemas.ts` — `createCourseSchema` rejects malformed authoring payloads before the service sees them.
5. `src/services/courseService.ts` — `createCourse()` checks `courses:create`, resolves `organizationId`, rejects slug conflicts, and decides the audit payload.
6. `src/repositories/courseRepository.ts` — `listCoursesForOrganization()` checks for duplicate slugs inside the tenant, then `createCourse()` inserts the row.
7. `src/repositories/auditLogRepository.ts` — `createAuditLog()` records `course.created`.
8. Returns `201` with the created course shape.

Request: Bulk assign a learning path to multiple learners
1. `src/app/api/assignments/route.ts` — `POST()` requires session and parses `createAssignmentSchema`.
2. `src/lib/api/route.ts` — `requireSession()` and `parseJson()` enforce auth presence and payload shape.
3. `src/lib/validation/assignmentSchemas.ts` — `createAssignmentSchema` enforces target type rules and future due dates.
4. `src/services/assignmentService.ts` — `createAssignment()` checks `assignments:create`, proves assignees belong to the tenant, resolves either one course or many courses from a learning path, and opens a transaction.
5. `src/repositories/userRepository.ts` — `findUsersByIds()` filters assignees by `organizationId`.
6. `src/repositories/learningPathRepository.ts` — `findLearningPathById()` loads the path and **all** of its member courses, whether published or not. The path's own `isPublished` flag is not checked (`assignmentService.ts:66-76`).
7. `src/repositories/courseRepository.ts` — `findPublishedCoursesByIds()` proves every expanded course is tenant-owned and publish-ready. If any member course is unpublished, the counts differ and the whole assignment fails with 422 (`assignmentService.ts:79-83`).
8. `src/repositories/assignmentRepository.ts` — `createAssignment()` stores the manager intent row.
9. `src/repositories/enrollmentRepository.ts` — `upsertAssignmentEnrollment()` creates or refreshes one learner-course enrollment per expansion target.
10. `src/repositories/auditLogRepository.ts` — `createAuditLog()` records `assignment.created`.
11. Returns `201` with the assignment shape.

Request: Submit an assessment and issue a certificate
1. `src/app/api/enrollments/[enrollmentId]/attempt/route.ts` — `POST()` requires session and parses `submitAssessmentSchema`.
2. `src/lib/api/route.ts` — `requireSession()` resolves the actor and `parseJson()` validates the score.
3. `src/lib/validation/enrollmentSchemas.ts` — `submitAssessmentSchema` ensures the score is an integer from 0 to 100.
4. `src/services/enrollmentService.ts` — `submitAssessment()` checks `enrollments:submitAssessment`, proves a learner is acting on their own enrollment, computes pass/fail, derives the next status with `transitionEnrollmentStatus()`, and computes `expiresAt`.
5. `src/repositories/enrollmentRepository.ts` — `findEnrollmentById()` loads the tenant-owned enrollment, course, and learner row before the transition.
6. `src/repositories/enrollmentRepository.ts` — `updateEnrollmentAttempt()` writes completion state, timestamps, and the last score.
7. `src/repositories/certificationRepository.ts` — `createCertification()` stores the compliance artifact if the learner passed and the course awards certificates.
8. `src/repositories/auditLogRepository.ts` — `createAuditLog()` records `enrollment.assessmentSubmitted`.
9. Returns `200` with the updated enrollment shape.

Request: Reject a learner trying to create a course
1. `src/app/api/courses/route.ts` — `POST()` requires session and parses a valid course payload.
2. `src/lib/api/route.ts` — `requireSession()` resolves the learner actor.
3. `src/services/courseService.ts` — `createCourse()` calls `requirePermission(actor, "courses:create")`.
4. `src/lib/permissions/requirePermission.ts` — rejects the actor because `LEARNER` is not allowed for `courses:create`.
5. `src/lib/api/response.ts` — `fromError()` converts the `ForbiddenError` into a JSON `403`.
6. Returns `403` with `{ error: { code: "FORBIDDEN", ... } }`.

Note on ordering: in every route above, `requireSession()` runs first and `parseJson()` second. Permission checks happen later, inside the service. So an authenticated but unauthorized caller (for example a `LEARNER` posting a malformed course) gets **422** from validation before the 403 permission check would run. `tests/auth-permissions.test.ts` sends a valid body for exactly that reason.

## How failures become responses

`runRoute()` (`src/lib/api/route.ts:35-42`) wraps every handler. Successful values become `{ data }`. Errors go through `fromError()` (`src/lib/api/response.ts:19-42`):

| Thrown | Status | Code | Raised by |
|---|---|---|---|
| `UnauthorizedError` | 401 | `UNAUTHORIZED` | `requireSession()` when no demo token matches (`route.ts:28-30`) |
| `ForbiddenError` | 403 | `FORBIDDEN` | `requirePermission()`, `requireActorOrganization()`, learner ownership check |
| `NotFoundError` | 404 | `NOT_FOUND` | scoped reads that return `null` |
| `ConflictError` | 409 | `CONFLICT` | slug and sort-order duplicates, lost conditional writes, illegal transitions |
| `ValidationError` | 422 | `VALIDATION_ERROR` | `parseJson()` (with `error.flatten()` as `details`), service-level checks such as an unpublished course |
| a `ZodError` thrown by a service's own `.parse()` | 500 | `INTERNAL_SERVER_ERROR` | `createAssignmentSchema.parse` in `assignmentService.ts:35`, `submitAssessmentSchema.parse` in `enrollmentService.ts:34` |
| `SyntaxError` from `request.json()` | 500 | `INTERNAL_SERVER_ERROR` | `parseJson()` line 15 |
| Prisma unique-constraint error | 500 | `INTERNAL_SERVER_ERROR` | a race past a service pre-check |

The `ZodError` row only matters when a service is called with input that skipped the route schema. Through HTTP, the route's `parseJson` has already validated the same shape. Services re-parse so that direct callers, such as tests, get the same guarantees. Those direct callers see a raw `ZodError`, not a 422.
