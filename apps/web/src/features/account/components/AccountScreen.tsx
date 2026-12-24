import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import '../account.css';

interface AccountScreenProps {
  children: ReactNode;
  className?: string;
}

/** Cadre commun des écrans de compte : fond flou animé et colonne centrée de largeur mobile. */
export function AccountScreen({ children, className }: AccountScreenProps) {
  return (
    <div className="acct">
      <span aria-hidden className="acct-halo acct-halo-1" />
      <span aria-hidden className="acct-halo acct-halo-2" />
      <span aria-hidden className="acct-halo acct-halo-3" />
      <span aria-hidden className="acct-halo acct-halo-4" />
      <main className={cn('mx-auto flex min-h-dvh w-full max-w-md flex-col gap-4 px-5 pb-6 pt-5', className)}>{children}</main>
    </div>
  );
}
