/**
 * Folds text for a forgiving search: lower case and no diacritics, so "inflacion" finds
 * "Inflación". NFD splits each letter from its accent and the accent is then dropped.
 */
export const normalizeForSearch = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
