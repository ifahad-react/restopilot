/** Response shapes of the REST API used by the web app. */
export interface MeResponse {
  user: { id: string; name: string; email: string; locale: string };
  tenants: Array<{
    id: string;
    slug: string;
    nameAr: string;
    nameEn: string | null;
    status: string;
    membershipId: string;
    isOwner: boolean;
  }>;
}

export interface Branch {
  id: string;
  tenantId: string;
  code: string;
  nameAr: string;
  nameEn: string | null;
  city: string | null;
  isActive: boolean;
  version: number;
}

export const localized = (locale: string, ar: string, en: string | null | undefined) =>
  locale === 'en' && en ? en : ar;
