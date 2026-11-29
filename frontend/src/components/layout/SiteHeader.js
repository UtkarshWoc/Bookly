'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { List, SignOut, X } from '@phosphor-icons/react';
import { useAuth } from '@/context/AuthContext';
import { ButtonLink } from '@/components/ui/Button';
import { SPRING_SNAPPY } from '@/components/motion/MotionPrimitives';
import NotificationBell from './NotificationBell';

function NavLink({ href, children, onClick, mobile = false }) {
  const pathname = usePathname();
  const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
  return (
    <Link
      href={href}
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`relative rounded-full px-3.5 py-2 text-[15px] font-medium whitespace-nowrap transition-colors duration-150 ${
        active ? 'text-white' : 'text-ink hover:bg-ink/5'
      } ${mobile && active ? 'bg-ink' : ''}`}
    >
      {!mobile && active && (
        <motion.span
          layoutId="nav-active-pill"
          transition={SPRING_SNAPPY}
          className="absolute inset-0 -z-10 rounded-full bg-ink"
          aria-hidden="true"
        />
      )}
      <span className="relative z-10">{children}</span>
    </Link>
  );
}

export function Wordmark() {
  return (
    <Link href="/" translate="no" className="flex shrink-0 items-center gap-2 font-display text-[22px] font-bold tracking-tight">
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden="true">
        <path fill="currentColor" d="M4 8a3 3 0 0 1 3-3h18a3 3 0 0 1 3 3v4a4 4 0 0 0 0 8v4a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-4a4 4 0 0 0 0-8z" />
        <path stroke="#e8a23a" strokeWidth="2" strokeDasharray="2 2" d="M20 7v18" />
      </svg>
      Bookly
    </Link>
  );
}

export default function SiteHeader() {
  const { ready, user, isAdmin, logout } = useAuth();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const close = () => setMenuOpen(false);

  const links = [
    { href: '/', label: 'Events' },
    ...(user ? [{ href: '/bookings', label: 'My tickets' }] : []),
    { href: '/explorer', label: 'API explorer' },
    ...(isAdmin ? [{ href: '/admin', label: 'Manage events' }] : []),
  ];

  const signOut = async () => {
    close();
    await logout();
    router.push('/');
  };

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-paper/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
        <Wordmark />

        <nav aria-label="Main" className="ml-4 hidden items-center gap-1 md:flex">
          {links.map((l) => (
            <NavLink key={l.href} href={l.href}>
              {l.label}
            </NavLink>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {ready && user && <NotificationBell />}
          {ready && user && (
            <div className="hidden items-center gap-3 md:flex">
              <span className="rounded-full bg-card px-3 py-1 text-sm font-medium text-ink ring-1 ring-line">
                {user.name.split(' ')[0]}
              </span>
              <button
                type="button"
                onClick={signOut}
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-ink-soft transition-colors hover:bg-ink/5 hover:text-ink"
              >
                <SignOut size={16} weight="bold" aria-hidden="true" />
                Sign out
              </button>
            </div>
          )}
          {ready && !user && (
            <ButtonLink href="/login" size="sm" className="hidden md:inline-flex">
              Sign in
            </ButtonLink>
          )}
          <button
            type="button"
            className="grid size-10 place-items-center rounded-full transition-colors hover:bg-ink/5 md:hidden"
            onClick={() => setMenuOpen((o) => !o)}
            aria-expanded={menuOpen}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
          >
            {menuOpen ? <X size={20} weight="bold" aria-hidden="true" /> : <List size={20} weight="bold" aria-hidden="true" />}
          </button>
        </div>
      </div>

      <AnimatePresence>
        {menuOpen && (
          <motion.nav
            aria-label="Mobile"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden border-t border-line bg-paper md:hidden"
          >
            <div className="flex flex-col gap-1 px-4 py-3">
              {links.map((l) => (
                <NavLink key={l.href} href={l.href} onClick={close} mobile>
                  {l.label}
                </NavLink>
              ))}
              {user ? (
                <button
                  type="button"
                  onClick={signOut}
                  className="inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-left font-medium text-ink transition-colors hover:bg-ink/5"
                >
                  <SignOut size={16} weight="bold" aria-hidden="true" />
                  Sign out ({user.name.split(' ')[0]})
                </button>
              ) : (
                <NavLink href="/login" onClick={close} mobile>
                  Sign in
                </NavLink>
              )}
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
}
