'use client';

import { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowDown, MagnifyingGlass, X } from '@phosphor-icons/react';
import { eventsApi } from '@/lib/api/events.api';
import EventStrip from '@/components/events/EventStrip';
import FeaturedTicket from '@/components/events/FeaturedTicket';
import Button from '@/components/ui/Button';
import { inputClasses } from '@/components/ui/Field';
import {
  EmptyState,
  ErrorNotice,
  EventListSkeleton,
  FeaturedTicketSkeleton,
} from '@/components/ui/States';
import { FadeIn, SPRING_SNAPPY } from '@/components/motion/MotionPrimitives';

const PAGE_SIZE = 8;

export default function HomePage() {
  const [featured, setFeatured] = useState(null);
  const [featuredLoaded, setFeaturedLoaded] = useState(false);
  const [categories, setCategories] = useState([]);
  const [cities, setCities] = useState([]);
  const [filters, setFilters] = useState({ q: '', category: '', city: '' });
  const [query, setQuery] = useState('');
  const [hydrated, setHydrated] = useState(false);
  const [result, setResult] = useState({ data: [], pagination: null });
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState(null);

  // Hydrate filters from the browser query string without breaking static prerendering.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialQ = params.get('q') ?? '';
    const initialCategory = params.get('category') ?? '';
    const initialCity = params.get('city') ?? '';
    setQuery(initialQ);
    setFilters({ q: initialQ, category: initialCategory, city: initialCity });
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const params = new URLSearchParams();
    if (filters.q) params.set('q', filters.q);
    if (filters.category) params.set('category', filters.category);
    if (filters.city) params.set('city', filters.city);
    const next = params.toString();
    const url = next ? `${window.location.pathname}?${next}` : window.location.pathname;
    window.history.replaceState(null, '', url);
  }, [filters, hydrated]);

  useEffect(() => {
    eventsApi
      .list({ limit: 50 })
      .then((r) => {
        setFeatured(r.data[0] ?? null);
        setCities([...new Set(r.data.map((e) => e.city).filter(Boolean))].sort());
      })
      .catch(() => {})
      .finally(() => setFeaturedLoaded(true));
    eventsApi.categories().then((r) => setCategories(r.categories)).catch(() => {});
  }, []);

  // Debounce the search box so the catalog is not queried on every keystroke.
  useEffect(() => {
    if (!hydrated) return;
    const timer = setTimeout(() => setFilters((f) => ({ ...f, q: query.trim() })), 300);
    return () => clearTimeout(timer);
  }, [query, hydrated]);

  const load = useCallback(
    async (page = 1) => {
      setStatus(page === 1 ? 'loading' : 'loading-more');
      setError(null);
      try {
        const res = await eventsApi.list({ ...filters, page, limit: PAGE_SIZE });
        setResult((prev) => ({
          data: page === 1 ? res.data : [...prev.data, ...res.data],
          pagination: res.pagination,
        }));
        setStatus('ready');
      } catch (err) {
        setError(err);
        setStatus('error');
      }
    },
    [filters],
  );

  useEffect(() => {
    if (!hydrated) return;
    load(1);
  }, [load, hydrated]);

  const { pagination } = result;
  const hasMore = pagination && pagination.page < pagination.pages;
  const hasActiveFilters = Boolean(filters.q || filters.category || filters.city);

  const clearFilters = () => {
    setQuery('');
    setFilters({ q: '', category: '', city: '' });
  };

  return (
    <>
      <section className="grid items-center gap-10 pt-4 pb-16 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16">
        <FadeIn>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-marigold-deep">
            Live box office · Real-time seat map
          </p>
          <h1 className="mt-4 font-display text-5xl leading-[0.95] font-extrabold tracking-[-0.03em] text-balance sm:text-7xl">
            Pick a show.
            <br />
            Then pick the seat.
          </h1>
          <p className="mt-6 max-w-lg text-lg text-ink-soft">
            Every seat on the map is live. Choose yours and we hold it for five minutes while you pay, so nobody else
            can take it in the meantime.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-4">
            <a
              href="#upcoming-heading"
              className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-6 text-sm font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-ink/90 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-marigold focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
            >
              <span>Explore shows</span>
              <ArrowDown size={16} weight="bold" aria-hidden="true" />
            </a>
            {pagination?.total ? (
              <span className="text-sm font-medium text-ink-soft tabular-nums">
                {pagination.total} {pagination.total === 1 ? 'show' : 'shows'} available
              </span>
            ) : null}
          </div>
        </FadeIn>

        {featured ? (
          <FeaturedTicket event={featured} />
        ) : !featuredLoaded ? (
          <FeaturedTicketSkeleton />
        ) : (
          <div className="hidden rounded-[18px] border border-dashed border-line/80 bg-card/50 p-8 text-sm text-ink-soft lg:block">
            New shows appear here as soon as they are published.
          </div>
        )}
      </section>

      <section aria-labelledby="upcoming-heading">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="upcoming-heading" className="font-display text-3xl font-bold tracking-tight">
              Upcoming events
            </h2>
            {status === 'ready' && pagination && (
              <p className="mt-1 text-sm text-ink-soft tabular-nums">
                Showing {result.data.length} of {pagination.total} {pagination.total === 1 ? 'event' : 'events'}
              </p>
            )}
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            {cities.length > 0 && (
              <div className="sm:w-44">
                <label htmlFor="city-filter" className="sr-only">
                  Filter by city
                </label>
                <select
                  id="city-filter"
                  name="city"
                  value={filters.city}
                  onChange={(e) => setFilters((f) => ({ ...f, city: e.target.value }))}
                  className={inputClasses}
                >
                  <option value="">All cities</option>
                  {cities.map((city) => (
                    <option key={city} value={city}>
                      {city}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="relative w-full sm:w-72">
              <label htmlFor="search" className="sr-only">
                Search events
              </label>
              <MagnifyingGlass
                size={16}
                weight="bold"
                className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-soft"
                aria-hidden="true"
              />
              <input
                id="search"
                name="q"
                type="search"
                spellCheck={false}
                placeholder="Search show, venue, or city…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className={`${inputClasses} pl-10 ${query ? 'pr-9' : ''}`}
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setQuery('')}
                  className="absolute top-1/2 right-2.5 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-paper hover:text-ink"
                >
                  <X size={14} weight="bold" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2" role="group" aria-label="Filter by category">
          {['', ...categories].map((c) => {
            const active = filters.category === c;
            return (
              <button
                key={c || 'all'}
                type="button"
                aria-pressed={active}
                onClick={() => setFilters((f) => ({ ...f, category: c }))}
                className={`relative rounded-full border px-4 py-1.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-marigold ${
                  active ? 'border-ink text-white' : 'border-line bg-card text-ink hover:border-ink/40'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="category-pill"
                    transition={SPRING_SNAPPY}
                    className="absolute inset-0 -z-0 rounded-full bg-ink"
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10">{c || 'All'}</span>
              </button>
            );
          })}
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="ml-1 inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium text-ink-soft transition-colors hover:text-ink"
            >
              <X size={12} weight="bold" aria-hidden="true" />
              Reset filters
            </button>
          )}
        </div>

        <div className="mt-8">
          {status === 'loading' && <EventListSkeleton count={4} />}
          {status === 'error' && <ErrorNotice error={error} onRetry={() => load(1)} />}
          {status !== 'loading' && status !== 'error' && result.data.length === 0 && (
            <EmptyState
              title="No events match"
              action={
                hasActiveFilters && (
                  <Button variant="outline" onClick={clearFilters}>
                    Clear filters
                  </Button>
                )
              }
            >
              Try a different search or clear the category filter.
            </EmptyState>
          )}
          {result.data.length > 0 && status !== 'loading' && (
            <FadeIn y={8}>
              <ul className="flex flex-col gap-4">
                {result.data.map((event) => (
                  <EventStrip key={event.id} event={event} />
                ))}
              </ul>
            </FadeIn>
          )}
          {hasMore && status !== 'loading' && (
            <div className="mt-8 flex justify-center">
              <Button variant="outline" loading={status === 'loading-more'} onClick={() => load(pagination.page + 1)}>
                Show more events
              </Button>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
