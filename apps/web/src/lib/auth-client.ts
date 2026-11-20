'use client';

import { createAuthClient } from 'better-auth/react';
import { publicEnv } from './env';

/** Better Auth client. Sessions live in an HttpOnly cookie set by the API. */
export const authClient = createAuthClient({
  baseURL: publicEnv.apiUrl,
  basePath: '/api/auth',
  fetchOptions: { credentials: 'include' },
});

export const { useSession, signIn, signUp, signOut } = authClient;
