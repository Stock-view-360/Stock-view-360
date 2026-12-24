import React, { useEffect, useRef, useState } from 'react';

export type TickDirection = 'up' | 'down' | null;

export function useTickDirection(value: number | undefined | null, durationMs = 550): TickDirection {
  const prevRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [dir, setDir] = useState<TickDirection>(null);

  useEffect(() => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return;
    const prev = prevRef.current;
    prevRef.current = value;
    if (prev === null || prev === value) return;

    setDir(value > prev ? 'up' : 'down');
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setDir(null);
      timerRef.current = null;
    }, durationMs);
  }, [value, durationMs]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return dir;
}

interface LiveTickFlashProps {
  value: number;
  tone?: 'light' | 'dark';
  className?: string;
  children: React.ReactNode;
}

/**
 * Briefly highlights a real price or P&L figure in emerald/red when its actual live value changes.
 * Never fabricates or simulates ticks.
 */
export const LiveTickFlash: React.FC<LiveTickFlashProps> = ({
  value,
  tone = 'light',
  className = '',
  children,
}) => {
  const dir = useTickDirection(value);
  const flashClass =
    dir === 'up'
      ? tone === 'dark'
        ? 'bg-emerald-500/25 text-emerald-300 rounded-md px-1 -mx-1'
        : 'bg-emerald-100 text-emerald-800 rounded-md px-1 -mx-1'
      : dir === 'down'
        ? tone === 'dark'
          ? 'bg-rose-500/25 text-rose-300 rounded-md px-1 -mx-1'
          : 'bg-red-100 text-red-800 rounded-md px-1 -mx-1'
        : 'rounded-md px-0 -mx-0';

  return (
    <span className={`inline-block transition-colors duration-200 ${flashClass} ${className}`}>
      {children}
    </span>
  );
};
