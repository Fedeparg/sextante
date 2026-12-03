"use client";

import { useTranslations } from "next-intl";

import type { IncomeEvent, IncomePayload } from "@sextante/core/fiscal/income";
import type { ApiErrorKey } from "@/shared/api/client";
import { formatIsoDate } from "@/shared/format/format";
import { useFormat } from "@/shared/format/use-format";
import { useApiErrorText } from "@/shared/api/use-api-error-text";
import EditableList from "@/shared/ui/EditableList";
import IncomeForm from "./IncomeForm";

type Props = {
  income: readonly IncomeEvent[];
  defaults: React.ComponentProps<typeof IncomeForm>["defaults"];
  submitting: boolean;
  errorKey: ApiErrorKey | null;
  save: (incomeId: string | null, payload: IncomePayload) => Promise<boolean>;
  remove: (incomeId: string) => Promise<boolean>;
};

/**
 * Income entries with their gross amount and withholdings, in their currency, with edit and
 * delete (with confirmation) and the create/edit form; shared by the position panel and the tax
 * tab.
 */
export default function IncomeManager({ income, defaults, submitting, errorKey, save, remove }: Props) {
  const t = useTranslations("portfolio.income");
  const errorText = useApiErrorText(t);
  const { formatCurrency } = useFormat();

  return (
    <EditableList<IncomeEvent, IncomePayload>
      items={income}
      listLabel={t("listLabel")}
      emptyText={t("empty")}
      rowLabels={(event) => {
        const item = `${t(`kinds.${event.kind}`)} · ${formatIsoDate(event.paidAt)}`;
        return {
          edit: t("edit"),
          delete: t("delete"),
          confirm: t("confirmDelete"),
          cancel: t("cancel"),
          editLabel: t("editItem", { item }),
          deleteLabel: t("deleteItem", { item }),
          confirmLabel: t("confirmDeleteItem", { item }),
        };
      }}
      save={save}
      remove={remove}
      submitting={submitting}
      error={errorKey && errorText(errorKey)}
      renderItem={(event, actions) => (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
            <span>
              <span className="font-medium text-foreground">{t(`kinds.${event.kind}`)}</span>
              <span className="text-muted">
                {" · "}
                {formatIsoDate(event.paidAt)}
                {event.name && ` · ${event.name}`}
              </span>
            </span>
            <span className="tabular-nums font-medium text-foreground">
              {formatCurrency(event.gross, event.currency)}
            </span>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            {event.grossSource !== "broker" && event.grossSource !== "manual" && (
              <span>
                {t("grossShort")}: {t(`sources.${event.grossSource}`)}
              </span>
            )}
            <span>
              {t("withholdingOriginShort")}:{" "}
              {event.withholdingOrigin === null ? (
                <span className="text-warning">{t("unknown")}</span>
              ) : (
                <>
                  {formatCurrency(event.withholdingOrigin, event.currency)}
                  {event.withholdingOriginSource && (
                    <span className={event.withholdingOriginSource === "estimate" ? "text-warning" : undefined}>
                      {" "}
                      ({t(`sources.${event.withholdingOriginSource}`)})
                    </span>
                  )}
                </>
              )}
            </span>
            <span>
              {t("withholdingSpainShort")}: {formatCurrency(event.withholdingSpain, event.currency)}
            </span>
            {event.country && <span>{event.country}</span>}
            {event.reportedToAeat && <span className="text-success">{t("reportedBadge")}</span>}
          </div>
          <div className="flex justify-end text-xs text-muted">{actions}</div>
        </>
      )}
      renderForm={(form) => (
        <IncomeForm
          editing={form.editing}
          defaults={defaults}
          submitting={submitting}
          onSubmit={form.onSubmit}
          onCancelEdit={form.onCancelEdit}
        />
      )}
    />
  );
}
