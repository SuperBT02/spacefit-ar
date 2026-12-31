import { guestRenderSchema, renderSchema, renderUsageSchema } from '@spacefit/contracts';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { RenderData, RenderReportOutcome, WorkerData } from './ports';

const createdSchema = z.object({ render: renderSchema.nullable(), inputKey: z.string().optional() });
const startedSchema = z.object({ render: renderSchema, secret: z.string(), inputKey: z.string(), outputKey: z.string(), deadlineAt: z.string() });
const storedSchema = z.object({ render: renderSchema, orgId: z.uuid(), inputKey: z.string(), outputKey: z.string() });

const fault = (operation: string, error: { code?: string; message: string }): Error => new Error(`${operation}: ${error.code ?? '?'} ${error.message}`);

/** Rendus de l'atelier, avec la session de l'utilisateur : la base vérifie l'adhésion et tient le quota. */
export function supabaseRenders(client: SupabaseClient): RenderData {
  return {
    async usage(orgId) {
      const { data, error } = await client.rpc('render_usage', { target_org: orgId });
      if (error) throw fault('render_usage', error);
      return data === null ? null : renderUsageSchema.parse(data);
    },
    async list(orgId) {
      const { data, error } = await client.rpc('list_renders', { target_org: orgId });
      if (error) throw fault('list_renders', error);
      return data === null ? null : z.array(renderSchema).parse(data);
    },
    async create(orgId, { idempotencyKey, label, recipe, dimensions }) {
      const { data, error } = await client.rpc('create_render', {
        target_org: orgId,
        idem: idempotencyKey,
        render_label: label,
        render_recipe: recipe,
        width: dimensions.width,
        depth: dimensions.depth,
        height: dimensions.height,
      });
      if (error?.code === 'SF017') return { ok: false, reason: 'quota_reached' };
      if (error?.code === 'SF016') return { ok: false, reason: 'paused' };
      if (error?.code === 'SF404') return { ok: false, reason: 'forbidden' };
      if (error?.code === 'SF400' || error?.code === '23514' || error?.code === '22003') return { ok: false, reason: 'invalid' };
      if (error) throw fault('create_render', error);
      const created = createdSchema.parse(data);
      if (created.render === null || created.inputKey === undefined) return { ok: false, reason: 'duplicate' };
      return { ok: true, render: created.render, inputKey: created.inputKey };
    },
    async start(renderId) {
      const { data, error } = await client.rpc('start_render', { target_render: renderId });
      if (error?.code === 'SF404') return { ok: false, reason: 'not_found' };
      if (error?.code === 'SF003') return { ok: false, reason: 'not_ready' };
      if (error) throw fault('start_render', error);
      const started = startedSchema.parse(data);
      return { ok: true, ...started, deadlineAt: new Date(started.deadlineAt).toISOString() };
    },
    async attach(renderId, versionId) {
      const { data, error } = await client.rpc('attach_render', { target_render: renderId, target_version: versionId });
      if (error?.code === 'SF404') return { ok: false, reason: 'not_found' };
      if (error?.code === 'SF003') return { ok: false, reason: 'not_ready' };
      if (error?.code === 'SF018') return { ok: false, reason: 'mismatch' };
      if (error) throw fault('attach_render', error);
      return { ok: true, render: renderSchema.parse(data) };
    },
    async guestList(projectId) {
      const { data, error } = await client.rpc('guest_renders', { target_project: projectId });
      if (error) throw fault('guest_renders', error);
      return data === null ? null : z.array(guestRenderSchema).parse(data);
    },
    async guestFile(projectId, renderId) {
      const { data, error } = await client.rpc('guest_render', { target_project: projectId, target_render: renderId });
      if (error) throw fault('guest_render', error);
      return data === null ? null : z.object({ outputKey: z.string(), sizeBytes: z.number().int().positive() }).parse(data);
    },
    async get(renderId) {
      const { data, error } = await client.rpc('member_render', { target_render: renderId });
      if (error) throw fault('member_render', error);
      return data === null ? null : storedSchema.parse(data);
    },
  };
}

/** Résultat d'un rendu, écrit sans session : le secret du rendu est la seule preuve. */
export function supabaseRenderReport(anonymous: SupabaseClient): WorkerData['reportRender'] {
  return async (renderId, secret, succeeded, result): Promise<RenderReportOutcome> => {
    const { data, error } = await anonymous.rpc('render_report', { target_render: renderId, secret, succeeded, result });
    if (error?.code === 'SF404' || error?.code === '22P02') return 'not_found';
    if (error) throw fault('render_report', error);
    return z.enum(['ok', 'duplicate', 'expired']).parse(data);
  };
}
