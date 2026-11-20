import { z } from 'zod';
import { localizedNameSchema, versionSchema } from './common.js';
import { ALL_PERMISSIONS, type Permission } from '../permissions.js';

const permissionSchema = z.enum(ALL_PERMISSIONS as [Permission, ...Permission[]]);

export const createRoleSchema = z.object({
  key: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[a-z][a-z0-9_]*$/),
  name: localizedNameSchema,
  permissions: z.array(permissionSchema).max(ALL_PERMISSIONS.length),
});
export type CreateRoleInput = z.infer<typeof createRoleSchema>;

export const updateRoleSchema = z.object({
  version: versionSchema,
  name: localizedNameSchema.optional(),
  permissions: z.array(permissionSchema).max(ALL_PERMISSIONS.length).optional(),
});
export type UpdateRoleInput = z.infer<typeof updateRoleSchema>;

export const addMemberSchema = z.object({
  email: z.email().toLowerCase(),
  assignments: z
    .array(
      z.object({
        roleId: z.uuid(),
        /** null / omitted = role applies to every branch of the tenant. */
        branchId: z.uuid().nullable().optional(),
      }),
    )
    .min(1),
});
export type AddMemberInput = z.infer<typeof addMemberSchema>;

export const setMemberAssignmentsSchema = addMemberSchema.pick({ assignments: true });
export type SetMemberAssignmentsInput = z.infer<typeof setMemberAssignmentsSchema>;
