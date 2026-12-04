import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";

/** Under the login form: the portfolio can be seen with sample data before creating an account. */
export default function DemoInvite() {
  const t = useTranslations("auth.login");

  return (
    <p className="text-center text-sm text-muted">
      {t("demoPrompt")}{" "}
      <Link href="/portfolio/demo" className="font-medium text-brand underline underline-offset-2">
        {t("demoLink")}
      </Link>
    </p>
  );
}
