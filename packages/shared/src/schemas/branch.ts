import { z } from 'zod';
import { localizedNameSchema, versionSchema } from './common.js';

export const createBranchSchema = z.object({
  id: z.uuid().optional(),
  code: z.string().trim().min(1).max(20),
  name: localizedNameSchema,
  phone: z.string().trim().max(20).optional(),
  address: z.string().trim().max(300).optional(),
  city: z.string().trim().max(80).optional(),
  timezone: z.string().default('Asia/Riyadh'),
});
export type CreateBranchInput = z.infer<typeof createBranchSchema>;

export const updateBranchSchema = z.object({
  version: versionSchema,
  name: localizedNameSchema.optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  city: z.string().trim().max(80).nullable().optional(),
  isActive: z.boolean().optional(),
});
export type UpdateBranchInput = z.infer<typeof updateBranchSchema>;
