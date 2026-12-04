import { useRef } from "react";
import { useTranslations } from "next-intl";

/** Titled group of fields, for calculators with many inputs of different kinds. */
export type FieldGroup = {
  /** Stable (React) key of the group. */
  id: string;
  title: string;
  fields: React.ReactNode;
  /** Columns from `lg` up (at `sm` there are always two). */
  columns?: 2 | 3;
};

/**
 * Shared by every layout. `summary` is the key result in a sentence: below `md` the fields stack
 * into one long column with the results several screens down, so the summary sits above the
 * fields, sticks to the top while they scroll by, and links to the full result. From `md` up it
 * is hidden and the layout is unchanged.
 */
type CommonProps = {
  results: React.ReactNode;
  notice?: React.ReactNode;
  summary?: React.ReactNode;
};

type Props = CommonProps &
  (
    | {
        /**
         * `sidebar`: few fields, a sidebar with the results next to it.
         * `grid`: many fields, a grid on top and results below (avoids a mile-long side
         * column). Chosen by hand rather than inferred from a field count, which drifted
         * whenever a field was added or removed.
         */
        layout: "sidebar" | "grid";
        inputs: React.ReactNode;
      }
    | {
        /** Like `grid`, but with the fields split into titled groups (e.g. basic and personal details). */
        layout: "grouped";
        groups: readonly FieldGroup[];
      }
  );

const GROUP_COLUMNS: Record<NonNullable<FieldGroup["columns"]>, string> = {
  2: "sm:grid-cols-2",
  3: "sm:grid-cols-2 lg:grid-cols-3",
};

export default function CalculatorLayout(props: Props) {
  const { results, notice, summary } = props;
  const resultsRef = useRef<HTMLDivElement>(null);

  // The summary shares a wrapper with the fields only: `sticky` holds it in view while the
  // fields scroll past and releases it where they end, so it never covers the full result.
  const withSummary = (fields: React.ReactNode) =>
    summary ? (
      <div className="grid gap-3 content-start">
        <ResultSummary onJump={() => resultsRef.current?.focus()}>{summary}</ResultSummary>
        {fields}
      </div>
    ) : (
      fields
    );

  return (
    <div className="grid gap-6">
      {notice}

      {props.layout === "grouped" ? (
        <>
          {withSummary(
            <div className="grid gap-6 rounded-xl border border-border bg-surface p-5">
              {props.groups.map((group, index) => (
                <section key={group.id} className={`grid gap-3${index > 0 ? " border-t border-border pt-5" : ""}`}>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{group.title}</h3>
                  <div className={`grid gap-4 ${GROUP_COLUMNS[group.columns ?? 2]}`}>{group.fields}</div>
                </section>
              ))}
            </div>,
          )}
          <div ref={resultsRef} tabIndex={summary ? -1 : undefined} className="grid gap-6 scroll-mt-4 outline-hidden">
            {results}
          </div>
        </>
      ) : props.layout === "grid" ? (
        <>
          {withSummary(
            <div className="grid gap-4 rounded-xl border border-border bg-surface p-5 sm:grid-cols-2 lg:grid-cols-3">
              {props.inputs}
            </div>,
          )}
          <div ref={resultsRef} tabIndex={summary ? -1 : undefined} className="grid gap-6 scroll-mt-4 outline-hidden">
            {results}
          </div>
        </>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[320px_1fr]">
          {withSummary(
            <div className="grid gap-4 rounded-xl border border-border bg-surface p-4 content-start">
              {props.inputs}
            </div>,
          )}
          <div
            ref={resultsRef}
            tabIndex={summary ? -1 : undefined}
            className="grid gap-6 content-start scroll-mt-4 outline-hidden"
          >
            {results}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Mobile-only result sentence with a jump to the full result (see `CommonProps.summary`). A button
 * that moves focus (focusing also scrolls) instead of an `#id` link: a fragment would stay in the
 * address bar and in the "Copy link" URL.
 */
function ResultSummary({ onJump, children }: { onJump: () => void; children: React.ReactNode }) {
  const t = useTranslations("calculator.summary");
  return (
    <aside
      aria-label={t("label")}
      className="sticky top-2 z-10 rounded-xl border border-brand bg-brand-soft p-3 text-sm text-brand shadow-sm md:hidden"
    >
      <p className="font-semibold">{children}</p>
      <button type="button" onClick={onJump} className="mt-1 underline underline-offset-2">
        {t("jump")}
      </button>
    </aside>
  );
}
