'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, CalendarBlank, MapPin, X } from '@phosphor-icons/react';
import { eventsApi } from '@/lib/api/events.api';
import { bookingsApi } from '@/lib/api/bookings.api';
import { newIdempotencyKey } from '@/lib/api/client';
import { formatDateTime, formatMoney } from '@/lib/format';
import { seatsLeft, sortSeats } from '@/lib/seats';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import SeatMap from '@/components/seats/SeatMap';
import Button from '@/components/ui/Button';
import { ErrorNotice, EventDetailSkeleton } from '@/components/ui/States';
import { FadeIn, SPRING_SNAPPY } from '@/components/motion/MotionPrimitives';

const DEFAULT_MAX_SEATS = 8;
const POLL_MS = 5000;

export default function EventPage() {
  const { id } = useParams();
  const router = useRouter();
  const { user } = useAuth();
  const { notify } = useToast();

  const [event, setEvent] = useState(null);
  const [error, setError] = useState(null);
  const [availability, setAvailability] = useState({ lockedSeats: [], bookedSeats: [] });
  const [selected, setSelected] = useState(() => new Set());
  const [holding, setHolding] = useState(false);

  useEffect(() => {
    eventsApi
      .get(id)
      .then(({ event: e }) => setEvent(e))
      .catch(setError);
  }, [id]);

  const refreshSeats = useCallback(() => {
    bookingsApi.availability(id).then(setAvailability).catch(() => {});
  }, [id]);

  // The seat map is live: poll so seats taken by others disappear while you choose.
  useEffect(() => {
    refreshSeats();
    const timer = setInterval(refreshSeats, POLL_MS);
    return () => clearInterval(timer);
  }, [refreshSeats]);

  // Drop any of your picks that someone else grabbed in the meantime.
  useEffect(() => {
    const gone = new Set([...availability.lockedSeats, ...availability.bookedSeats]);
    setSelected((current) => {
      const next = new Set([...current].filter((s) => !gone.has(s)));
      return next.size === current.size ? current : next;
    });
  }, [availability]);

  const seats = useMemo(() => sortSeats([...selected]), [selected]);
  // One key per distinct selection: a double-click or network retry cannot create two holds.
  const holdKey = useMemo(() => newIdempotencyKey('hold'), [seats.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  const maxSeats = availability.maxSeatsPerBooking ?? DEFAULT_MAX_SEATS;

  const toggle = (seat) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(seat)) next.delete(seat);
      else if (next.size >= maxSeats) notify(`You can pick up to ${maxSeats} seats per booking.`);
      else next.add(seat);
      return next;
    });
  };

  const hold = async () => {
    if (!user) {
      router.push(`/login?next=${encodeURIComponent(`/events/${id}`)}`);
      return;
    }
    setHolding(true);
    try {
      const { booking } = await bookingsApi.hold({ eventId: id, seats }, holdKey);
      window.dispatchEvent(new CustomEvent('bookly:bookings-changed'));
      router.push(`/bookings/${booking.id}`);
    } catch (err) {
      const failed = err.details?.failedSeats;
      notify(failed?.length ? `${failed.join(', ')} ${failed.length > 1 ? 'were' : 'was'} just taken. Pick another seat.` : err.message, 'error');
      refreshSeats();
      setHolding(false);
    }
  };

  if (error) return <ErrorNotice error={error} />;
  if (!event) return <EventDetailSkeleton />;

  const total = event.price * seats.length;
  const left = seatsLeft(event, availability);
  const started = new Date(event.startsAt) <= new Date();

  return (
    <FadeIn>
      <article>
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-marigold"
        >
          <ArrowLeft size={16} weight="bold" aria-hidden="true" />
          <span>All events</span>
        </Link>

        <header className="mt-6 grid gap-6 lg:grid-cols-[1fr_auto] lg:items-end">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-marigold-deep">{event.category}</p>
            <h1 className="mt-2 max-w-3xl font-display text-4xl leading-[1.02] font-extrabold tracking-tight text-balance sm:text-6xl">
              {event.title}
            </h1>
            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-base text-ink-soft sm:text-lg">
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <CalendarBlank size={18} weight="duotone" className="text-marigold-deep" aria-hidden="true" />
                {formatDateTime(event.startsAt)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin size={18} weight="duotone" className="text-marigold-deep" aria-hidden="true" />
                {event.venue}, {event.city}
              </span>
            </div>
          </div>
          <dl className="flex gap-8">
            <div>
              <dt className="text-xs font-medium uppercase tracking-[0.1em] text-ink-soft">Price per seat</dt>
              <dd className="mt-1 font-display text-2xl font-bold tabular-nums">{formatMoney(event.price, event.currency)}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-[0.1em] text-ink-soft">Seats left</dt>
              <dd className="mt-1 font-display text-2xl font-bold tabular-nums">{left}</dd>
            </div>
          </dl>
        </header>

        {event.description && <p className="mt-6 max-w-2xl text-ink-soft">{event.description}</p>}

        {started && (
          <p role="status" className="mt-6 rounded-2xl bg-marigold-soft px-5 py-3 text-sm font-semibold text-marigold-deep">
            This event has already started. Ticket sales are closed.
          </p>
        )}

        <div className="mt-10 grid gap-6 lg:grid-cols-[1fr_320px]">
          <section aria-labelledby="seats-heading" className="min-w-0 rounded-[18px] border border-line bg-card p-4 shadow-[0_12px_36px_-28px_rgba(22,33,62,0.28)] sm:p-8">
            <div className="mb-4 flex items-center justify-between gap-2 border-b border-hairline pb-3">
              <h2 id="seats-heading" className="font-display text-base font-bold text-ink">
                Interactive seat map
              </h2>
              {!started && (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-soft">
                  <span className="relative flex h-2 w-2" aria-hidden="true">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-teal opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-teal" />
                  </span>
                  Live availability
                </span>
              )}
            </div>
            <SeatMap
              layout={event.layout}
              lockedSeats={availability.lockedSeats}
              bookedSeats={availability.bookedSeats}
              selected={selected}
              onToggle={toggle}
              disabled={holding || started}
            />
          </section>

          <aside className="lg:sticky lg:top-24 lg:self-start">
            <div className="ticket ticket-vertical p-6 shadow-[0_20px_50px_-30px_rgba(22,33,62,0.35)] [--stub-y:calc(100%_-_200px)]">
              <div className="min-h-32 pb-8">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="font-display text-xl font-bold">Your seats</h2>
                  {seats.length > 0 && (
                    <span className="text-xs font-medium text-ink-soft tabular-nums">
                      {seats.length}/{maxSeats} max
                    </span>
                  )}
                </div>
                {seats.length === 0 ? (
                  <p className="mt-3 text-sm text-ink-soft">
                    {started ? 'Sales have closed for this event.' : `Tap seats on the map to add them. You can pick up to ${maxSeats}.`}
                  </p>
                ) : (
                  <ul className="mt-3 flex flex-wrap gap-1.5">
                    <AnimatePresence mode="popLayout">
                      {seats.map((s) => (
                        <motion.li
                          key={s}
                          layout
                          initial={{ opacity: 0, scale: 0.75 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.75 }}
                          transition={SPRING_SNAPPY}
                        >
                          <button
                            type="button"
                            onClick={() => toggle(s)}
                            className="inline-flex items-center gap-1 rounded-full bg-marigold-soft px-2.5 py-1 text-sm font-semibold text-marigold-deep tabular-nums transition-colors hover:bg-marigold/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-marigold"
                            aria-label={`Remove seat ${s}`}
                          >
                            <span>{s}</span>
                            <X size={12} weight="bold" aria-hidden="true" />
                          </button>
                        </motion.li>
                      ))}
                    </AnimatePresence>
                  </ul>
                )}
              </div>
              <span className="ticket-perforation" aria-hidden="true" />
              <div className="h-[176px] pt-6">
                <div className="flex items-baseline justify-between">
                  <span className="text-ink-soft tabular-nums">
                    {seats.length} × {formatMoney(event.price, event.currency)}
                  </span>
                  <span className="font-display text-2xl font-bold tabular-nums">{formatMoney(total, event.currency)}</span>
                </div>
                <Button variant="accent" size="lg" className="mt-4 w-full" disabled={started || seats.length === 0} loading={holding} onClick={hold}>
                  {started ? 'Sales closed' : user ? `Hold ${seats.length || ''} seat${seats.length === 1 ? '' : 's'}` : 'Sign in to book'}
                </Button>
                <p className="mt-3 text-center text-xs text-ink-soft">Seats are held for 5 minutes while you pay.</p>
              </div>
            </div>
          </aside>
        </div>
      </article>
    </FadeIn>
  );
}
