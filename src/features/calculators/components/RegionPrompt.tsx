"use client";

import { useTranslations } from "next-intl";
import type { RegionSelection } from "@sextante/core/fiscal/regions";
import Notice from "@/shared/ui/Notice";

type Props = { value: RegionSelection };

/**
 * Shown above an IRPF result while no region is chosen. The result then uses the state's
 * supplementary scale, which matches few real regions, so the figure is a placeholder until the
 * user picks theirs. The default stays "no region" on purpose: a real region as default would
 * silently change every existing link without the `region` param and give most visitors a
 * confident figure for somewhere they do not live. It also says, where it is read, that foral
 * territories and Ceuta/Melilla are out of scope (their options are disabled in the selector).
 */
export default function RegionPrompt({ value }: Props) {
  const t = useTranslations("region");
  if (value !== "") return null;
  return (
    <Notice>
      <span className="block">{t("prompt")}</span>
      <span className="mt-1 block">{t("unsupportedNote")}</span>
    </Notice>
  );
}
