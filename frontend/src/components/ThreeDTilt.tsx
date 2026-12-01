import React, { useRef } from 'react';
import { motion, useMotionValue, useReducedMotion, useSpring } from 'framer-motion';

interface ThreeDTiltProps {
  children: React.ReactNode;
  className?: string;
  intensity?: number;
  disabled?: boolean;
}

/**
 * Small, dependency-light 3D tilt wrapper inspired by modern copy-paste UI kits.
 * It only responds to fine pointers, respects reduced-motion preferences, and
 * keeps the wrapped content fully interactive.
 */
export const ThreeDTilt: React.FC<ThreeDTiltProps> = ({
  children,
  className = '',
  intensity = 7,
  disabled = false,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const shouldReduceMotion = useReducedMotion();
  const rotateXValue = useMotionValue(0);
  const rotateYValue = useMotionValue(0);
  const rotateX = useSpring(rotateXValue, { stiffness: 180, damping: 22, mass: 0.6 });
  const rotateY = useSpring(rotateYValue, { stiffness: 180, damping: 22, mass: 0.6 });

  const reset = () => {
    rotateXValue.set(0);
    rotateYValue.set(0);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || shouldReduceMotion || event.pointerType !== 'mouse' || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    rotateYValue.set(x * intensity * 2);
    rotateXValue.set(y * intensity * -2);
  };

  return (
    <motion.div
      ref={ref}
      onPointerMove={handlePointerMove}
      onPointerLeave={reset}
      style={{
        rotateX,
        rotateY,
        transformPerspective: 1100,
        transformStyle: 'preserve-3d',
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
};
