import { motion } from "motion/react";

type From = "left" | "right" | "top" | "bottom";

interface HighlightedTextProps {
  children: React.ReactNode;
  className?: string;
  from?: From;
  delay?: number;
  inView?: boolean;
  once?: boolean;
}

const fromVariants = {
  left: {
    hidden: { x: "-100%" },
    visible: { x: "0%" },
  },
  right: {
    hidden: { x: "100%" },
    visible: { x: "0%" },
  },
  top: {
    hidden: { y: "-100%" },
    visible: { y: "0%" },
  },
  bottom: {
    hidden: { y: "100%" },
    visible: { y: "0%" },
  },
};

const cn = (...classes: (string | undefined | false | null)[]) => classes.filter(Boolean).join(' ');

/**
 * Spell UI `highlighted-text`, re-themed for the PriceWise house palette:
 * a blush marker sweeps in behind the text (the upstream demo ships a
 * black chip with mix-blend-difference, which suits dark demo pages only).
 */
export function HighlightedText({
  children,
  className,
  from = "bottom",
  delay = 0,
  inView = false,
  once = true,
}: HighlightedTextProps) {
  const variants = fromVariants[from];

  return (
    <motion.span
      className={cn(
        "relative inline-flex overflow-hidden align-baseline",
        className,
      )}
      initial="hidden"
      whileInView={inView ? "visible" : undefined}
      animate={inView ? undefined : "visible"}
      viewport={{ once }}
    >
      <motion.span
        aria-hidden
        className="absolute inset-0 -left-[0.15em] -right-[0.18em] z-0 rounded-[3px] bg-[#E7CFC4]"
        variants={variants}
        transition={{
          type: "spring",
          damping: 30,
          stiffness: 300,
          delay,
        }}
      />
      <span className="relative z-10 pl-[0.15em] pr-[0.18em] text-[#3A332E]">
        {children}
      </span>
    </motion.span>
  );
}

export default HighlightedText;