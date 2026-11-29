import Link from 'next/link';
import { ArrowRight, MapPin } from '@phosphor-icons/react/dist/ssr';
import { dateParts, formatMoney, formatTime } from '@/lib/format';

// One event as a horizontal ticket: date block, details, and a price stub.
export default function EventStrip({ event }) {
  const { day, month, weekday } = dateParts(event.startsAt);

  return (
    <li>
      <Link
        href={`/events/${event.id}`}
        className="ticket group grid grid-cols-[72px_1fr] items-stretch gap-0 [--stub-x:calc(100%_-_156px)] transition-[transform,box-shadow] duration-200 ease-out hover:-translate-y-0.5 hover:shadow-[0_14px_34px_-16px_rgba(22,33,62,0.42)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-marigold sm:grid-cols-[88px_1fr_156px] max-sm:[--notch:0px]"
      >
        <div className="flex flex-col items-center justify-center rounded-l-[18px] bg-ink py-4 text-white">
          <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-white/70">{weekday}</span>
          <span className="font-display text-3xl leading-none font-bold text-marigold tabular-nums">{day}</span>
          <span className="text-xs font-medium uppercase tracking-[0.06em] text-white/90">{month}</span>
        </div>

        <div className="min-w-0 px-4 py-4 sm:px-6">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-marigold-deep">{event.category}</p>
          <h3 className="mt-1 truncate font-display text-lg leading-snug font-semibold text-ink group-hover:underline group-hover:decoration-marigold group-hover:underline-offset-4 sm:text-xl">
            {event.title}
          </h3>
          <p className="mt-1.5 flex items-center gap-1.5 truncate text-sm text-ink-soft">
            <MapPin size={14} weight="duotone" className="shrink-0 text-ink-soft" aria-hidden="true" />
            <span className="truncate tabular-nums">
              {event.venue}, {event.city} · {formatTime(event.startsAt)}
            </span>
          </p>
          <p className="mt-2 text-sm font-semibold tabular-nums sm:hidden">
            From {formatMoney(event.price, event.currency)}
          </p>
        </div>

        <span className="ticket-perforation hidden sm:block" aria-hidden="true" />
        <div className="hidden flex-col items-center justify-center px-4 text-center sm:flex">
          <span className="font-display text-xl font-bold tabular-nums">
            {formatMoney(event.price, event.currency)}
          </span>
          <span className="mt-1 inline-flex items-center gap-1 text-sm font-semibold text-teal">
            <span>Choose seats</span>
            <ArrowRight
              size={14}
              weight="bold"
              className="transition-transform duration-150 group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </span>
        </div>
      </Link>
    </li>
  );
}
