import { beforeEach, describe, expect, it, vi } from "vitest";
import { submitAssessment, transitionEnrollmentStatus } from "@/services/enrollmentService";
import { createAssignment, cancelAssignment } from "@/services/assignmentService";
import { upsertAssignmentEnrollment } from "@/repositories/enrollmentRepository";
import { addMonths } from "@/services/serviceHelpers";
import { buildActor } from "./factories/actorFactory";
const h=vi.hoisted(()=>({ transaction:vi.fn(), state:{} as any, auditFailure:false, loseEnrollment:false, loseAssignment:false, queries:[] as any[], queue:Promise.resolve() as Promise<any> }));
vi.mock("@/lib/db/prisma",()=>({prisma:{$transaction:h.transaction}}));
const learner=buildActor("LEARNER"), manager=buildActor("COMPLIANCE_MANAGER");
function fixtureDb(state:any):any {
 const match=(row:any,where:any)=>Object.entries(where).every(([key,value])=> value && typeof value==="object" && "in" in value && Array.isArray(value.in) ? value.in.includes(row[key]) : row[key]===value);
 return {
  enrollment:{
   findFirst:vi.fn(async({where})=>{h.queries.push({read:where});return state.enrollment && match(state.enrollment,where)?structuredClone(state.enrollment):null;}),
   updateMany:vi.fn(async({where,data})=>{h.queries.push({update:where});if(h.loseEnrollment||!match(state.enrollment,where))return {count:0};Object.assign(state.enrollment,data);return {count:1};}),
   upsert:vi.fn(async({update,create})=>{h.queries.push({upsert:update});if(state.enrollment){Object.assign(state.enrollment,update);return state.enrollment;}state.enrollment={id:"new",status:"NOT_STARTED",...create};return state.enrollment;})
  },
  certification:{create:vi.fn(async({data})=>{if(state.certificates.some((x:any)=>x.enrollmentId===data.enrollmentId))throw Error("duplicate certificate");const row={id:"cert",...data};state.certificates.push(row);return row;})},
  auditLog:{create:vi.fn(async({data})=>{if(h.auditFailure)throw Error("audit down");state.audits.push(data);return data;})},
  assignment:{
   findFirst:vi.fn(async({where})=>state.assignment&&match(state.assignment,where)?structuredClone(state.assignment):null),
   updateMany:vi.fn(async({where,data})=>{h.queries.push({cancel:where});if(h.loseAssignment||!match(state.assignment,where))return {count:0};Object.assign(state.assignment,data);return {count:1};}),
   create:vi.fn(async({data})=>{state.assignment={id:"assignment",status:"ACTIVE",...data};return state.assignment;})
  },
  user:{findMany:vi.fn(async()=>[{id:learner.userId}])},
  course:{findFirst:vi.fn(async()=>({id:"course",status:"PUBLISHED"})),findMany:vi.fn(async()=>[{id:"course",status:"PUBLISHED"}])},
  learningPath:{findFirst:vi.fn(async()=>({id:"path",courses:[{courseId:"course"}]}))}
 };
}
beforeEach(()=>{
 vi.clearAllMocks();h.auditFailure=false;h.loseEnrollment=false;h.loseAssignment=false;h.queries=[];h.queue=Promise.resolve();
 h.state={enrollment:{id:"enrollment",organizationId:"org_acme",userId:learner.userId,courseId:"course",status:"NOT_STARTED",startedAt:null,completedAt:null,expiresAt:null,certificateIssuedAt:null,lastAssessmentScore:null,course:{passingScore:80,awardsCertificate:true,recertificationMonths:1}},certificates:[],audits:[],assignment:{id:"assignment",organizationId:"org_acme",status:"ACTIVE"}};
 // This fixture serializes transactions and commits a cloned graph; it is not a PostgreSQL race test.
 h.transaction.mockImplementation((run:any)=>{
  const pending=h.queue.then(async()=>{const draft=structuredClone(h.state);const result=await run(fixtureDb(draft));h.state=draft;return structuredClone(result);});
  h.queue=pending.catch(()=>undefined);return pending;
 });
});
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
