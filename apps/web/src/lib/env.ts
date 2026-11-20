/** Public, non-secret configuration. Only NEXT_PUBLIC_* values may be read in the browser. */
export const publicEnv = {
  apiUrl: (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, ''),
};
