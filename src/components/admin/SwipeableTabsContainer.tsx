import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

interface SwipeableTabsContainerProps {
  children: React.ReactNode;
  activeIndex: number;
  onIndexChange: (index: number) => void;
  totalTabs: number;
  className?: string;
}

/**
 * Horizontal swipe between tabs.
 * Drag feedback is written straight to the DOM inside requestAnimationFrame
 * (no React state updates per touchmove), and listeners are passive so vertical
 * scrolling is never blocked by the gesture handler.
 */
export function SwipeableTabsContainer({
  children,
  activeIndex,
  onIndexChange,
  totalTabs,
  className,
}: SwipeableTabsContainerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({ activeIndex, totalTabs, onIndexChange });
  stateRef.current = { activeIndex, totalTabs, onIndexChange };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const threshold = 60;
    const verticalThreshold = 12;

    let startX: number | null = null;
    let startY: number | null = null;
    let startT = 0;
    let lastX = 0;
    let horizontal = false;
    let decided = false;
    let raf = 0;
    let pendingOffset = 0;

    const apply = () => {
      raf = 0;
      el.style.transform = `translate3d(${pendingOffset}px, 0, 0)`;
    };

    const reset = (animate: boolean) => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      el.style.transition = animate ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
      el.style.transform = 'translate3d(0, 0, 0)';
    };

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      startX = t.clientX;
      startY = t.clientY;
      lastX = t.clientX;
      startT = performance.now();
      horizontal = false;
      decided = false;
      el.style.transition = 'none';
    };

    const onMove = (e: TouchEvent) => {
      if (startX === null || startY === null) return;
      const t = e.touches[0];
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;
      lastX = t.clientX;

      if (!decided) {
        if (Math.abs(dx) < verticalThreshold && Math.abs(dy) < verticalThreshold) return;
        decided = true;
        horizontal = Math.abs(dx) > Math.abs(dy);
        if (!horizontal) {
          startX = null;
          return;
        }
      }
      if (!horizontal) return;

      const { activeIndex: idx, totalTabs: total } = stateRef.current;
      let offset = dx * 0.35;
      if ((idx === 0 && dx > 0) || (idx === total - 1 && dx < 0)) offset = dx * 0.12;
      pendingOffset = offset;
      if (!raf) raf = requestAnimationFrame(apply);
    };

    const onEnd = () => {
      if (startX === null || !horizontal) {
        startX = null;
        startY = null;
        reset(true);
        return;
      }
      const dx = startX - lastX; // positive = swiped left
      const velocity = Math.abs(dx) / Math.max(1, performance.now() - startT);
      const isSwipe = Math.abs(dx) > threshold || (Math.abs(dx) > 28 && velocity > 0.45);
      const { activeIndex: idx, totalTabs: total, onIndexChange: change } = stateRef.current;

      if (isSwipe) {
        if (dx > 0 && idx < total - 1) change(idx + 1);
        else if (dx < 0 && idx > 0) change(idx - 1);
      }
      startX = null;
      startY = null;
      horizontal = false;
      reset(true);
    };

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: true });
    el.addEventListener('touchend', onEnd, { passive: true });
    el.addEventListener('touchcancel', onEnd, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={cn('overflow-hidden touch-pan-y', className)}
      style={{ touchAction: 'pan-y', willChange: 'transform' }}
    >
      {children}
    </div>
  );
}
