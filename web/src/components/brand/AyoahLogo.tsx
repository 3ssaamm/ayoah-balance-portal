import ayoahWordmark from "../../assets/brand/ayoah-wordmark.png";

/**
 * AyoahLogo.tsx
 * Official AYOAH Transportation stacked gold wordmark.
 * Renders directly on dark slate surfaces in Dark mode, and inside a sleek #2C333B
 * slate frame in Light mode / print so the metallic gold stays razor-sharp.
 */
export function AyoahLogo({
  compact = false,
  className = ""
}: {
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`inline-flex items-center select-none ${className}`}
      aria-label="AYOAH Go Transportation"
    >
      <div className="rounded-xl bg-[#2C333B] dark:bg-transparent px-3 py-1.5 dark:px-0.5 dark:py-0.5 flex items-center justify-center print:bg-[#2C333B] print:px-3 print:py-1.5">
        <img
          src={ayoahWordmark}
          alt="AYOAH Transportation"
          className={compact ? "h-8 w-auto object-contain" : "h-10 w-auto object-contain"}
        />
      </div>
    </div>
  );
}
