import { type ReactNode } from "react";
import clsx from "clsx";

interface TooltipProps {
  /** The visible label to display in the tooltip. */
  label: string;
  /** Optional keyboard shortcut shown as a small chip. */
  shortcut?: string;
  /** Where to place the tooltip relative to the trigger. */
  side?: "top" | "bottom" | "left" | "right";
  /** Trigger element. */
  children: ReactNode;
  /** Optional className for the wrapper span. */
  className?: string;
}

/**
 * Lightweight CSS-only tooltip. Uses `group-hover` + `group-focus-within`
 * so the tip also appears for keyboard navigation. Pointer-events stay
 * disabled on the bubble so it never blocks clicks on the trigger.
 */
export default function Tooltip({
  label,
  shortcut,
  side = "top",
  children,
  className,
}: TooltipProps) {
  return (
    <span className={clsx("group/tip relative inline-flex", className)}>
      {children}
      <span
        role="tooltip"
        className={clsx(
          "pointer-events-none absolute z-50 whitespace-nowrap rounded-md bg-ink-900 px-2 py-1 text-xs font-medium text-white shadow-lg",
          "opacity-0 transition-all duration-150 ease-out",
          "group-hover/tip:opacity-100 group-focus-within/tip:opacity-100",
          side === "top" &&
            "bottom-full left-1/2 mb-2 -translate-x-1/2 translate-y-1 group-hover/tip:translate-y-0 group-focus-within/tip:translate-y-0",
          side === "bottom" &&
            "left-1/2 top-full mt-2 -translate-x-1/2 -translate-y-1 group-hover/tip:translate-y-0 group-focus-within/tip:translate-y-0",
          side === "left" &&
            "right-full top-1/2 mr-2 -translate-y-1/2 translate-x-1 group-hover/tip:translate-x-0 group-focus-within/tip:translate-x-0",
          side === "right" &&
            "left-full top-1/2 ml-2 -translate-y-1/2 -translate-x-1 group-hover/tip:translate-x-0 group-focus-within/tip:translate-x-0"
        )}
      >
        {label}
        {shortcut && (
          <kbd className="ml-1.5 rounded border border-white/15 bg-white/10 px-1 font-mono text-[10px] uppercase">
            {shortcut}
          </kbd>
        )}
      </span>
    </span>
  );
}
