/**
 * What this file does: Holds small service-layer invariants shared across business modules, like tenant resolution and date math.
 * What calls it: Multiple service files in src/services/*.
 * What it calls: AppErrors and auth types.
 * What a junior engineer would likely get wrong: Letting every service invent its own tenant guard until the rules drift apart.
 */
import { ForbiddenError, ValidationError } from "@/lib/api/errors";
import type { ActorSession } from "@/types/auth";

export function requireActorOrganization(actor: ActorSession) {
  if (!actor.organizationId) {
    throw new ForbiddenError("This action requires an organization-scoped session.");
  }

  return actor.organizationId;
}

/** Preserve UTC time and clamp the calendar day to the destination month. */
export function addMonths(date: Date, months: number | null) {
  if (!Number.isFinite(date.getTime())) throw new ValidationError("Invalid certificate issue date.");
  if (months === null) return null;
  if (!Number.isSafeInteger(months) || months < 1 || months > 120) {
    throw new ValidationError("Recertification months must be 1 through 120 or null.");
  }
  const next = new Date(date);
  const day = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + months);
  const last = new Date(next);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  next.setUTCDate(Math.min(day, last.getUTCDate()));
  if (!Number.isFinite(next.getTime())) throw new ValidationError("Certificate expiry is out of range.");
  return next;
}

// ⚠️ SENIOR NOTE: Centralizing tenant-context rules reduces the chance of one service quietly becoming less strict than the others.
