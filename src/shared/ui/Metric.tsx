import type { ReactNode } from "react";

type Props = {
  label: string;
  /** Colour class of the value (`signedTone(...)` for gains and losses); the text colour by default. */
  tone?: string;
  children: ReactNode;
};

/** One figure of a `<dl>` summary: muted label above, large tabular value below. */
export default function Metric({ label, tone = "text-foreground", children }: Props) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className={`text-lg font-semibold tabular-nums ${tone}`}>{children}</dd>
    </div>
  );
}
