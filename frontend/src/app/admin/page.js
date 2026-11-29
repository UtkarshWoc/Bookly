'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { PencilSimple, Plus, Trash, Warning } from '@phosphor-icons/react';
import { eventsApi } from '@/lib/api/events.api';
import { formatDateTime, formatMoney } from '@/lib/format';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { useToast } from '@/context/ToastContext';
import EventForm from '@/components/admin/EventForm';
import Button from '@/components/ui/Button';
import { BookingsSkeleton, ErrorNotice } from '@/components/ui/States';
import { EASE_OUT, FadeIn, SPRING_SNAPPY } from '@/components/motion/MotionPrimitives';

export default function AdminPage() {
  const { allowed } = useRequireAuth({ admin: true });
  const { notify } = useToast();

  const [events, setEvents] = useState(null);
  const [categories, setCategories] = useState([]);
  const [loadError, setLoadError] = useState(null);
  const [editing, setEditing] = useState(null); // null | 'new' | event
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // A cache-busting param skips the gateway's 15s proxy_cache so edits show immediately.
  const load = useCallback(() => {
    eventsApi
      .list({ upcoming: 'false', limit: 50, fresh: Date.now() })
      .then((r) => setEvents(r.data))
      .catch(setLoadError);
  }, []);

  useEffect(() => {
    if (!allowed) return;
    load();
    eventsApi.categories().then((r) => setCategories(r.categories)).catch(() => {});
  }, [allowed, load]);

  useEffect(() => {
    if (!confirmDelete) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !deleting) setConfirmDelete(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmDelete, deleting]);

  const save = async (body) => {
    setSaving(true);
    setSaveError(null);
    try {
      if (editing === 'new') await eventsApi.create(body);
      else await eventsApi.update(editing.id, body);
      notify(editing === 'new' ? 'Event created' : 'Changes saved', 'success');
      setEditing(null);
      load();
    } catch (err) {
      setSaveError(err);
    } finally {
      setSaving(false);
    }
  };

  const confirmRemove = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await eventsApi.remove(confirmDelete.id);
      notify('Event deleted', 'success');
      setConfirmDelete(null);
      load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setDeleting(false);
    }
  };

  if (!allowed) return <BookingsSkeleton />;

  return (
    <FadeIn>
      <div>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl">Manage events</h1>
            <p className="mt-2 text-ink-soft">
              The public catalog may take up to 15 seconds to show changes, because the gateway caches it.
            </p>
          </div>
          {!editing && (
            <Button
              variant="accent"
              onClick={() => {
                setSaveError(null);
                setEditing('new');
              }}
            >
              <Plus size={16} weight="bold" aria-hidden="true" />
              <span>New event</span>
            </Button>
          )}
        </div>

        <AnimatePresence>
          {editing && (
            <motion.section
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.22, ease: EASE_OUT }}
              className="mt-8 rounded-[18px] border border-line bg-card p-6 shadow-[0_12px_36px_-28px_rgba(22,33,62,0.28)]"
            >
              <h2 className="mb-5 font-display text-2xl font-bold">
                {editing === 'new' ? 'New event' : `Edit ${editing.title}`}
              </h2>
              <EventForm
                key={editing === 'new' ? 'new' : editing.id}
                event={editing === 'new' ? null : editing}
                categories={categories}
                onSubmit={save}
                onCancel={() => setEditing(null)}
                saving={saving}
                error={saveError}
              />
            </motion.section>
          )}
        </AnimatePresence>

        <div className="mt-8">
          {loadError && <ErrorNotice error={loadError} onRetry={load} />}
          {!events && !loadError && <BookingsSkeleton />}
          {events && (
            <div className="overflow-x-auto rounded-[18px] border border-line bg-card shadow-[0_10px_30px_-24px_rgba(22,33,62,0.22)]">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="border-b border-line bg-paper/45 text-xs uppercase tracking-[0.08em] text-ink-soft">
                  <tr>
                    <th className="px-5 py-3.5 font-semibold">Event</th>
                    <th className="px-5 py-3.5 font-semibold">When</th>
                    <th className="px-5 py-3.5 font-semibold">Seats</th>
                    <th className="px-5 py-3.5 font-semibold">Price</th>
                    <th className="px-5 py-3.5">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((e) => (
                    <tr key={e.id} className="border-b border-line/70 transition-colors hover:bg-paper/40 last:border-0">
                      <td className="px-5 py-3.5">
                        <Link href={`/events/${e.id}`} className="font-semibold hover:underline hover:decoration-marigold">
                          {e.title}
                        </Link>
                        <p className="text-ink-soft">
                          {e.category}, {e.venue}, {e.city}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap tabular-nums">{formatDateTime(e.startsAt)}</td>
                      <td className="px-5 py-3.5 tabular-nums">
                        {e.layout.rows} × {e.layout.seatsPerRow}
                      </td>
                      <td className="px-5 py-3.5 font-semibold tabular-nums">{formatMoney(e.price, e.currency)}</td>
                      <td className="px-5 py-3.5">
                        <div className="flex justify-end gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setSaveError(null);
                              setEditing(e);
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                          >
                            <PencilSimple size={14} weight="bold" aria-hidden="true" />
                            <span>Edit</span>
                          </Button>
                          <Button size="sm" variant="danger" onClick={() => setConfirmDelete(e)}>
                            <Trash size={14} weight="bold" aria-hidden="true" />
                            <span>Delete</span>
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <AnimatePresence>
        {confirmDelete && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4 backdrop-blur-[2px] overscroll-contain"
            onClick={() => !deleting && setConfirmDelete(null)}
          >
            <motion.div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="delete-modal-title"
              aria-describedby="delete-modal-desc"
              initial={{ opacity: 0, scale: 0.94, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 4 }}
              transition={SPRING_SNAPPY}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl border border-line bg-card p-6 shadow-2xl"
            >
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-rose-soft text-rose">
                  <Warning size={20} weight="duotone" aria-hidden="true" />
                </span>
                <div>
                  <h2 id="delete-modal-title" className="font-display text-xl font-bold text-ink">
                    Delete “{confirmDelete.title}”?
                  </h2>
                  <p id="delete-modal-desc" className="mt-1.5 text-sm text-ink-soft">
                    This removes the event from the public catalog. Existing bookings keep their copy of the event details.
                  </p>
                </div>
              </div>
              <div className="mt-6 flex justify-end gap-2.5">
                <Button variant="ghost" disabled={deleting} onClick={() => setConfirmDelete(null)}>
                  Cancel
                </Button>
                <Button variant="danger" loading={deleting} onClick={confirmRemove}>
                  Delete event
                </Button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </FadeIn>
  );
}
