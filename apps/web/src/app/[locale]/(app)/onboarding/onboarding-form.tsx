'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { slugSchema, uuidv7, vatNumberSchema, type CreateTenantInput } from '@restopilot/shared';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/provider';
import { api, ApiError } from '@/lib/api';
import { useWorkspace } from '@/stores/workspace';

const schema = z.object({
  nameAr: z.string().trim().min(1).max(120),
  nameEn: z.string().trim().max(120).optional(),
  slug: slugSchema,
  vatNumber: z.union([vatNumberSchema, z.literal('')]).optional(),
  branchName: z.string().trim().min(1).max(120),
  branchCode: z.string().trim().min(1).max(20),
});
type Values = z.infer<typeof schema>;

export function OnboardingForm() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const queryClient = useQueryClient();
  const setTenant = useWorkspace((s) => s.setTenant);
  // One id + key per form instance so a double submit or retry never creates two businesses.
  const [tenantId] = useState(() => uuidv7());
  const [idempotencyKey] = useState(() => uuidv7());
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { branchCode: 'MAIN' } });

  const create = useMutation({
    mutationFn: (payload: CreateTenantInput) =>
      api<{ tenant: { id: string } }>('/tenants', {
        method: 'POST',
        body: payload,
        scoped: false,
        idempotencyKey,
      }),
    onSuccess: async ({ tenant }) => {
      setTenant(tenant.id);
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      router.replace(`/${locale}/dashboard`);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'ALREADY_EXISTS')
        setError('slug', { message: t.onboarding.slugTaken });
      else setFormError(error.message || t.common.error);
    },
  });

  const onSubmit = handleSubmit((v) => {
    setFormError(null);
    create.mutate({
      id: tenantId,
      slug: v.slug,
      name: { ar: v.nameAr, en: v.nameEn || undefined },
      vatNumber: v.vatNumber || undefined,
      defaultLocale: locale,
      firstBranch: { code: v.branchCode, name: { ar: v.branchName } },
    });
  });

  const required = t.onboarding.validation.required;

  return (
    <Card className="mx-auto w-full max-w-2xl">
      <CardHeader>
        <CardTitle className="text-2xl">{t.onboarding.title}</CardTitle>
        <CardDescription>{t.onboarding.subtitle}</CardDescription>
      </CardHeader>
      <form onSubmit={onSubmit} noValidate>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FormField id="nameAr" label={t.onboarding.nameAr} error={errors.nameAr && required}>
            <Input id="nameAr" dir="rtl" aria-invalid={!!errors.nameAr} {...register('nameAr')} />
          </FormField>
          <FormField id="nameEn" label={t.onboarding.nameEn}>
            <Input id="nameEn" dir="ltr" {...register('nameEn')} />
          </FormField>
          <FormField
            id="slug"
            label={t.onboarding.slug}
            hint={t.onboarding.slugHint}
            error={
              errors.slug &&
              (errors.slug.message === t.onboarding.slugTaken
                ? t.onboarding.slugTaken
                : t.onboarding.validation.slug)
            }
          >
            <Input
              id="slug"
              dir="ltr"
              autoCapitalize="none"
              aria-invalid={!!errors.slug}
              {...register('slug')}
            />
          </FormField>
          <FormField
            id="vatNumber"
            label={t.onboarding.vatNumber}
            error={errors.vatNumber && t.onboarding.validation.vat}
          >
            <Input
              id="vatNumber"
              dir="ltr"
              inputMode="numeric"
              aria-invalid={!!errors.vatNumber}
              {...register('vatNumber')}
            />
          </FormField>
          <FormField
            id="branchName"
            label={t.onboarding.branchName}
            error={errors.branchName && required}
          >
            <Input id="branchName" aria-invalid={!!errors.branchName} {...register('branchName')} />
          </FormField>
          <FormField
            id="branchCode"
            label={t.onboarding.branchCode}
            error={errors.branchCode && required}
          >
            <Input
              id="branchCode"
              dir="ltr"
              aria-invalid={!!errors.branchCode}
              {...register('branchCode')}
            />
          </FormField>
          {formError ? (
            <p
              role="alert"
              className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive sm:col-span-2"
            >
              {formError}
            </p>
          ) : null}
        </CardContent>
        <CardFooter className="mt-6">
          <Button type="submit" size="lg" className="w-full sm:w-auto" disabled={create.isPending}>
            {create.isPending ? t.common.loading : t.onboarding.submit}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
