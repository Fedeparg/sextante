"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { MAX_IMPORT_BYTES } from "@sextante/core/imports/limits";
import type { ImportPlan, ImportResult } from "@sextante/core/imports/types";
import { trackEvent } from "@/shared/analytics/track";
import Notice from "@/shared/ui/Notice";
import { importErrorKey, importErrorLine, type ImportErrorKey } from "@/features/portfolio/model/import-errors";
import { apiJson } from "@/shared/api/client";
import { useApiErrorText } from "@/shared/api/use-api-error-text";
import { useApiMutation } from "@/shared/api/use-api-mutation";
import ImportPlanView from "./ImportPlanView";
import ImportResultView from "./ImportResultView";
import { inputClass } from "@/shared/ui/field-classes";

/** Brokers with an importer; the slug is also the API route and the analytics value (no user data). */
export const IMPORT_BROKERS = ["trade-republic", "degiro"] as const;
export type ImportBroker = (typeof IMPORT_BROKERS)[number];

/** API routes of a broker. The CSV travels as `text/csv` (see `read-text-body.ts` in the API). */
const previewUrl = (broker: ImportBroker) => `/api/imports/${broker}/preview`;
const confirmUrl = (broker: ImportBroker) => `/api/imports/${broker}/confirm`;

type Step =
  | { kind: "idle" }
  | { kind: "analysing" }
  | { kind: "preview"; plan: ImportPlan }
  | { kind: "importing"; plan: ImportPlan }
  | { kind: "done"; result: ImportResult };

const fileInputClass = `${inputClass} text-sm file:mr-3 file:rounded-md file:border-0 file:bg-surface-2 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-foreground`;

type Props = {
  broker: ImportBroker;
  /** Label of the file field, which names the broker's export. */
  fileLabel: string;
};

/**
 * Import flow from a broker's CSV export: pick file → preview → confirm → result. The broker's
 * own instructions are rendered by the page (`ImportGuides`); the flow is the same for all.
 *
 * The server stores NOTHING between the preview and the confirmation (it is stateless), so the
 * `File` is kept here and sent again on confirm. Authorization and isolation between users are
 * always decided by the API; this component only orchestrates and translates.
 */
export default function BrokerImport({ broker, fileLabel }: Props) {
  const t = useTranslations("portfolio.import");
  const errorText = useApiErrorText(t);
  const router = useRouter();
  const uid = useId();

  const [step, setStep] = useState<Step>({ kind: "idle" });
  const [file, setFile] = useState<File | null>(null);
  // A single mutation for preview and confirm: they never run at the same time (the step prevents it).
  const upload = useApiMutation();
  // File too large: rejected here, before uploading what the API would answer with a 413.
  const [tooLarge, setTooLarge] = useState(false);
  const errorKey: ImportErrorKey | null = tooLarge
    ? "errorTooLarge"
    : upload.error === null
      ? null
      : importErrorKey(upload.error);
  // DEGIRO refuses the whole file over one row and says which: the message names the line.
  const errorLine = upload.error === null ? null : importErrorLine(upload.error);
  const errorMessage = (key: ImportErrorKey) =>
    key === "errorInvalidRow" || key === "errorMixedCurrency"
      ? errorLine === null
        ? errorText("errorGeneric")
        : t(key, { line: errorLine })
      : errorText(key);

  /** Sends the CSV to an API route (`text/csv`, see `read-text-body.ts` in the API). */
  function postCsv<T>(url: string, csv: File) {
    return upload.run(() => apiJson<T>(url, { method: "POST", headers: { "Content-Type": "text/csv" }, body: csv }));
  }

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0] ?? null;
    upload.reset();
    setTooLarge(false);
    setStep({ kind: "idle" });
    setFile(chosen);
    if (!chosen) return;

    if (chosen.size > MAX_IMPORT_BYTES) {
      setTooLarge(true);
      return;
    }

    setStep({ kind: "analysing" });
    const outcome = await postCsv<ImportPlan>(previewUrl(broker), chosen);
    setStep(outcome.ok ? { kind: "preview", plan: outcome.data } : { kind: "idle" });
  }

  async function handleConfirm() {
    if (step.kind !== "preview" || !file) return;
    const { plan } = step;
    setStep({ kind: "importing", plan });

    const outcome = await postCsv<ImportResult>(confirmUrl(broker), file);
    if (!outcome.ok) {
      setStep({ kind: "preview", plan });
      return;
    }
    const result = outcome.data;
    setStep({ kind: "done", result });
    if (result.totals.lotsCreated > 0) {
      trackEvent({ name: "broker-import-completed", data: { broker } });
    }
    // Re-requests the portfolio from the server: on returning to /portfolio it already includes the import.
    router.refresh();
  }

  const busy = step.kind === "analysing" || step.kind === "importing";

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-6">
        <label htmlFor={`${uid}-file`} className="text-sm font-medium text-foreground">
          {fileLabel}
        </label>
        <input
          id={`${uid}-file`}
          type="file"
          accept=".csv,text/csv"
          disabled={busy}
          onChange={handleFileChange}
          aria-describedby={`${uid}-file-hint`}
          className={fileInputClass}
        />
        <p id={`${uid}-file-hint`} className="text-xs text-muted">
          {t("file.hint")}
        </p>
        {/* Live region: screen readers announce progress and errors. */}
        <div role="status" aria-live="polite" className="text-sm text-muted">
          {step.kind === "analysing" && t("analysing")}
          {step.kind === "importing" && t("importing")}
        </div>
        {errorKey && (
          <p role="alert" className="text-sm text-warning">
            {errorMessage(errorKey)}
          </p>
        )}
      </section>

      {(step.kind === "preview" || step.kind === "importing") && (
        <ImportPlanView plan={step.plan} importing={step.kind === "importing"} onConfirm={handleConfirm} />
      )}

      {step.kind === "done" && <ImportResultView result={step.result} />}

      <Notice variant="info">{t("disclaimer")}</Notice>
    </div>
  );
}
