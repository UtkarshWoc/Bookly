'use client';

import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle, Info, WarningCircle, X } from '@phosphor-icons/react';
import { SPRING_SNAPPY } from '@/components/motion/MotionPrimitives';

const ToastContext = createContext(null);

const TONES = {
  info: { className: 'bg-ink text-white', Icon: Info },
  success: { className: 'bg-teal text-white', Icon: CheckCircle },
  error: { className: 'bg-rose text-white', Icon: WarningCircle },
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  const notify = useCallback(
    (message, tone = 'info') => {
      const id = crypto.randomUUID();
      setToasts((list) => [...list.slice(-2), { id, message, tone }]);
      setTimeout(() => dismiss(id), 5000);
    },
    [dismiss],
  );

  const value = useMemo(() => ({ notify }), [notify]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4">
        <AnimatePresence mode="popLayout">
          {toasts.map((toast) => {
            const { className, Icon } = TONES[toast.tone] || TONES.info;
            return (
              <motion.div
                key={toast.id}
                layout
                initial={{ opacity: 0, y: 16, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.96 }}
                transition={SPRING_SNAPPY}
                role="status"
                className={`pointer-events-auto flex max-w-md items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium shadow-[0_14px_34px_-12px_rgba(22,33,62,0.45)] ${className}`}
              >
                <Icon size={18} weight="bold" className="shrink-0" aria-hidden="true" />
                <span className="flex-1">{toast.message}</span>
                <button
                  type="button"
                  onClick={() => dismiss(toast.id)}
                  className="grid size-6 shrink-0 place-items-center rounded-full opacity-80 transition-opacity hover:bg-white/15 hover:opacity-100"
                  aria-label="Dismiss notification"
                >
                  <X size={14} weight="bold" aria-hidden="true" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside <ToastProvider>');
  return context;
}
