import { useEffect, useRef } from 'react';
import { useReducedMotion } from 'framer-motion';

export function LuxuryInteractions() {
  const glow = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced || !matchMedia('(pointer:fine)').matches) return;
    let button: HTMLElement | null = null;
    const reset = () => { if (button) button.style.translate = ''; button = null; };
    const move = (event: PointerEvent) => {
      if (glow.current) {
        glow.current.style.transform = `translate(${event.clientX - 110}px,${event.clientY - 110}px)`;
        glow.current.style.opacity = '1';
      }
      const next = (event.target as Element).closest<HTMLElement>('.pw-button');
      if (button !== next) reset();
      button = next;
      if (button) {
        const rect = button.getBoundingClientRect();
        button.style.translate = `${(event.clientX - rect.left - rect.width / 2) * .14}px ${(event.clientY - rect.top - rect.height / 2) * .22}px`;
      }
    };
    document.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('pointerleave', reset);
    return () => { reset(); document.removeEventListener('pointermove', move); document.removeEventListener('pointerleave', reset); };
  }, [reduced]);
  return reduced ? null : <div ref={glow} className="pw-cursor-glow" aria-hidden="true" />;
}
