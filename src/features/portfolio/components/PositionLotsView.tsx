"use client";

import { useTranslations } from "next-intl";

import type { LotPayload, Position, PositionLot } from "@sextante/core/portfolio/types";
import { transferDestinations } from "@/features/portfolio/model/fund-transfers";
import type { usePositionLots } from "@/features/portfolio/use-position-lots";
import { formatIsoDate } from "@/shared/format/format";
import { useFormat } from "@/shared/format/use-format";
import { useApiErrorText } from "@/shared/api/use-api-error-text";
import EditableList from "@/shared/ui/EditableList";
import FundTransferForm from "./FundTransferForm";
import PositionLotForm from "./PositionLotForm";

type Props = {
  /** The position; a lot's amounts are always in its currency. */
  position: Position;
  /** All of the user's positions: the other side of a transfer and the funds to transfer into. */
  positions: readonly Position[];
  /** Lots and mutations from `usePositionLots` (the detail loads them: the sale and the delete use them too). */
  lots: ReturnType<typeof usePositionLots>;
};

const isTransferLeg = (lot: PositionLot) => lot.kind === "transfer_out" || lot.kind === "transfer_in";

/** Colour of a lot's kind: buys add, sells take away, a transfer only moves units. */
const KIND_CLASS: Record<PositionLot["kind"], string> = {
  buy: "text-success",
  sell: "text-danger",
  transfer_out: "text-foreground",
  transfer_in: "text-foreground",
};

/**
 * The detail's "Trades" view: the position's trade history, with edit and delete (with
 * confirmation) per lot, and the create/edit form. Fund transfer legs are only deleted (both sides
 * go), and a fund can record a transfer into another of the user's funds.
 */
export default function PositionLotsView({ position, positions, lots }: Props) {
  const t = useTranslations("portfolio.lots");
  const errorText = useApiErrorText(t);
  const { formatCurrency, formatQuantity } = useFormat();
  const { ticker, currency } = position;
  const destinations = transferDestinations(position, positions);

  const fundName = (id: string | null) => positions.find((p) => p.id === id)?.ticker ?? t("anotherFund");
  const kindLabel = (lot: PositionLot) => {
    switch (lot.kind) {
      case "buy":
        return t("kindBuy");
      case "sell":
        return t("kindSell");
      case "transfer_out":
        return t("kindTransferOut", { fund: fundName(lot.counterpartPositionId) });
      case "transfer_in":
        return t("kindTransferIn", { fund: fundName(lot.counterpartPositionId) });
    }
  };

  return (
    <div className="flex flex-col gap-4">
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
        canEdit={(lot) => !isTransferLeg(lot)}
        submitting={lots.submitting}
        error={lots.errorKey && errorText(lots.errorKey)}
        renderItem={(lot, actions) => (
          <>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span>
                <span className={`font-medium ${KIND_CLASS[lot.kind]}`}>{kindLabel(lot)}</span>
                <span className="text-muted"> · {formatIsoDate(lot.tradedAt)}</span>
              </span>
              <span className="text-right tabular-nums text-foreground">
                {isTransferLeg(lot)
                  ? formatQuantity(lot.quantity)
                  : `${formatQuantity(lot.quantity)} × ${formatCurrency(lot.price, currency)}`}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 text-xs text-muted">
              <span className="min-w-0 truncate">
                {[
                  isTransferLeg(lot) ? t("transferCarried", { price: formatCurrency(lot.price, currency) }) : null,
                  lot.fees > 0 ? `${t("feesShort")}: ${formatCurrency(lot.fees, currency)}` : null,
                  lot.note,
                ]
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
      {lots.lots.some(isTransferLeg) && <p className="text-xs text-muted">{t("transferLegHint")}</p>}
      {position.assetClass === "fund" &&
        (destinations.length > 0 ? (
          <FundTransferForm
            currency={currency}
            destinations={destinations}
            submitting={lots.submitting}
            onSubmit={lots.transfer}
          />
        ) : (
          <p className="text-xs text-muted">{t("transferNoDestinations")}</p>
        ))}
    </div>
  );
}
