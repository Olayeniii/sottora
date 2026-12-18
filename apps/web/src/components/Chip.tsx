import type { ReactNode } from "react";

type Variant = "neutral" | "selected" | "good" | "warn" | "broken";

const styles: Record<Variant, string> = {
  neutral: "bg-sand text-ink",
  selected: "bg-ink text-ivory",
  good: "bg-good-bg text-good-text",
  warn: "bg-promise-tint text-persimmon-text",
  broken: "bg-broken-tint text-persimmon-text",
};

export function Chip({
  children,
  variant = "neutral",
  as: As = "span",
  onClick,
  type,
}: {
  children: ReactNode;
  variant?: Variant;
  as?: "span" | "button";
  onClick?: () => void;
  type?: "button" | "submit";
}) {
  const className = `inline-flex items-center justify-center rounded-full px-3 h-8 text-sm font-medium whitespace-nowrap ${styles[variant]}`;
  if (As === "button") {
    return (
      <button type={type ?? "button"} className={className} onClick={onClick}>
        {children}
      </button>
    );
  }
  return <span className={className}>{children}</span>;
}

export function ChipFilter({
  active,
  children,
  onClick,
}: {
  active: boolean;
  children: ReactNode;
  onClick?: () => void;
}) {
  return (
    <Chip as="button" variant={active ? "selected" : "neutral"} onClick={onClick}>
      {children}
    </Chip>
  );
}
