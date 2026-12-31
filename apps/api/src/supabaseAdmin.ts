import {
  aiBudgetSchema,
  aiLimitsSchema,
  adminContentSchema,
  adminOrganizationDetailSchema,
  adminOrganizationSchema,
  adminOverviewSchema,
  adminStatusSchema,
  auditLineSchema,
  usageRowSchema,
  workshopDomainSchema,
  type AdminStatus,
} from '@spacefit/contracts';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { AdminData, AdminFailure, AdminResult } from './ports';

/** Codes levés par les fonctions `admin_*` de `infra/db` (migration « platform »). */
const FAILURES: Record<string, AdminFailure> = {
  SF404: 'not_found',
  SF400: 'invalid',
  '23505': 'slug_taken',
  '23514': 'invalid',
  '23502': 'invalid',
  '22P02': 'invalid',
  '22003': 'invalid',
};

type Rpc = { data: unknown; error: { code?: string; message: string } | null };

/** Dates de la base (`timestamptz`, `date`) ramenées à l'ISO, où qu'elles soient dans la réponse. */
function isoDates(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(isoDates);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      typeof entry === 'string' && /(At|Until|^at|^until)$/.test(key) ? new Date(entry).toISOString() : isoDates(entry),
    ]),
  );
}

async function read<T>(operation: string, call: PromiseLike<Rpc>, schema: z.ZodType<T>): Promise<AdminResult<T>> {
  const { data, error } = await call;
  if (error) {
    const reason = error.code === undefined ? undefined : FAILURES[error.code];
    if (!reason) throw new Error(`${operation}: ${error.code ?? '?'} ${error.message}`);
    return { ok: false, reason };
  }
  return { ok: true, value: schema.parse(isoDates(data)) };
}

export function supabaseAdmin(client: SupabaseClient): AdminData {
  return {
    async status(): Promise<AdminStatus> {
      const { data, error } = await client.rpc('admin_status');
      if (error) throw new Error(`adminStatus: ${error.code} ${error.message}`);
      return adminStatusSchema.parse(data);
    },
    recordSignIn: () => read('adminRecordSignIn', client.rpc('admin_record_sign_in'), z.null().or(z.undefined()).transform(() => null)),
    overview: (days) => read('adminOverview', client.rpc('admin_overview', { days }), adminOverviewSchema),
    usage: (from, to) =>
      read(
        'adminUsage',
        client.rpc('admin_usage', { from_day: from, to_day: to }),
        z.object({ organizations: z.array(usageRowSchema), users: z.array(usageRowSchema) }),
      ),
    organizations: () => read('adminOrganizations', client.rpc('admin_organizations'), z.array(adminOrganizationSchema)),
    organization: (orgId) => read('adminOrganization', client.rpc('admin_organization', { target_org: orgId }), adminOrganizationDetailSchema),
    create: ({ name, slug, ownerEmail, activate, limits }) =>
      read(
        'adminCreateOrganization',
        client.rpc('admin_create_organization', {
          org_name: name,
          org_slug: slug,
          owner_email: ownerEmail,
          activate,
          conversions: limits.conversions,
          storage_bytes: limits.storageBytes,
          showcase: limits.showcase,
          projects: limits.projects,
        }),
        adminOrganizationSchema,
      ),
    setStatus: (orgId, status, reason) =>
      read('adminSetStatus', client.rpc('admin_set_status', { target_org: orgId, new_status: status, why: reason }), adminOrganizationSchema),
    setLimits: (orgId, limits) =>
      read(
        'adminSetLimits',
        client.rpc('admin_set_limits', {
          target_org: orgId,
          conversions: limits.conversions,
          storage_bytes: limits.storageBytes,
          showcase: limits.showcase,
          projects: limits.projects,
        }),
        adminOrganizationSchema,
      ),
    aiBudget: () => read('adminAiBudget', client.rpc('admin_ai_budget'), aiBudgetSchema),
    setAiLimits: (orgId, limits) =>
      read('adminSetAiLimits', client.rpc('admin_set_ai_limits', { target_org: orgId, assistant: limits.assistant, renders: limits.renders }), aiLimitsSchema),
    async setAiCeiling(ceilingUsd, reason) {
      const set = await read('adminSetAiCeiling', client.rpc('admin_set_ai_ceiling', { ceiling_usd: ceilingUsd, why: reason }), z.number());
      return set.ok ? read('adminAiBudget', client.rpc('admin_ai_budget'), aiBudgetSchema) : set;
    },
    invite: (orgId, email, role) =>
      read('adminInvite', client.rpc('admin_invite', { target_org: orgId, invite_email: email, invite_role: role }), adminOrganizationSchema),
    openContent: (orgId, reason) => read('adminOpenContent', client.rpc('admin_open_content', { target_org: orgId, why: reason }), adminContentSchema),
    content: (orgId) => read('adminContent', client.rpc('admin_content', { target_org: orgId }), adminContentSchema),
    domain: (orgId) => read('adminDomain', client.rpc('admin_domain', { target_org: orgId }), workshopDomainSchema),
    setDomainAllowed: (orgId, allowed) => read('adminSetDomainAllowed', client.rpc('admin_set_domain_allowed', { target_org: orgId, allowed }), workshopDomainSchema),
    setDomainStatus: (orgId, status) => read('adminSetDomainStatus', client.rpc('admin_set_domain_status', { target_org: orgId, new_status: status }), workshopDomainSchema),
    log: (kind, limit) => read('adminLog', client.rpc('admin_log', { only_kind: kind ?? '', max_rows: limit }), z.array(auditLineSchema)),
  };
}
