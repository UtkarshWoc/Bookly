'use client';

import { MotionConfig, motion } from 'motion/react';

export const EASE_OUT = [0.22, 1, 0.36, 1];
export const SPRING_SNAPPY = { type: 'spring', stiffness: 420, damping: 32, mass: 0.8 };
export const SPRING_GENTLE = { type: 'spring', stiffness: 280, damping: 26 };

export function AppMotionProvider({ children }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

export function FadeIn({ children, delay = 0, y = 12, className = '' }) {
  return (
    <motion.div
      initial={{ opacity: 0, y }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.42, delay, ease: EASE_OUT }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function StaggerList({ children, className = '' }) {
  return (
    <motion.ul
      initial="hidden"
      animate="visible"
      variants={{
        hidden: {},
        visible: { transition: { staggerChildren: 0.045 } },
      }}
      className={className}
    >
      {children}
    </motion.ul>
  );
}

export function StaggerItem({ children, className = '' }) {
  return (
    <motion.li
      variants={{
        hidden: { opacity: 0, y: 12 },
        visible: { opacity: 1, y: 0, transition: { duration: 0.36, ease: EASE_OUT } },
      }}
      className={className}
    >
      {children}
    </motion.li>
  );
}
