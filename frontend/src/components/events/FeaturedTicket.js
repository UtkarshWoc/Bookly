'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowUpRight, CalendarBlank, MapPin } from '@phosphor-icons/react';
import { bookingsApi } from '@/lib/api/bookings.api';
import { formatDateTime, formatMoney } from '@/lib/format';
import { seatsLeft } from '@/lib/seats';
import { SPRING_SNAPPY } from '@/components/motion/MotionPrimitives';

// The soonest event, drawn as an oversized ticket with live seat count.
export default function FeaturedTicket({ event }) {
  const [availability, setAvailability] = useState(null);

  useEffect(() => {
    bookingsApi.availability(event.id).then(setAvailability).catch(() => {});
  }, [event.id]);

  const left = seatsLeft(event, availability);
  const capacity = event.layout.rows * event.layout.seatsPerRow;
  const remainingRatio = capacity > 0 ? Math.max(0, Math.min(1, left / capacity)) : 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 14, rotate: 0.75 }}
      animate={{ opacity: 1, y: 0, rotate: 0 }}
      transition={SPRING_SNAPPY}
      whileHover={{ y: -4 }}
      className="will-change-transform"
    >
      <Link
        href={`/events/${event.id}`}
        className="ticket ticket-vertical group block p-6 shadow-[0_24px_60px_-30px_rgba(22,33,62,0.45)] transition-shadow duration-200 hover:shadow-[0_30px_70px_-28px_rgba(22,33,62,0.52)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-marigold [--stub-y:calc(100%_-_128px)] sm:px-8 sm:pt-8"
      >
        <div className="flex min-h-56 flex-col pb-8">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-marigold-deep">
              <span className="relative flex h-2 w-2" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-marigold opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-marigold" />
              </span>
              Coming up next
            </span>
            <ArrowUpRight
              size={18}
              weight="bold"
              className="text-ink-soft transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-ink"
              aria-hidden="true"
            />
          </div>
          <h2 className="mt-3 font-display text-3xl leading-[1.05] font-bold tracking-tight text-balance group-hover:underline group-hover:decoration-marigold group-hover:underline-offset-[6px] sm:text-[40px]">
            {event.title}
          </h2>
          <div className="mt-auto space-y-1.5 pt-6 text-sm text-ink-soft">
            <p className="flex items-center gap-2">
              <MapPin size={15} weight="duotone" className="shrink-0 text-marigold-deep" aria-hidden="true" />
              <span className="truncate">{event.venue}, {event.city}</span>
            </p>
            <p className="flex items-center gap-2 tabular-nums">
              <CalendarBlank size={15} weight="duotone" className="shrink-0 text-marigold-deep" aria-hidden="true" />
              <span>{formatDateTime(event.startsAt)}</span>
            </p>
          </div>
        </div>

        <span className="ticket-perforation" aria-hidden="true" />

        <div className="flex h-[104px] flex-col justify-end pt-6">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.1em] text-ink-soft">Seats left</p>
              <p className="font-display text-4xl font-bold tabular-nums">
                {left}
                <span className="text-lg font-medium text-ink-soft">/{capacity}</span>
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs font-medium uppercase tracking-[0.1em] text-ink-soft">From</p>
              <p className="font-display text-2xl font-bold tabular-nums">{formatMoney(event.price, event.currency)}</p>
            </div>
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-hairline">
            <div
              className="h-full w-full origin-left rounded-full bg-marigold transition-transform duration-500 ease-out"
              style={{ transform: `scaleX(${remainingRatio})` }}
            />
          </div>
        </div>
      </Link>
    </motion.div>
  );
}
