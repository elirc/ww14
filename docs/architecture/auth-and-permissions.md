# Auth And Permissions

Session resolution starts in `src/lib/auth/session.ts`. `getSessionFromRequest()` reads the demo session token from `x-demo-session`, `x-user-token`, or a `Demo ...` authorization header before any service code runs. Server-rendered pages use `getServerSession()` in the same file.

Role definitions live in `src/types/auth.ts`, and the permission map is centralized in `src/lib/permissions/policies.ts` through `roleCan()`. The actual guard used by services is `requirePermission()` in `src/lib/permissions/requirePermission.ts`. That file does two things:

- It rejects roles that are not allowed for a permission.
- It rejects non-platform actors that do not have an `organizationId`, which makes tenant membership part of authorization rather than an afterthought.

Tenant isolation is explicit and first-class:

- Service files call `requireActorOrganization()` in `src/services/serviceHelpers.ts` before doing tenant-scoped work.
- Repository files such as `src/repositories/courseRepository.ts`, `src/repositories/userRepository.ts`, `src/repositories/learningPathRepository.ts`, and `src/repositories/enrollmentRepository.ts` include `organizationId` in their `where` clauses with inline comments explaining why.
- Sensitive writes that can only key on a unique id, like `courseRepository.publishCourse()` in `src/repositories/courseRepository.ts`, are preceded by a tenant-scoped read in `findCourseById()`. The senior note at the bottom of that file explains why that pre-read is load-bearing.

Platform-level permissions are separated from org-level permissions:

- `PLATFORM_ADMIN` alone can run internal jobs through `jobs:run` in `src/lib/permissions/policies.ts`.
- Org-scoped roles such as `ORG_ADMIN`, `COMPLIANCE_MANAGER`, `COURSE_AUTHOR`, and `LEARNER` must also carry an `organizationId`, enforced in `src/lib/permissions/requirePermission.ts`.

Examples of authorization boundaries:

- Course creation: the request enters `src/app/api/courses/route.ts`, session is required through `requireSession()` in `src/lib/api/route.ts`, and the role check happens inside `createCourse()` in `src/services/courseService.ts` through `requirePermission(actor, "courses:create")`.
- Manager compliance view: `src/app/api/team/compliance/route.ts` calls `complianceService.getTeamCompliance()`, which checks `teamCompliance:read` in `src/services/complianceService.ts` and then narrows visible users with `findManagerTeam()` in `src/repositories/userRepository.ts`.
- Learner assessment submission: `src/app/api/enrollments/[enrollmentId]/attempt/route.ts` calls `submitAssessment()` in `src/services/enrollmentService.ts`, which checks `enrollments:submitAssessment` and then enforces that a learner can only act on their own enrollment.

Exact locations to read:

- Session parsing: `src/lib/auth/session.ts:20-27` (`getSessionFromRequest`, header-based, no fallback) and `:29-35` (`getServerSession`, which falls back to the `manager` token)
- Demo identities: `src/lib/auth/demoSessions.ts:9-45`. All five share `organizationId: "org_acme"`, including `platform-admin`
- Permission map: `src/lib/permissions/policies.ts:9-19`
- Guard enforcement: `src/lib/permissions/requirePermission.ts:11-19`
- Tenant context resolution: `src/services/serviceHelpers.ts:10-16`
- Tenant-scoped queries: `findCourseById()` (`courseRepository.ts:52-60`), `listEnrollmentsForUsers()` (`enrollmentRepository.ts:83-101`), and `findManagerTeam()` (`userRepository.ts:22-32`)

## Permission matrix

Read straight from `policies.ts:9-19`:

| Permission | PLATFORM_ADMIN | ORG_ADMIN | COMPLIANCE_MANAGER | COURSE_AUTHOR | LEARNER |
|---|---|---|---|---|---|
| courses:read | yes | yes | yes | yes | yes |
| courses:create / courses:publish | yes | yes | — | yes | — |
| learningPaths:manage | yes | yes | — | yes | — |
| assignments:create / assignments:cancel | yes | yes | yes | — | — |
| teamCompliance:read | yes | yes | yes | — | — |
| enrollments:submitAssessment | yes | yes | yes | — | yes |
| jobs:run | yes | — | — | — | — |

`listLearningPaths` checks `courses:read`, not a path-specific permission (`learningPathService.ts:23`). Every role can list learning paths, including unpublished ones. `listCourses` hides drafts from `LEARNER` (`courseService.ts:31-34`), but `listLearningPaths` has no equivalent filter.

## Where the boundaries leak

1. **Assessment submission is not owner-restricted for staff roles.** The ownership check runs only when `actor.role === "LEARNER"` (`enrollmentService.ts:39-41`). Any `ORG_ADMIN`, `COMPLIANCE_MANAGER`, or `PLATFORM_ADMIN` can post a score to any enrollment in their organization, and a passing score issues a certificate. The audit row records the real actor (line 63), so the action is traceable but not prevented.
2. **The score itself is trusted.** The route forwards `input.score` (`attempt/route.ts:18-20`). There is no server-side assessment.
3. **`PLATFORM_ADMIN` is still org-bound in practice.** `requirePermission` exempts it from the org-membership check (line 16), but almost every service then calls `requireActorOrganization` (`serviceHelpers.ts:10-16`), which demands an `organizationId`. The demo platform admin has `org_acme`, so this never shows. A real platform admin with `organizationId: null` would get 403 from every tenant service.
4. **The internal job is not platform-wide.** `runComplianceSnapshotJob` requires `jobs:run` and then uses the actor's own `organizationId` and a hard-coded `"user_manager"` (`complianceService.ts:68-96`).
5. **Server pages authenticate by default.** `getServerSession()` falls back to `"manager"` (`session.ts:32`). That is fine for a demo, but it differs from the API, which returns 401 without a token.

## Exercise

**Goal:** Demonstrate finding 1 without a database.
**Check:** In `tests/completion-workflows.test.ts`, the fixture's enrollment belongs to `learner.userId`. Call `submitAssessment(manager, "enrollment", 90)` (`manager` is `buildActor("COMPLIANCE_MANAGER")`, line 9). The call resolves with `status: "COMPLETED"`, `h.state.certificates` has length 1, and the audit's `actorUserId` is `compliance_manager_user` (per `tests/factories/actorFactory.ts:6`).
