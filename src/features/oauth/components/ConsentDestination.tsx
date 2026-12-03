import { useTranslations } from "next-intl";

import Notice from "@/shared/ui/Notice";

type Props = {
  /** Every destination the client registered (see `redirectDestinations`). */
  destinations: readonly string[];
};

/**
 * What the consent screen tells the user to check before allowing access. Any client can
 * self-register (Dynamic Client Registration) under any name, e.g. "Claude", so the name proves
 * nothing: the destination host does, and the notice says so. Rendered on the server.
 */
export default function ConsentDestination({ destinations }: Props) {
  const t = useTranslations("oauth.consent");
  return (
    <div className="flex flex-col gap-3">
      {destinations.length > 0 && (
        <div className="flex flex-col gap-2 rounded-2xl border border-border bg-surface-2 px-4 py-3">
          <p className="text-sm font-medium text-foreground">{t("destinationTitle")}</p>
          <ul className="flex flex-col gap-1">
            {destinations.map((destination) => (
              <li key={destination} className="font-mono text-base font-semibold break-all text-foreground">
                {destination}
              </li>
            ))}
          </ul>
          {destinations.length > 1 && <p className="text-sm text-warning">{t("destinationMultiple")}</p>}
        </div>
      )}
      <Notice>{t("unverified")}</Notice>
    </div>
  );
}
