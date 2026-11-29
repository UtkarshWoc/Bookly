import { useId } from 'react';
import { WarningCircle } from '@phosphor-icons/react/dist/ssr';

export const inputClasses =
  'h-11 w-full rounded-xl border border-line bg-card px-3.5 text-[15px] text-ink placeholder:text-ink-soft/75 transition-[border-color,box-shadow] duration-150 focus:border-ink focus:ring-2 focus:ring-marigold/35 focus:outline-none aria-[invalid=true]:border-rose aria-[invalid=true]:focus:ring-rose/20';

export default function Field({ label, hint, error, as = 'input', className = '', ...props }) {
  const id = useId();
  const Control = as;
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-ink">
        {label}
      </label>
      <Control
        id={id}
        className={as === 'textarea' ? `${inputClasses} h-auto min-h-24 py-2.5` : inputClasses}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        {...props}
      />
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1.5 flex items-center gap-1.5 text-sm font-medium text-rose">
          <WarningCircle size={15} weight="bold" className="shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-sm text-ink-soft">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

// Maps a backend validation error ({ details: [{ field, message }] }) to { field: message }.
export function fieldErrors(error) {
  if (!Array.isArray(error?.details)) return {};
  return Object.fromEntries(error.details.map((d) => [d.field, d.message]));
}
