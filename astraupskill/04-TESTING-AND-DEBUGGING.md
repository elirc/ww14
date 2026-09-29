# Match assertions to the boundary they prove

The completion-workflows suite calls the actual assessment and assignment services with a transaction-scoped Prisma-shaped fixture. Real repositories build the query arguments and operate against cloned fixture state. A successful transaction commits that graph; a thrown audit or lifecycle error discards it. This makes whole-state rollback comparisons meaningful while keeping the persistence limitation visible.

Assessment scenarios cover failure followed by success, repeated passing and failing submissions after completion, malformed scores before transaction entry, wrong learner and organization, expired state, a conditional update loser and final audit failure. The fixture-serialized pair of passing submissions must leave one certificate and one success audit. Query assertions verify the real organization, user and expected-status fields.

Assignment scenarios reject unknown item types, contradictory targets, duplicate or empty assignees, impossible dates and string booleans. A valid false isMandatory is persisted unchanged. An upsert replay changes dueDate while leaving a completed enrollment and certificate intact. Cancellation tests inspect ACTIVE and tenant predicates, preserve linked history, reject a repeat and restore state after a late audit failure.

Expiry tests use January 31 in leap and nonleap years, a leap-day anniversary and explicit no-expiry. Invalid zero, negative, fractional, nonfinite or excessive month counts fail. Existing permission, tenant, schema and expired-state tests remain in the full suite. Consult the accepted runner total and logs below rather than counting shell commands as tests.

## Source excerpt

From [tests/completion-workflows.test.ts](../tests/completion-workflows.test.ts).

```ts
describe("real training services and repository calls",()=>{
 it("keeps pass retries and later failing attempts completely stable",async()=>{
  const result=await submitAssessment(learner,"enrollment",90);expect(result.status).toBe("COMPLETED");const saved=structuredClone(h.state);
  await submitAssessment(learner,"enrollment",99);await submitAssessment(learner,"enrollment",1);expect(h.state).toEqual(saved);expect(h.state.certificates).toHaveLength(1);
  expect(transitionEnrollmentStatus("COMPLETED",false)).toBe("COMPLETED");
 });
 it("allows failure followed by pass and scopes the conditional update",async()=>{
  await submitAssessment(learner,"enrollment",40);expect(h.state.enrollment.status).toBe("IN_PROGRESS");expect(h.state.certificates).toHaveLength(0);
  await submitAssessment(learner,"enrollment",80);expect(h.state.enrollment.status).toBe("COMPLETED");expect(h.state.audits).toHaveLength(2);
  expect(h.queries.find(q=>q.update).update).toEqual({id:"enrollment",organizationId:"org_acme",userId:learner.userId,status:"NOT_STARTED"});
 });
 it.each([NaN,Infinity,-1,101,1.5])("rejects malformed direct score %s before transaction",async score=>{
  const saved=structuredClone(h.state);await expect(submitAssessment(learner,"enrollment",score)).rejects.toThrow();expect(h.state).toEqual(saved);expect(h.transaction).not.toHaveBeenCalled();
 });
 it("rejects foreign owner, tenant and expired state without writes",async()=>{
  const saved=structuredClone(h.state);await expect(submitAssessment({...learner,userId:"other"},"enrollment",90)).rejects.toMatchObject({status:403});
  await expect(submitAssessment(buildActor("LEARNER","other"),"enrollment",90)).rejects.toMatchObject({status:404});expect(h.state).toEqual(saved);
  h.state.enrollment.status="EXPIRED";await expect(submitAssessment(learner,"enrollment",90)).rejects.toMatchObject({status:409});expect(h.state.certificates).toHaveLength(0);
 });
 it("has one completion/certificate/audit for two fixture-serialized passes",async()=>{
  await Promise.all([submitAssessment(learner,"enrollment",90),submitAssessment(learner,"enrollment",95)]);
  expect(h.state.enrollment.lastAssessmentScore).toBe(90);expect(h.state.certificates).toHaveLength(1);expect(h.state.audits).toHaveLength(1);
 });
 it("a conditional loser cannot issue a certificate or append an audit",async()=>{
  h.loseEnrollment=true;const saved=structuredClone(h.state);await expect(submitAssessment(learner,"enrollment",90)).rejects.toMatchObject({status:409});expect(h.state).toEqual(saved);
 });
 it("rolls enrollment and certificate back if the final audit fails",async()=>{
  h.auditFailure=true;const saved=structuredClone(h.state);await expect(submitAssessment(learner,"enrollment",90)).rejects.toThrow("audit down");expect(h.state).toEqual(saved);
 });
 it("rejects corrupt recertification and permits explicit no-expiry certificates",async()=>{
  h.state.enrollment.course.recertificationMonths=0;await expect(submitAssessment(learner,"enrollment",90)).rejects.toThrow();expect(h.state.certificates).toHaveLength(0);
  h.state.enrollment.course.recertificationMonths=null;await submitAssessment(learner,"enrollment",90);expect(h.state.certificates[0].expiresAt).toBeNull();
 });
 it("validates assignment command enum, exclusive targets, unique assignees and real dates",async()=>{
  const input={title:"Training assignment",itemType:"COURSE" as const,courseId:"course",learningPathId:null,assigneeUserIds:[learner.userId],isMandatory:false,dueDate:null};
  for(const patch of [{itemType:"UNKNOWN"},{learningPathId:"path"},{assigneeUserIds:[learner.userId,learner.userId]},{assigneeUserIds:[]},{dueDate:"2099-02-30T00:00:00Z"},{isMandatory:"false"}]) {
   await expect(createAssignment(manager,{...input,...patch} as never)).rejects.toThrow();
  }
  expect(h.transaction).not.toHaveBeenCalled();await createAssignment(manager,input);expect(h.state.assignment.isMandatory).toBe(false);expect(h.state.assignment.courseId).toBe("course");
 });
 it("assignment enrollment replay only updates the due date and preserves completion",async()=>{
  await submitAssessment(learner,"enrollment",90);const old=structuredClone(h.state.enrollment),cert=structuredClone(h.state.certificates);
  const dueDate=new Date("2099-02-01");await upsertAssignmentEnrollment({organizationId:"org_acme",userId:learner.userId,courseId:"course",assignmentId:"assignment",dueDate},fixtureDb(h.state));
  expect(h.state.enrollment).toEqual({...old,dueDate});expect(h.state.certificates).toEqual(cert);expect(h.queries.find(q=>q.upsert).upsert).toEqual({dueDate});
 });
 it("cancels with tenant/ACTIVE predicate, preserves linked progress, and rejects repeat",async()=>{
  await submitAssessment(learner,"enrollment",90);const old=structuredClone(h.state.enrollment),cert=structuredClone(h.state.certificates);
  await cancelAssignment(manager,"assignment");expect(h.state.assignment.status).toBe("CANCELLED");expect(h.state.enrollment).toEqual(old);expect(h.state.certificates).toEqual(cert);
  expect(h.queries.find(q=>q.cancel).cancel).toEqual({organizationId:"org_acme",id:"assignment",status:"ACTIVE"});const saved=structuredClone(h.state);
  await expect(cancelAssignment(manager,"assignment")).rejects.toMatchObject({status:409});expect(h.state).toEqual(saved);
 });
 it("cancellation loser and late audit failure leave all state unchanged",async()=>{
  const saved=structuredClone(h.state);h.loseAssignment=true;await expect(cancelAssignment(manager,"assignment")).rejects.toMatchObject({status:409});expect(h.state).toEqual(saved);
  h.loseAssignment=false;h.auditFailure=true;await expect(cancelAssignment(manager,"assignment")).rejects.toThrow("audit down");expect(h.state).toEqual(saved);
 });
 it("clamps UTC month ends in leap and nonleap years without changing issue time",()=>{
  expect(addMonths(new Date("2024-01-31T23:45:12.123Z"),1)?.toISOString()).toBe("2024-02-29T23:45:12.123Z");
  expect(addMonths(new Date("2025-01-31T23:45:12.123Z"),1)?.toISOString()).toBe("2025-02-28T23:45:12.123Z");
  expect(addMonths(new Date("2024-02-29"),12)?.toISOString()).toBe("2025-02-28T00:00:00.000Z");expect(addMonths(new Date(),null)).toBeNull();
  for(const months of [0,-1,1.5,NaN,Infinity,121])expect(()=>addMonths(new Date(),months)).toThrow();expect(()=>addMonths(new Date(NaN),1)).toThrow();
 });
});
```

## Course navigation

[README](README.md) / [01-CODEBASE-MAP](01-CODEBASE-MAP.md) / [02-CONCEPTS](02-CONCEPTS.md) / [03-WORKED-CHANGE](03-WORKED-CHANGE.md) / [04-TESTING-AND-DEBUGGING](04-TESTING-AND-DEBUGGING.md) / [05-PRACTICE](05-PRACTICE.md) / [06-SOLUTIONS-AND-REVIEW](06-SOLUTIONS-AND-REVIEW.md) / [07-TRACE-LAB](07-TRACE-LAB.md) / [VERIFICATION](VERIFICATION.md)
