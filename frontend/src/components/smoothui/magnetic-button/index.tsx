"use client";

import { Slot } from "@radix-ui/react-slot";
import { cn } from "@/lib/utils";
import { cva, type VariantProps } from "class-variance-authority";
import { motion, useReducedMotion, useSpring } from "motion/react";
import type { ComponentPropsWithRef, ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";

const magneticButtonVariants = cva(
  "focus-ring state-transition inline-flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium text-sm outline-none disabled:cursor-not-allowed disabled:opacity-50",
  {
    defaultVariants: {
      size: "default",
      variant: "default",
    },
    variants: {
      size: {
        default: "h-10 px-4 py-2",
        icon: "h-10 w-10",
        lg: "h-11 rounded-md px-8",
        sm: "h-10 rounded-md px-3",
      },
      variant: {
        default:
          "bg-oklch(0.216 0.006 56.043) text-oklch(0.985 0.001 106.423) hover:bg-oklch(0.216 0.006 56.043)/90 disabled:hover:bg-oklch(0.216 0.006 56.043) dark:bg-oklch(0.923 0.003 48.717) dark:text-oklch(0.216 0.006 56.043) dark:hover:bg-oklch(0.923 0.003 48.717)/90 dark:disabled:hover:bg-oklch(0.923 0.003 48.717)",
        destructive:
          "bg-oklch(0.577 0.245 27.325) text-destructive-fg hover:bg-oklch(0.577 0.245 27.325)/90 disabled:hover:bg-oklch(0.577 0.245 27.325) dark:bg-oklch(0.704 0.191 22.216) dark:hover:bg-oklch(0.704 0.191 22.216)/90 dark:disabled:hover:bg-oklch(0.704 0.191 22.216)",
        ghost:
          "hover:bg-oklch(0.97 0.001 106.424) hover:text-oklch(0.216 0.006 56.043) disabled:hover:bg-transparent disabled:hover:text-inherit dark:hover:bg-oklch(0.268 0.007 34.298) dark:hover:text-oklch(0.985 0.001 106.423)",
        link: "text-oklch(0.147 0.004 49.25) underline-offset-4 hover:underline disabled:hover:no-underline dark:text-oklch(0.985 0.001 106.423)",
        outline:
          "border border-oklch(0.923 0.003 48.717) bg-oklch(1 0 0) hover:bg-oklch(0.97 0.001 106.424) hover:text-oklch(0.216 0.006 56.043) disabled:hover:bg-oklch(1 0 0) disabled:hover:text-inherit dark:border-oklch(1 0 0 / 15%) dark:bg-oklch(0.147 0.004 49.25) dark:hover:bg-oklch(0.268 0.007 34.298) dark:hover:text-oklch(0.985 0.001 106.423) dark:disabled:hover:bg-oklch(0.147 0.004 49.25)",
        secondary:
          "bg-oklch(0.97 0.001 106.424) text-oklch(0.216 0.006 56.043) hover:bg-oklch(0.97 0.001 106.424)/80 disabled:hover:bg-oklch(0.97 0.001 106.424) dark:bg-oklch(0.268 0.007 34.298) dark:text-oklch(0.985 0.001 106.423) dark:hover:bg-oklch(0.268 0.007 34.298)/80 dark:disabled:hover:bg-oklch(0.268 0.007 34.298)",
      },
    },
  },
);

export type MagneticButtonProps = {
  children: ReactNode;
  strength?: number;
  radius?: number;
  springConfig?: { duration?: number; bounce?: number };
  disabled?: boolean;
  asChild?: boolean;
  className?: string;
} & ComponentPropsWithRef<"button"> &
  VariantProps<typeof magneticButtonVariants>;

const MagneticButton = ({
  children,
  strength = 0.3,
  radius = 150,
  springConfig = { bounce: 0.1, duration: 0.4 },
  disabled = false,
  asChild = false,
  variant,
  size,
  className,
  ...props
}: MagneticButtonProps) => {
  const shouldReduceMotion = useReducedMotion();
  const [isHoverDevice, setIsHoverDevice] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const reach = Math.max(0, radius);

  const x = useSpring(0, {
    bounce: springConfig.bounce ?? 0.1,
    duration: springConfig.duration ?? 0.4,
  });
  const y = useSpring(0, {
    bounce: springConfig.bounce ?? 0.1,
    duration: springConfig.duration ?? 0.4,
  });

  useEffect(() => {
    const mediaQuery = window.matchMedia("(hover: hover) and (pointer: fine)");
    setIsHoverDevice(mediaQuery.matches);

    const handleChange = (e: MediaQueryListEvent) => {
      setIsHoverDevice(e.matches);
    };

    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }, []);

  const isEffectDisabled = disabled || shouldReduceMotion || !isHoverDevice;

  useEffect(() => {
    if (isEffectDisabled || reach === 0) {
      x.jump(0);
      y.jump(0);
    }
  }, [isEffectDisabled, reach, x, y]);

  const handleMouseMove = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (isEffectDisabled || reach === 0 || !wrapperRef.current) {
        return;
      }

      const rect = wrapperRef.current.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;

      const distanceX = event.clientX - centerX;
      const distanceY = event.clientY - centerY;
      const distance = Math.hypot(distanceX, distanceY);
      const proximity = Math.max(0, 1 - distance / reach);
      x.set(distanceX * strength * proximity);
      y.set(distanceY * strength * proximity);
    },
    [isEffectDisabled, reach, strength, x, y],
  );

  const handleMouseLeave = useCallback(() => {
    x.set(0);
    y.set(0);
  }, [x, y]);

  const Comp = asChild ? Slot : "button";

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Mouse events are for visual effect, not interaction
    <div
      className="inline-block"
      onMouseLeave={handleMouseLeave}
      onMouseMove={handleMouseMove}
      ref={wrapperRef}
      role="presentation"
      style={{
        margin: -reach / 2,
        padding: reach / 2,
      }}
    >
      <motion.div style={{ x, y }}>
        <Comp
          className={cn(magneticButtonVariants({ className, size, variant }))}
          disabled={disabled}
          type="button"
          {...props}
        >
          {children}
        </Comp>
      </motion.div>
    </div>
  );
};

export default MagneticButton;
