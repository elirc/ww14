# Compliance LMS (ww14)

A multi-tenant corporate learning-management demo (`package.json:2` names it `compliance-lms`). It is built on Next.js 15 App Router route handlers, Prisma 6 on PostgreSQL, Zod, and React Query. Organizations author courses, group them into learning paths, assign them to employees, record assessment scores, issue certificates, and give compliance managers a view of their direct reports.

## Source-based improvement course

[Start the course](astraupskill/README.md). It walks through five changes already present in this source tree:

- stable terminal completion: a `COMPLETED` enrollment cannot be reopened by a later score
- one certificate per enrollment (schema plus an additive SQL migration)
- organization-, learner-, and status-scoped conditional writes
- assignment replays that preserve history
- UTC month arithmetic for certificate expiry

Read the unique-index upgrade notes and the trusted-score limits in [astraupskill/VERIFICATION.md](astraupskill/VERIFICATION.md) before you deploy anything.

## Where things live

| Path | What it holds |
|---|---|
| `src/app/api/**/route.ts` | Ten thin REST handlers. Nine call `requireSession()` and, for most writes, `parseJson()` (`src/lib/api/route.ts`), then one service function. `GET /api/auth/session` returns `getSessionFromRequest()` directly, so it answers `{ data: null }` with status 200 when no token is present |
| `src/services/*` | Business rules: permission checks (`requirePermission`), tenant resolution (`requireActorOrganization`), transitions, transactions, audit |
| `src/repositories/*` | Prisma queries. Tenant filters live in each `where` clause |
| `src/lib/auth/session.ts` | Demo session from `x-demo-session`, `x-user-token`, or `Authorization: Demo <token>` |
| `src/lib/permissions/policies.ts` | The single role-to-permission map |
| `src/lib/api/errors.ts`, `response.ts` | Typed `AppError` subclasses mapped to `{ error: { code, message, details } }` |
| `prisma/schema.prisma` | Ten models. One migration file exists: `prisma/migrations/202609190001_one_certificate_per_enrollment/migration.sql` |
| `tests/*.test.ts` | Five Vitest files (`vitest.config.ts` maps `@` to `src`) |
| `docs/architecture`, `docs/learning` | Architecture notes and a guided reading path |

## Demo identities

`src/lib/auth/demoSessions.ts` defines five tokens: `platform-admin`, `org-admin`, `manager`, `author`, and `learner`. All of them belong to `org_acme`. Send one as the `x-demo-session` header. API requests with no recognized token get **401** (`src/lib/api/route.ts:25-33`). Server-rendered pages are different: `getServerSession()` falls back to the `manager` token when there is no header or cookie (`src/lib/auth/session.ts:32`). The browser client also defaults to `manager` (`src/lib/api/client.ts:9,17`).

## Scripts (from `package.json`)

| Script | Command |
|---|---|
| `npm run dev` | `next dev` |
| `npm test` | `vitest run` |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run prisma:generate` | `prisma generate` |

There is no seed script. `src/seed/demoSeed.ts` is a written plan, not executable seeding. Its header says "No runtime code yet". The demo tokens refer to user ids such as `user_manager` that must exist in your database before the services will find teams or enrollments.

## Things a reviewer should know up front

- Scores are **trusted from the caller**. `POST /api/enrollments/{id}/attempt` accepts `{ score }` and completes the enrollment when the score is at least the course's `passingScore` (`src/services/enrollmentService.ts:47`). There is no server-side exam.
- `ORG_ADMIN`, `COMPLIANCE_MANAGER`, and `PLATFORM_ADMIN` also hold `enrollments:submitAssessment` (`src/lib/permissions/policies.ts:17`). The ownership check applies only to `LEARNER` (`enrollmentService.ts:39-41`). A manager can therefore submit a passing score on any learner's enrollment in the organization and cause a certificate to be issued.
- Nothing in `src/` ever writes `EXPIRED`. `expirePastDueEnrollments` (`src/repositories/enrollmentRepository.ts:103-115`) sets `OVERDUE`, and no service calls it.

See [astraupskill/06-SOLUTIONS-AND-REVIEW.md](astraupskill/06-SOLUTIONS-AND-REVIEW.md) for the full findings list.
