import { ArrowClockwise, Ticket, WarningCircle } from '@phosphor-icons/react/dist/ssr';
import { ButtonLink } from './Button';

export function Spinner({ label = 'Loading' }) {
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-3 py-16 text-ink-soft">
      <span className="size-5 animate-spin rounded-full border-2 border-ink/20 border-r-ink" aria-hidden="true" />
      <span>{label}…</span>
    </div>
  );
}

export function EmptyState({ title, children, actionHref, actionLabel }) {
  return (
    <div className="rounded-2xl border border-dashed border-line bg-card/60 px-6 py-14 text-center">
      <div className="mx-auto mb-3 grid size-11 place-items-center rounded-full bg-paper text-ink-soft">
        <Ticket size={22} weight="duotone" aria-hidden="true" />
      </div>
      <p className="font-display text-xl font-bold text-balance">{title}</p>
      {children && <p className="mx-auto mt-2 max-w-md text-pretty text-ink-soft">{children}</p>}
      {actionHref && (
        <ButtonLink href={actionHref} variant="outline" className="mt-6">
          {actionLabel}
        </ButtonLink>
      )}
    </div>
  );
}

export function ErrorNotice({ error, onRetry }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-rose/20 bg-rose-soft px-5 py-4 text-rose">
      <div className="flex items-start gap-3">
        <WarningCircle size={20} weight="bold" className="mt-0.5 shrink-0" aria-hidden="true" />
        <div>
          <p className="font-semibold">{error?.message || 'Something went wrong.'}</p>
          <p className="mt-0.5 text-sm text-rose/85">Please check your connection or retry in a moment.</p>
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 rounded-full border border-rose/30 bg-card px-3.5 py-1.5 text-sm font-semibold text-rose transition-colors hover:bg-rose hover:text-white"
        >
          <ArrowClockwise size={15} weight="bold" aria-hidden="true" />
          Try again
        </button>
      )}
    </div>
  );
}

function SkeletonBlock({ className = '' }) {
  return <div className={`skeleton-shimmer rounded-xl ${className}`} aria-hidden="true" />;
}

export function EventListSkeleton({ count = 4 }) {
  return (
    <div role="status" aria-label="Loading events" className="flex flex-col gap-4">
      <span className="sr-only">Loading events…</span>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="grid grid-cols-[72px_1fr] items-center gap-4 rounded-[18px] border border-line/70 bg-card p-4 sm:grid-cols-[88px_1fr_140px]">
          <SkeletonBlock className="h-20 w-full rounded-xl" />
          <div className="flex flex-col gap-2.5">
            <SkeletonBlock className="h-3.5 w-20" />
            <SkeletonBlock className="h-6 w-3/4" />
            <SkeletonBlock className="h-4 w-1/2" />
          </div>
          <div className="hidden flex-col items-end gap-2 sm:flex">
            <SkeletonBlock className="h-6 w-20" />
            <SkeletonBlock className="h-4 w-24" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function FeaturedTicketSkeleton() {
  return (
    <div aria-hidden="true" className="rounded-[18px] border border-line/70 bg-card p-6 sm:p-8">
      <SkeletonBlock className="h-4 w-28" />
      <SkeletonBlock className="mt-4 h-10 w-4/5" />
      <SkeletonBlock className="mt-2 h-10 w-3/5" />
      <SkeletonBlock className="mt-12 h-4 w-2/3" />
      <SkeletonBlock className="mt-2 h-4 w-1/2" />
      <div className="mt-10 flex items-end justify-between border-t border-dashed border-line pt-6">
        <SkeletonBlock className="h-12 w-28" />
        <SkeletonBlock className="h-10 w-24" />
      </div>
    </div>
  );
}

export function EventDetailSkeleton() {
  return (
    <div role="status" aria-label="Loading event" className="py-2">
      <span className="sr-only">Loading event…</span>
      <SkeletonBlock className="h-4 w-24" />
      <div className="mt-6 flex flex-wrap items-end justify-between gap-6">
        <div className="w-full max-w-xl space-y-3">
          <SkeletonBlock className="h-4 w-20" />
          <SkeletonBlock className="h-12 w-full" />
          <SkeletonBlock className="h-5 w-2/3" />
        </div>
        <div className="flex gap-8">
          <SkeletonBlock className="h-12 w-28" />
          <SkeletonBlock className="h-12 w-24" />
        </div>
      </div>
      <div className="mt-10 grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="rounded-[18px] border border-line/70 bg-card p-8">
          <SkeletonBlock className="mx-auto h-10 w-80 rounded-full" />
          <div className="mt-8 grid gap-2">
            {Array.from({ length: 6 }, (_, i) => (
              <SkeletonBlock key={i} className="mx-auto h-8 w-full max-w-md" />
            ))}
          </div>
        </div>
        <SkeletonBlock className="h-80 w-full rounded-[18px]" />
      </div>
    </div>
  );
}

export function BookingsSkeleton() {
  return (
    <div role="status" aria-label="Loading your tickets" className="space-y-6">
      <span className="sr-only">Loading your tickets…</span>
      <SkeletonBlock className="h-11 w-48" />
      <div className="flex gap-4 border-b border-line pb-3">
        <SkeletonBlock className="h-6 w-24" />
        <SkeletonBlock className="h-6 w-32" />
        <SkeletonBlock className="h-6 w-20" />
      </div>
      <div className="flex flex-col gap-3">
        {Array.from({ length: 3 }, (_, i) => (
          <SkeletonBlock key={i} className="h-22 w-full rounded-2xl" />
        ))}
      </div>
    </div>
  );
}
