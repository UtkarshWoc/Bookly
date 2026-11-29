import { CalendarBlank, MapPin, Ticket } from '@phosphor-icons/react/dist/ssr';
import { formatDateTime, formatMoney } from '@/lib/format';
import { FadeIn } from '@/components/motion/MotionPrimitives';
import Barcode from './Barcode';

// A confirmed booking rendered as an admission ticket.
export default function TicketCard({ booking }) {
  return (
    <FadeIn y={16}>
      <div className="ticket ticket-vertical mx-auto max-w-md p-7 shadow-[0_24px_60px_-30px_rgba(22,33,62,0.45)] [--stub-y:calc(100%_-_132px)]">
        <div className="pb-8">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-teal tabular-nums">
            <Ticket size={15} weight="duotone" aria-hidden="true" />
            <span>Admit {booking.seats.length}</span>
          </p>
          <h2 className="mt-2 font-display text-3xl leading-tight font-bold text-balance">{booking.event.title}</h2>
          <div className="mt-3 space-y-1 text-sm text-ink-soft">
            <p className="flex items-center gap-1.5 tabular-nums">
              <CalendarBlank size={15} weight="duotone" className="text-marigold-deep" aria-hidden="true" />
              <span>{formatDateTime(booking.event.startsAt)}</span>
            </p>
            <p className="flex items-center gap-1.5">
              <MapPin size={15} weight="duotone" className="text-marigold-deep" aria-hidden="true" />
              <span>
                {booking.event.venue}, {booking.event.city}
              </span>
            </p>
          </div>
          <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-hairline pt-4">
            <div>
              <dt className="text-xs font-medium uppercase tracking-[0.1em] text-ink-soft">Seats</dt>
              <dd className="mt-0.5 font-display text-xl font-bold tabular-nums">{booking.seats.join(', ')}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-[0.1em] text-ink-soft">Paid</dt>
              <dd className="mt-0.5 font-display text-xl font-bold tabular-nums">
                {formatMoney(booking.amount, booking.currency)}
              </dd>
            </div>
          </dl>
        </div>
        <span className="ticket-perforation" aria-hidden="true" />
        <div className="h-[104px] pt-7">
          <Barcode value={booking.id} className="h-14 w-full text-ink" />
          <p className="mt-2 text-center font-mono text-xs tracking-[0.18em] text-ink-soft">{booking.id.toUpperCase()}</p>
        </div>
      </div>
    </FadeIn>
  );
}
