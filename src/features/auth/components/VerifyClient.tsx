"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import type { SessionUser } from "@sextante/core/contracts";
import { Link, useRouter } from "@/i18n/navigation";
import { apiFetch, apiJson, NO_STORE } from "@/shared/api/client";
import { useApiMutation } from "@/shared/api/use-api-mutation";
import { safeReturnTo } from "@/shared/navigation/safe-return-to";
import Button from "@/shared/ui/Button";
import Notice from "@/shared/ui/Notice";

type LinkPreview =
  { status: "checking" } | { status: "invalid" } | { status: "ready"; email: string; currentEmail: string | null };

/**
 * Magic-link landing page. It does NOT redeem the token on load: it first shows which account
 * the link signs into (and the account currently signed in, if different) and waits for a
 * click. Redeeming on load let anyone who sent a victim their own link silently sign the victim
 * into the sender's account (login CSRF), so whatever the victim entered next went to the
 * attacker. Link scanners that run JavaScript no longer burn the token either.
 */
export default function VerifyClient() {
  const t = useTranslations("auth.verify");
  const params = useSearchParams();
  const router = useRouter();
  // Read once: the token is then removed from the address bar (see the effect), and the search
  // params Next derives from it would come back without it.
  const [token] = useState(() => params.get("token"));
  const verify = useApiMutation();
  const working = verify.status === "pending" || verify.status === "success";
  const [preview, setPreview] = useState<LinkPreview>({ status: "checking" });

  useEffect(() => {
    if (!token) return;
    // Take the single-use token out of the URL before any request: otherwise it stays in the
    // history and travels in the `Referer` of the requests below. Passing `null` (not Next's own
    // state) lets Next's patched replaceState copy its internal state AND re-sync the router, so
    // `useSearchParams` and later router updates no longer carry the token either.
    window.history.replaceState(null, "", window.location.pathname + window.location.hash);
    const controller = new AbortController();
    void (async () => {
      // The preview does not consume the token, so a double run (StrictMode) is harmless.
      const [link, me] = await Promise.allSettled([
        apiJson<{ email: string }>("/api/auth/link", { method: "POST", body: { token }, signal: controller.signal }),
        apiJson<SessionUser>("/api/auth/me", { ...NO_STORE, signal: controller.signal }),
      ]);
      if (controller.signal.aborted) return;
      if (link.status === "rejected") {
        setPreview({ status: "invalid" });
        return;
      }
      const currentEmail = me.status === "fulfilled" ? me.value.email : null;
      setPreview({ status: "ready", email: link.value.email, currentEmail });
    })();
    return () => controller.abort();
  }, [token]);

  async function signIn() {
    if (!token) return;
    const result = await verify.run(() => apiFetch("/api/auth/verify", { method: "POST", body: { token } }));
    if (!result.ok) return;
    // If we came from an OAuth flow, resume there (revalidated on read: any script on the
    // origin can write localStorage); otherwise, go to the portfolio. `window.location`
    // because /authorize is not a localized next-intl route.
    const stored = window.localStorage.getItem("sextante_return_to");
    window.localStorage.removeItem("sextante_return_to");
    const returnTo = stored ? safeReturnTo(stored, window.location.origin) : null;
    if (returnTo) {
      window.location.assign(returnTo);
    } else {
      router.replace("/portfolio");
      router.refresh();
    }
  }

  // The "no token" case is an error known at render time (it needs no state).
  if (!token || preview.status === "invalid" || verify.status === "error") {
    return (
      <div className="flex flex-col items-center gap-4 text-center">
        <p className="text-sm text-warning" role="alert">
          {t("error")}
        </p>
        <Link
          href="/entrar"
          className="rounded-lg bg-brand px-4 py-2 font-medium text-brand-fg transition hover:opacity-90"
        >
          {t("errorCta")}
        </Link>
      </div>
    );
  }

  if (preview.status === "checking") {
    return (
      <p className="text-center text-muted" role="status">
        {t("verifying")}
      </p>
    );
  }

  const switching = preview.currentEmail !== null && preview.currentEmail !== preview.email;

  return (
    <div className="flex flex-col items-center gap-5 text-center">
      <h1 className="text-2xl font-semibold text-foreground">{t("confirmTitle")}</h1>
      <p className="text-sm text-muted">
        {t.rich("confirmAs", {
          email: preview.email,
          strong: (chunks) => <strong className="font-semibold break-all text-foreground">{chunks}</strong>,
        })}
      </p>
      {switching && (
        <Notice className="text-left">
          {t("switchAccount", { current: preview.currentEmail ?? "", email: preview.email })}
        </Notice>
      )}
      <Button size="lg" onClick={signIn} disabled={working} className="w-full">
        {working ? t("signingIn") : t("continue")}
      </Button>
      <p className="text-xs text-muted">{t("notYou")}</p>
    </div>
  );
}
