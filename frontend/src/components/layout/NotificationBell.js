'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, Bell, Check, Checks } from '@phosphor-icons/react';
import { notificationsApi } from '@/lib/api/notifications.api';
import { timeAgo } from '@/lib/format';
import { SPRING_SNAPPY } from '@/components/motion/MotionPrimitives';

const POLL_MS = 15000;

export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState({ data: [], unread: 0 });
  const panelRef = useRef(null);

  const load = useCallback(() => {
    notificationsApi.list().then(setState).catch(() => {});
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, POLL_MS);
    window.addEventListener('bookly:bookings-changed', load);
    return () => {
      clearInterval(timer);
      window.removeEventListener('bookly:bookings-changed', load);
    };
  }, [load]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (e.key === 'Escape' || (e.type === 'mousedown' && !panelRef.current?.contains(e.target))) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  const markAll = async () => {
    await notificationsApi.markAllRead().catch(() => {});
    load();
  };

  const markOne = async (n) => {
    if (!n.read) {
      setState((prev) => ({
        data: prev.data.map((item) => (item.id === n.id ? { ...item, read: true } : item)),
        unread: Math.max(0, prev.unread - 1),
      }));
      await notificationsApi.markRead(n.id).catch(() => {});
    }
    if (n.bookingId) setOpen(false);
  };

  return (
    <div className="relative" ref={panelRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="relative grid size-10 place-items-center rounded-full transition-colors hover:bg-ink/5 active:scale-[0.96]"
        aria-label={`Notifications${state.unread ? `, ${state.unread} unread` : ''}`}
        aria-expanded={open}
      >
        <Bell size={20} weight={open ? 'fill' : 'regular'} aria-hidden="true" />
        <AnimatePresence>
          {state.unread > 0 && (
            <motion.span
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0 }}
              transition={SPRING_SNAPPY}
              className="absolute top-1 right-1 grid min-w-4 place-items-center rounded-full bg-marigold px-1 text-[10px] font-bold tabular-nums text-ink"
            >
              {state.unread}
            </motion.span>
          )}
        </AnimatePresence>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.97 }}
            transition={SPRING_SNAPPY}
            className="absolute right-0 z-40 mt-2 w-[min(92vw,390px)] origin-top-right overflow-hidden rounded-2xl border border-line bg-card shadow-[0_24px_48px_-16px_rgba(22,33,62,0.28)]"
          >
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <p className="font-display font-bold">Notifications</p>
              {state.unread > 0 && (
                <button
                  type="button"
                  onClick={markAll}
                  className="inline-flex items-center gap-1 text-sm font-semibold text-teal transition-colors hover:text-ink"
                >
                  <Checks size={15} weight="bold" aria-hidden="true" />
                  Mark all as read
                </button>
              )}
            </div>
            <ul className="max-h-96 overflow-y-auto overscroll-contain">
              {state.data.length === 0 && (
                <li className="px-4 py-8 text-center text-sm text-ink-soft">
                  Booking updates will show up here.
                </li>
              )}
              {state.data.map((n) => (
                <li
                  key={n.id}
                  className={`border-b border-line/70 transition-colors last:border-0 ${
                    n.read ? 'hover:bg-paper/40' : 'bg-marigold-soft/40 hover:bg-marigold-soft/60'
                  }`}
                >
                  <div className="px-4 py-3">
                    <div className="flex items-baseline justify-between gap-3">
                      {n.bookingId ? (
                        <Link
                          href={`/bookings/${n.bookingId}`}
                          onClick={() => markOne(n)}
                          className="inline-flex items-center gap-1 text-sm font-semibold text-ink hover:underline"
                        >
                          {n.title}
                          <ArrowUpRight size={13} weight="bold" aria-hidden="true" />
                        </Link>
                      ) : (
                        <p className="text-sm font-semibold">{n.title}</p>
                      )}
                      <span className="shrink-0 text-xs tabular-nums text-ink-soft">{timeAgo(n.createdAt)}</span>
                    </div>
                    <p className="mt-0.5 text-sm text-ink-soft">{n.message}</p>
                    {!n.read && (
                      <button
                        type="button"
                        onClick={() => markOne(n)}
                        className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-teal transition-colors hover:text-ink"
                      >
                        <Check size={12} weight="bold" aria-hidden="true" />
                        Mark as read
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
