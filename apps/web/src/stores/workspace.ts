'use client';

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

interface WorkspaceState {
  tenantId: string | null;
  branchId: string | null;
  setTenant: (tenantId: string | null) => void;
  setBranch: (branchId: string | null) => void;
  reset: () => void;
}

/** The business and branch the user is currently working in (sent as x-tenant-id / x-branch-id). */
export const useWorkspace = create<WorkspaceState>()(
  persist(
    (set) => ({
      tenantId: null,
      branchId: null,
      setTenant: (tenantId) => set({ tenantId, branchId: null }),
      setBranch: (branchId) => set({ branchId }),
      reset: () => set({ tenantId: null, branchId: null }),
    }),
    { name: 'restopilot.workspace', storage: createJSONStorage(() => localStorage) },
  ),
);
