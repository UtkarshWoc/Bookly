'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, ClockCountdown } from '@phosphor-icons/react';
import { bookingsApi } from '@/lib/api/bookings.api';
import { dateParts, formatMoney, formatTime } from '@/lib/format';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import StatusPill from '@/components/ui/StatusPill';
import { BookingsSkeleton, EmptyState, ErrorNotice } from '@/components/ui/States';
import { FadeIn, SPRING_SNAPPY } from '@/components/motion/MotionPrimitives';

const TABS = [
  { id: 'upcoming', label: 'Upcoming', match: (b) => b.status === 'CONFIRMED' && new Date(b.event.startsAt) > new Date() },
  { id: 'pending', label: 'Awaiting payment', match: (b) => b.status === 'PENDING' },
  {
    id: 'history',
    label: 'History',
    match: (b) => !['PENDING'].includes(b.status) && !(b.status === 'CONFIRMED' && new Date(b.event.startsAt) > new Date()),
  },
];

function BookingRow({ booking }) {
  const { day, month } = dateParts(booking.event.startsAt);
  const href = `/bookings/${booking.id}`;
  return (
    <li>
      <Link
        href={href}
        className="group flex items-center gap-4 rounded-2xl border border-line bg-card p-3 pr-5 transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-ink/40 hover:shadow-[0_12px_30px_-18px_rgba(22,33,62,0.35)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-marigold"
      >
        <div className="grid size-16 shrink-0 place-items-center rounded-xl bg-ink text-center text-white">
          <span className="font-display text-2xl leading-none font-bold text-marigold tabular-nums">{day}</span>
          <span className="-mt-3 text-xs uppercase tracking-[0.06em]">{month}</span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-lg font-semibold group-hover:underline group-hover:decoration-marigold group-hover:underline-offset-4">
            {booking.event.title}
          </p>
          <p className="truncate text-sm text-ink-soft tabular-nums">
            {booking.event.venue} at {formatTime(booking.event.startsAt)} · seats {booking.seats.join(', ')}
          </p>
          <div className="mt-1.5 flex items-center gap-2 sm:hidden">
            <StatusPill status={booking.status} />
            <span className="text-xs font-semibold tabular-nums">{formatMoney(booking.amount, booking.currency)}</span>
          </div>
        </div>
        <div className="hidden items-center gap-3 sm:flex">
          <div className="flex flex-col items-end gap-1">
            <StatusPill status={booking.status} />
            <span className="text-sm font-semibold tabular-nums">{formatMoney(booking.amount, booking.currency)}</span>
          </div>
          <ArrowRight
            size={16}
            weight="bold"
            className="text-ink-soft transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-ink"
            aria-hidden="true"
          />
        </div>
      </Link>
    </li>
  );
}

export default function MyTicketsPage() {
  const { allowed } = useRequireAuth();
  const [bookings, setBookings] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('upcoming');
  const [tabHydrated, setTabHydrated] = useState(false);

  useEffect(() => {
    const initialTab = new URLSearchParams(window.location.search).get('tab');
    if (initialTab && TABS.some((t) => t.id === initialTab)) setTab(initialTab);
    setTabHydrated(true);
  }, []);

  useEffect(() => {
    if (!tabHydrated) return;
    const params = new URLSearchParams(window.location.search);
    if (tab === 'upcoming') params.delete('tab');
    else params.set('tab', tab);
    const qs = params.toString();
    window.history.replaceState(null, '', qs ? `${window.location.pathname}?${qs}` : window.location.pathname);
  }, [tab, tabHydrated]);

  const load = useCallback(() => {
    bookingsApi.list().then((r) => setBookings(r.data)).catch(setError);
  }, []);

  useEffect(() => {
    if (!allowed) return undefined;
    load();
    window.addEventListener('bookly:bookings-changed', load);
    return () => window.removeEventListener('bookly:bookings-changed', load);
  }, [allowed, load]);

  const groups = useMemo(
    () => Object.fromEntries(TABS.map((t) => [t.id, (bookings || []).filter(t.match)])),
    [bookings],
  );

  if (!allowed || (!bookings && !error)) return <BookingsSkeleton />;
  if (error) return <ErrorNotice error={error} />;

  const list = groups[tab];

  return (
    <FadeIn>
      <div>
        <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl">My tickets</h1>

        <div role="tablist" aria-label="Booking status" className="mt-8 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line">
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className={`relative shrink-0 px-4 py-2.5 font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-marigold ${
                  active ? 'text-ink' : 'text-ink-soft hover:text-ink'
                }`}
              >
                <span>{t.label}</span>{' '}
                <span className="text-ink-soft tabular-nums">{groups[t.id].length}</span>
                {active && (
                  <motion.span
                    layoutId="booking-tab-indicator"
                    transition={SPRING_SNAPPY}
                    className="absolute right-0 bottom-0 left-0 h-0.5 rounded-full bg-marigold"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-6" role="tabpanel">
          {tab === 'upcoming' && groups.pending.length > 0 && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-marigold/30 bg-marigold-soft px-4 py-3 text-sm">
              <span className="inline-flex items-center gap-2 font-medium text-marigold-deep">
                <ClockCountdown size={17} weight="duotone" className="shrink-0" aria-hidden="true" />
                <span>
                  You have {groups.pending.length} seat hold{groups.pending.length === 1 ? '' : 's'} waiting for payment.
                </span>
              </span>
              <button
                type="button"
                onClick={() => setTab('pending')}
                className="shrink-0 font-semibold text-marigold-deep underline underline-offset-4 hover:text-ink"
              >
                View hold{groups.pending.length === 1 ? '' : 's'}
              </button>
            </div>
          )}
          {list.length === 0 ? (
            <EmptyState
              title={tab === 'upcoming' ? 'No upcoming tickets yet' : tab === 'pending' ? 'Nothing waiting for payment' : 'No past bookings'}
              actionHref="/"
              actionLabel="Browse events"
            >
              {tab === 'upcoming' ? 'Find an event, pick your seats, and your tickets will appear here.' : null}
            </EmptyState>
          ) : (
            <ul className="flex flex-col gap-3">
              {list.map((b) => (
                <BookingRow key={b.id} booking={b} />
              ))}
            </ul>
          )}
        </div>
      </div>
    </FadeIn>
  );
}
