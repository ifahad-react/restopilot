import { z } from 'zod';

export const uuidSchema = z.uuid();

/** Bilingual display name. Arabic is required because Arabic is the primary locale. */
export const localizedNameSchema = z.object({
  ar: z.string().trim().min(1).max(120),
  en: z.string().trim().min(1).max(120).optional(),
});

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(40)
  .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/, 'lowercase letters, digits and dashes only');

/** Saudi VAT registration number: 15 digits, starts and ends with 3. */
export const vatNumberSchema = z.string().regex(/^3\d{13}3$/, 'invalid VAT number');

/** Saudi Commercial Registration: 10 digits. */
export const crNumberSchema = z.string().regex(/^\d{10}$/, 'invalid CR number');

export const paginationQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/** Optimistic-concurrency token sent back on updates. */
export const versionSchema = z.number().int().min(0);

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    requestId?: string;
    details?: unknown;
  };
}
