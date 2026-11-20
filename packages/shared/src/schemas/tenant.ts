import { z } from 'zod';
import {
  crNumberSchema,
  localizedNameSchema,
  slugSchema,
  vatNumberSchema,
  versionSchema,
} from './common.js';
import { LOCALES } from '../locale.js';

export const createTenantSchema = z.object({
  /** Client-generated id so onboarding is safe to retry. */
  id: z.uuid().optional(),
  slug: slugSchema,
  name: localizedNameSchema,
  vatNumber: vatNumberSchema.optional(),
  crNumber: crNumberSchema.optional(),
  defaultLocale: z.enum(LOCALES).default('ar'),
  /** The first branch is created together with the tenant. */
  firstBranch: z.object({
    code: z.string().trim().min(1).max(20),
    name: localizedNameSchema,
  }),
});
export type CreateTenantInput = z.infer<typeof createTenantSchema>;

export const updateTenantSchema = z.object({
  version: versionSchema,
  name: localizedNameSchema.optional(),
  vatNumber: vatNumberSchema.nullable().optional(),
  crNumber: crNumberSchema.nullable().optional(),
  defaultLocale: z.enum(LOCALES).optional(),
});
export type UpdateTenantInput = z.infer<typeof updateTenantSchema>;
