"use client";

import { useTranslations } from "next-intl";

import type { LotPayload, PositionLot } from "@sextante/core/portfolio/types";
import type { usePositionLots } from "@/features/portfolio/use-position-lots";
import { formatIsoDate } from "@/shared/format/format";
import { useFormat } from "@/shared/format/use-format";
import { useApiErrorText } from "@/shared/api/use-api-error-text";
import EditableList from "@/shared/ui/EditableList";
import PositionLotForm from "./PositionLotForm";

type Props = {
  ticker: string;
  /** A lot's amounts are always in its position's currency. */
  currency: string;
  /** Lots and mutations from `usePositionLots` (the detail loads them: the sale and the delete use them too). */
  lots: ReturnType<typeof usePositionLots>;
};

/**
 * The detail's "Trades" view: the position's trade history, with edit and delete (with
 * confirmation) per lot, and the create/edit form.
 */
export default function PositionLotsView({ ticker, currency, lots }: Props) {
  const t = useTranslations("portfolio.lots");
  const errorText = useApiErrorText(t);
  const { formatCurrency, formatQuantity } = useFormat();
  const kindLabel = (lot: PositionLot) => (lot.kind === "buy" ? t("kindBuy") : t("kindSell"));

  return (
    <EditableList<PositionLot, LotPayload>
      items={lots.lots}
      listLabel={t("tableCaption", { ticker })}
      emptyText={t("empty")}
      rowLabels={(lot) => {
        const item = `${kindLabel(lot)} · ${formatIsoDate(lot.tradedAt)}`;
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
      save={lots.save}
      remove={lots.remove}
      submitting={lots.submitting}
      error={lots.errorKey && errorText(lots.errorKey)}
      renderItem={(lot, actions) => (
        <>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span>
              <span className={`font-medium ${lot.kind === "buy" ? "text-success" : "text-danger"}`}>
                {kindLabel(lot)}
              </span>
              <span className="text-muted"> · {formatIsoDate(lot.tradedAt)}</span>
            </span>
            <span className="text-right tabular-nums text-foreground">
              {formatQuantity(lot.quantity)} × {formatCurrency(lot.price, currency)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 text-xs text-muted">
            <span className="min-w-0 truncate">
              {[lot.fees > 0 ? `${t("feesShort")}: ${formatCurrency(lot.fees, currency)}` : null, lot.note]
                .filter(Boolean)
                .join(" · ")}
            </span>
            {actions}
          </div>
        </>
      )}
      renderForm={(form) => (
        <PositionLotForm
          editing={form.editing}
          currency={currency}
          submitting={lots.submitting}
          onSubmit={form.onSubmit}
          onCancelEdit={form.onCancelEdit}
        />
      )}
    />
  );
}
