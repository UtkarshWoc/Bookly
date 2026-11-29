'use client';

import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { buildSeatGrid } from '@/lib/seats';
import { SPRING_SNAPPY } from '@/components/motion/MotionPrimitives';

const SEAT_BASE =
  'relative grid size-7 shrink-0 place-items-center rounded-t-[9px] rounded-b-[4px] border text-[10px] font-semibold tabular-nums transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-marigold sm:size-8';

function seatState(seat, { selected, locked, booked }) {
  if (selected.has(seat)) return 'selected';
  if (booked.has(seat)) return 'booked';
  if (locked.has(seat)) return 'held';
  return 'open';
}

const STATE_CLASSES = {
  open: 'border-teal/50 bg-card text-teal hover:border-teal hover:bg-teal-soft',
  selected: 'border-marigold bg-marigold text-ink shadow-[0_3px_10px_-3px_rgba(22,33,62,0.35)]',
  held: 'seat-held cursor-not-allowed text-transparent',
  booked: 'cursor-not-allowed border-sold bg-sold text-transparent',
};

const STATE_LABELS = { open: 'available', selected: 'selected', held: 'held by someone else', booked: 'sold' };

/**
 * Theatre-style seat chart. Rows are lettered from the stage back; an aisle
 * splits each row in half. Seats you hold for this booking show as "selected".
 */
export default function SeatMap({ layout, lockedSeats = [], bookedSeats = [], selected, onToggle, disabled = false }) {
  const grid = buildSeatGrid(layout);
  const locked = new Set(lockedSeats);
  const booked = new Set(bookedSeats);
  const aisleAfter = Math.ceil(layout.seatsPerRow / 2);
  const scrollerRef = useRef(null);
  const [overflowing, setOverflowing] = useState(false);

  // On narrow screens, start centred on the stage like a real seat chart.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const wide = el.scrollWidth > el.clientWidth;
    setOverflowing(wide);
    if (wide) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  }, [layout.rows, layout.seatsPerRow]);

  return (
    <div>
      {overflowing && <p className="mb-3 text-center text-sm text-ink-soft">Swipe sideways to see the whole row.</p>}
      <div ref={scrollerRef} className="overflow-x-auto pb-2">
        <div className="mx-auto w-max px-2">
          <svg viewBox="0 0 400 48" className="mx-auto mb-6 w-full max-w-md" aria-hidden="true">
            <path d="M10 40 Q200 -8 390 40" fill="none" stroke="currentColor" strokeWidth="3" className="text-ink" />
            <text
              x="200"
              y="42"
              textAnchor="middle"
              className="fill-ink-soft text-[11px] font-semibold tracking-[0.18em] uppercase"
            >
              Stage
            </text>
          </svg>

          <div role="grid" aria-label="Seat map" className="flex flex-col gap-1.5">
            {grid.map(({ row, seats }) => (
              <div role="row" key={row} className="flex items-center gap-1.5">
                <span className="w-5 text-center text-xs font-semibold text-ink-soft" aria-hidden="true">
                  {row}
                </span>
                {seats.map((seat, i) => {
                  const state = seatState(seat, { selected, locked, booked });
                  const unavailable = state === 'held' || state === 'booked';
                  const interactive = !disabled && !unavailable;
                  return (
                    <span role="gridcell" key={seat} className={`flex ${i + 1 === aisleAfter ? 'mr-5' : ''}`}>
                      <motion.button
                        type="button"
                        className={`${SEAT_BASE} ${STATE_CLASSES[state]}`}
                        aria-label={`Row ${row}, seat ${seat.slice(1)}, ${STATE_LABELS[state]}`}
                        aria-pressed={state === 'selected'}
                        disabled={!interactive}
                        whileTap={interactive ? { scale: 0.88 } : undefined}
                        whileHover={state === 'open' && interactive ? { y: -1.5 } : undefined}
                        animate={state === 'selected' ? { scale: 1.04 } : { scale: 1 }}
                        transition={SPRING_SNAPPY}
                        onClick={() => onToggle(seat)}
                      >
                        {seat.slice(1)}
                      </motion.button>
                    </span>
                  );
                })}
                <span className="w-5 text-center text-xs font-semibold text-ink-soft" aria-hidden="true">
                  {row}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <ul className="mt-6 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-ink-soft">
        {[
          ['open', 'Available'],
          ['selected', 'Your pick'],
          ['held', 'Being booked'],
          ['booked', 'Sold'],
        ].map(([state, label]) => (
          <li key={state} className="flex items-center gap-2">
            <span className={`${SEAT_BASE} !size-4 ${STATE_CLASSES[state]}`} aria-hidden="true" />
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}
