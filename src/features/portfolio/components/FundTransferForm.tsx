"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { todayUtc } from "@sextante/core/dates";
import type { Position, TransferPayload } from "@sextante/core/portfolio/types";
import { NEW_FUND, validateTransferForm } from "@/features/portfolio/model/form-validation";
import Button from "@/shared/ui/Button";
import ChoiceSelect from "@/shared/ui/ChoiceSelect";
import DecimalField, { useDecimalText } from "@/shared/ui/DecimalField";
import { inputClass } from "@/shared/ui/field-classes";
import FormField from "@/shared/ui/FormField";

type Props = {
  /** The source fund's currency: the fees are in it, and the destination shares it. */
  currency: string;
  /** The source fund's broker: a new destination fund is created at the same one. */
  broker: string | null;
  /** Funds the position can transfer into (`transferDestinations`); it may be empty. */
  destinations: readonly Position[];
  submitting: boolean;
  /** `true` if the API accepted the transfer (the form then clears). */
  onSubmit: (payload: TransferPayload) => Promise<boolean>;
};

/**
 * Records a transfer between funds (traspaso): units out of this fund, units received in the
 * destination. No prices are asked for: the units received keep the cost and dates of the ones
 * that leave, and the API carries the cost over. Folded by default so the usual "add a trade" form
 * stays first.
 */
export default function FundTransferForm({ currency, broker, destinations, submitting, onSubmit }: Props) {
  const t = useTranslations("portfolio.lots");
  // The user's funds first, then "a fund I do not hold yet" (created with the transfer).
  const options = [...destinations.map((p) => p.id), NEW_FUND];
  // The user's pick, if any; derived rather than stored so a list that loads later, or a fund deleted
  // elsewhere, never leaves a stale destination selected.
  const [choice, setChoice] = useState<string | null>(null);
  const destination = choice !== null && options.includes(choice) ? choice : (options[0] ?? NEW_FUND);
  const [newTicker, setNewTicker] = useState("");
  const [newName, setNewName] = useState("");
  const [tradedAt, setTradedAt] = useState(todayUtc);
  const [quantity, setQuantity] = useDecimalText(null);
  const [receivedQuantity, setReceivedQuantity] = useDecimalText(null);
  const [fees, setFees] = useDecimalText(null);
  const [note, setNote] = useState("");

  const values = validateTransferForm({
    destination,
    newTicker,
    newName,
    quantity,
    receivedQuantity,
    fees,
    tradedAt,
  });
  const labelOf = (id: string) => {
    if (id === NEW_FUND) return t("transferNewFund");
    const fund = destinations.find((p) => p.id === id);
    return fund ? (fund.name ? `${fund.name} (${fund.ticker})` : fund.ticker) : id;
  };

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!values) return;
    const payload: TransferPayload =
      values.newFund && broker ? { ...values, newFund: { ...values.newFund, broker } } : values;
    const ok = await onSubmit({ ...payload, note: note.trim() || undefined });
    if (ok) {
      setNewTicker("");
      setNewName("");
      setQuantity("");
      setReceivedQuantity("");
      setFees("");
      setNote("");
    }
  }

  return (
    <details className="group rounded-xl border border-border bg-surface">
      <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-foreground">{t("transferTitle")}</summary>
      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4 border-t border-border p-4">
        <p className="text-sm text-muted">{t("transferIntro")}</p>
        <p className="text-sm text-warning">{t("transferExclusions")}</p>

        <div className="grid grid-cols-1 gap-3 @xs:grid-cols-2">
          <FormField label={t("transferTo")}>
            {(control) => (
              <ChoiceSelect
                {...control}
                value={destination}
                options={options}
                optionLabel={labelOf}
                onChange={setChoice}
                className={inputClass}
              />
            )}
          </FormField>

          {destination === NEW_FUND && (
            <>
              <FormField label={t("transferNewTicker")} hint={t("transferNewTickerHint")}>
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    required
                    maxLength={20}
                    value={newTicker}
                    onChange={(e) => setNewTicker(e.target.value)}
                    className={inputClass}
                  />
                )}
              </FormField>
              <FormField label={t("transferNewName")}>
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    maxLength={100}
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className={inputClass}
                  />
                )}
              </FormField>
            </>
          )}

          <FormField label={t("tradedAt")}>
            {(control) => (
              <input
                {...control}
                type="date"
                required
                value={tradedAt}
                onChange={(e) => setTradedAt(e.target.value)}
                className={inputClass}
              />
            )}
          </FormField>

          <FormField label={t("transferQuantity")}>
            {(control) => <DecimalField {...control} required value={quantity} onChange={setQuantity} />}
          </FormField>

          <FormField label={t("transferReceived")}>
            {(control) => (
              <DecimalField {...control} required value={receivedQuantity} onChange={setReceivedQuantity} />
            )}
          </FormField>

          <FormField label={t("transferFees", { currency })} hint={t("transferFeesHint")}>
            {(control) => <DecimalField {...control} value={fees} onChange={setFees} />}
          </FormField>

          <FormField label={t("note")}>
            {(control) => (
              <input
                {...control}
                type="text"
                maxLength={200}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className={inputClass}
              />
            )}
          </FormField>
        </div>

        <div>
          <Button type="submit" disabled={submitting || !values}>
            {submitting ? t("saving") : t("transferSubmit")}
          </Button>
        </div>
      </form>
    </details>
  );
}
