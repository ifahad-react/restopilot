'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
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
import { signUp } from '@/lib/auth-client';

const schema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.email(),
  password: z.string().min(8).max(128),
});
type Values = z.infer<typeof schema>;

export function RegisterForm() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const { error } = await signUp.email({ ...values, locale } as Values & { locale: string });
    if (error) {
      setFormError(error.message ?? t.common.error);
      return;
    }
    router.replace(`/${locale}/onboarding`);
  });

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle className="text-2xl">{t.auth.registerTitle}</CardTitle>
        <CardDescription>{t.auth.registerSubtitle}</CardDescription>
      </CardHeader>
      <form onSubmit={onSubmit} noValidate>
        <CardContent className="grid gap-4">
          <FormField id="name" label={t.auth.name} error={errors.name && t.auth.validation.name}>
            <Input
              id="name"
              autoComplete="name"
              aria-invalid={!!errors.name}
              {...register('name')}
            />
          </FormField>
          <FormField
            id="email"
            label={t.auth.email}
            error={errors.email && t.auth.validation.email}
          >
            <Input
              id="email"
              type="email"
              dir="ltr"
              autoComplete="email"
              aria-invalid={!!errors.email}
              {...register('email')}
            />
          </FormField>
          <FormField
            id="password"
            label={t.auth.password}
            error={errors.password && t.auth.validation.password}
          >
            <Input
              id="password"
              type="password"
              dir="ltr"
              autoComplete="new-password"
              aria-invalid={!!errors.password}
              {...register('password')}
            />
          </FormField>
          {formError ? (
            <p
              role="alert"
              className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {formError}
            </p>
          ) : null}
        </CardContent>
        <CardFooter className="mt-6 flex-col gap-4">
          <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? t.common.loading : t.auth.register}
          </Button>
          <p className="text-sm text-muted-foreground">
            {t.auth.haveAccount}{' '}
            <Link href={`/${locale}/login`} className="font-medium text-primary hover:underline">
              {t.auth.loginTitle}
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}
