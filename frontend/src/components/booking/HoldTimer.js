'use client';

import { useEffect } from 'react';
import { ClockCountdown } from '@phosphor-icons/react';
import { useCountdown } from '@/hooks/useCountdown';

export default function HoldTimer({ expiresAt, totalSeconds = 300, onExpire }) {
  const seconds = useCountdown(expiresAt);
  const minutes = Math.floor(seconds / 60);
  const ratio = Math.max(0, Math.min(1, seconds / totalSeconds));
  const urgent = seconds <= 60;

  useEffect(() => {
    if (seconds === 0) onExpire?.();
  }, [seconds, onExpire]);

  return (
    <div
      className={`rounded-2xl border px-5 py-4 transition-colors duration-300 ${
        urgent ? 'border-rose/25 bg-rose-soft' : 'border-marigold/25 bg-marigold-soft'
      }`}
    >
      <div className="flex items-center justify-between gap-4">
        <p className={`inline-flex items-center gap-2 font-semibold ${urgent ? 'text-rose' : 'text-marigold-deep'}`}>
          <ClockCountdown size={18} weight="duotone" className={urgent ? 'animate-pulse' : ''} aria-hidden="true" />
          <span>{seconds > 0 ? 'Your seats are held' : 'Your hold has ended'}</span>
        </p>
        <p className="font-display text-2xl font-bold tabular-nums" aria-live={urgent ? 'polite' : 'off'}>
          {minutes}:{String(seconds % 60).padStart(2, '0')}
        </p>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/70">
        <div
          className={`hold-bar h-full w-full rounded-full ${urgent ? 'bg-rose' : 'bg-marigold'}`}
          style={{ transform: `scaleX(${ratio})` }}
        />
      </div>
    </div>
  );
}
