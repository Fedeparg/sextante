"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import ToggleGroup from "@/shared/ui/ToggleGroup";
import BrokerImport, { IMPORT_BROKERS, type ImportBroker } from "./BrokerImport";
import { DegiroGuide, TradeRepublicGuide } from "./ImportGuides";

/** Broker names: proper nouns, the same in every language. */
const BROKER_NAMES: Record<ImportBroker, string> = { "trade-republic": "Trade Republic", degiro: "DEGIRO" };

/**
 * The import page: pick the broker, then its instructions and the shared upload flow. Changing
 * broker remounts the flow (`key`), so a file chosen for one is never sent to the other.
 */
export default function BrokerImportChooser() {
  const t = useTranslations("portfolio.import");
  const [broker, setBroker] = useState<ImportBroker>("trade-republic");

  return (
    <div className="flex flex-col gap-6">
      <ToggleGroup
        label={t("brokerLabel")}
        value={broker}
        options={IMPORT_BROKERS.map((value) => ({ value, label: BROKER_NAMES[value] }))}
        onChange={setBroker}
      />
      {broker === "degiro" ? <DegiroGuide /> : <TradeRepublicGuide />}
      <BrokerImport
        key={broker}
        broker={broker}
        fileLabel={broker === "degiro" ? t("degiro.fileLabel") : t("file.label")}
      />
    </div>
  );
}
