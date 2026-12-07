import { useEffect, useRef } from "react";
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

/** Heading of a group of fields; also used inside a field grid (with `col-span-full`). */
export function FieldGroupTitle({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <h3 className={`text-xs font-semibold uppercase tracking-wide text-muted ${className}`.trim()}>{children}</h3>;
}

export default function CalculatorLayout(props: Props) {
  const { results, notice, summary } = props;
  const resultsRef = useRef<HTMLDivElement>(null);
  const t = useTranslations("calculator.summary");
  // With a summary, the results are the jump's target: focusable and named, so a screen reader
  // says where focus landed. Without one, the container stays a plain div.
  const resultsTarget = summary ? ({ role: "region", "aria-label": t("results"), tabIndex: -1 } as const) : {};
  // `preventScroll` + `scrollIntoView`: each engine scrolls differently on `focus()` (Chromium
  // centres); this lands the result at the top everywhere, honouring `scroll-mt-*`.
  const jumpToResults = () => {
    const target = resultsRef.current;
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start", behavior: "smooth" });
  };

  // The summary shares a wrapper with the fields only: `sticky` holds it in view while the
  // fields scroll past and releases it where they end, so it never covers the full result.
  const withSummary = (fields: React.ReactNode) =>
    summary ? (
      <div className="grid gap-3 content-start">
        <ResultSummary onJump={jumpToResults}>{summary}</ResultSummary>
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
                  <FieldGroupTitle>{group.title}</FieldGroupTitle>
                  <div className={`grid gap-4 ${GROUP_COLUMNS[group.columns ?? 2]}`}>{group.fields}</div>
                </section>
              ))}
            </div>,
          )}
          <div ref={resultsRef} {...resultsTarget} className="grid gap-6 scroll-mt-4 outline-hidden">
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
          <div ref={resultsRef} {...resultsTarget} className="grid gap-6 scroll-mt-4 outline-hidden">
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
          <div ref={resultsRef} {...resultsTarget} className="grid gap-6 content-start scroll-mt-4 outline-hidden">
            {results}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Space kept between the pinned summary and whatever the browser scrolls into view below it.
 * WebKit stops a focused field about 9 px short of the padding edge (measured on Playwright's
 * WebKit at 320-390 px), so 8 px still let the bar clip the field's top border there.
 */
const SUMMARY_CLEARANCE_PX = 16;

/**
 * Mobile-only result sentence with a jump to the full result (see `CommonProps.summary`). A button
 * that moves focus instead of an `#id` link: a fragment would stay in the address bar and in the
 * "Copy link" URL.
 */
function ResultSummary({ onJump, children }: { onJump: () => void; children: React.ReactNode }) {
  const t = useTranslations("calculator.summary");
  const ref = useRef<HTMLElement>(null);

  // A pinned bar can cover the field that keyboard focus moves to (WCAG 2.4.11): the browser
  // thinks the field is visible and does not scroll. `scroll-padding-top` on the page tells it
  // that the top band is taken. The band is measured, not hard-coded: the verdict's length, the
  // width and the text size change it, and it is 0 from `md` up, where the summary is hidden.
  useEffect(() => {
    const aside = ref.current;
    if (!aside) return;
    const root = document.documentElement;
    const update = () => {
      const height = aside.offsetHeight;
      const top = Number.parseFloat(getComputedStyle(aside).top) || 0;
      root.style.scrollPaddingTop = height > 0 ? `${top + height + SUMMARY_CLEARANCE_PX}px` : "";
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(aside);
    return () => {
      observer.disconnect();
      root.style.scrollPaddingTop = "";
    };
  }, []);

  return (
    <aside
      ref={ref}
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
