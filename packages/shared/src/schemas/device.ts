import { z } from 'zod';

export const DEVICE_TYPES = ['POS', 'KDS', 'SIGNAGE', 'WAITER'] as const;
export type DeviceType = (typeof DEVICE_TYPES)[number];

export const registerDeviceSchema = z.object({
  /** Generated on the device on first launch and stored in IndexedDB. */
  id: z.uuid(),
  name: z.string().trim().min(1).max(80),
  type: z.enum(DEVICE_TYPES),
});
export type RegisterDeviceInput = z.infer<typeof registerDeviceSchema>;
