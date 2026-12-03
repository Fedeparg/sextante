// Calculator catalog types. No framework dependencies (pure core).

import type { CalculatorCategory } from "@sextante/core/calculators/categories";

/**
 * Full i18n key of each category's label. Server code reads it with the root translator
 * (`getTranslations()` / `createTranslator`), so the key is complete rather than relative.
 */
export const CATEGORY_LABEL_KEYS = {
  inversion: "selector.categories.inversion",
  fire: "selector.categories.fire",
  hipoteca: "selector.categories.hipoteca",
  ahorro: "selector.categories.ahorro",
  fiscalidad: "selector.categories.fiscalidad",
  deuda: "selector.categories.deuda",
  herramientas: "selector.categories.herramientas",
} as const satisfies Record<CalculatorCategory, string>;

export interface CalculatorMeta {
  /** Identifier and, when active, route under /calculadoras/<slug>. */
  slug: string;
  category: CalculatorCategory;
  /** Keywords (es+en) for the selector's search box. The name and description live in i18n. */
  keywords: readonly string[];
}
