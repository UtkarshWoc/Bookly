import Link from 'next/link';

const VARIANTS = {
  primary: 'bg-ink text-white hover:bg-ink/90 active:bg-ink/95 disabled:bg-ink/40 shadow-[0_2px_10px_-3px_rgba(22,33,62,0.35)]',
  accent: 'bg-marigold text-ink hover:bg-[#dc952b] active:bg-[#cf8922] disabled:bg-marigold/50 shadow-[0_2px_12px_-3px_rgba(232,162,58,0.45)]',
  outline: 'border border-line bg-card text-ink hover:border-ink/40 hover:bg-card/80 disabled:text-ink-soft',
  ghost: 'text-ink hover:bg-ink/5 disabled:text-ink-soft',
  danger: 'border border-rose/30 bg-card text-rose hover:bg-rose-soft disabled:opacity-50',
};

const SIZES = {
  sm: 'h-9 px-3.5 text-sm',
  md: 'h-11 px-5 text-[15px]',
  lg: 'h-12 px-6 text-base',
};

export function buttonClasses({ variant = 'primary', size = 'md', className = '' } = {}) {
  return `inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold transition-[background-color,border-color,color,transform,box-shadow] duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:cursor-not-allowed ${VARIANTS[variant]} ${SIZES[size]} ${className}`;
}

export default function Button({ variant, size, loading = false, className, children, disabled, ...props }) {
  return (
    <button
      type="button"
      className={buttonClasses({ variant, size, className })}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && <span className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function ButtonLink({ href, variant, size, className, children, ...props }) {
  return (
    <Link href={href} className={buttonClasses({ variant, size, className })} {...props}>
      {children}
    </Link>
  );
}
