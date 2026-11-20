import { expect, test } from '@playwright/test';

test.describe('Arabic browser', () => {
  test.use({ locale: 'ar-SA' });

  test('defaults to Arabic RTL and switches to English LTR', async ({ page }) => {
    await page.goto('/login');
    await expect(page).toHaveURL(/\/ar\/login/);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(
      page
        .getByRole('heading', { name: 'تسجيل الدخول' })
        .or(page.getByText('تسجيل الدخول').first()),
    ).toBeVisible();

    await page.getByRole('link', { name: 'English' }).click();
    await expect(page).toHaveURL(/\/en\/login/);
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  });
});

test.describe('English browser', () => {
  test.use({ locale: 'en-US' });

  test('follows Accept-Language', async ({ page }) => {
    await page.goto('/login');
    await expect(page).toHaveURL(/\/en\/login/);
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  });
});
