import { LocaleSwitcher } from '@/components/locale-switcher';

export default function AuthLayout({ children }: LayoutProps<'/[locale]'>) {
  return (
    <main className="flex min-h-dvh flex-col bg-muted/40">
      <header className="flex justify-end p-4">
        <LocaleSwitcher />
      </header>
      <div className="flex flex-1 items-center justify-center px-4 pb-16">{children}</div>
    </main>
  );
}
