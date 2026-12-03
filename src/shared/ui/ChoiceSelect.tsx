"use client";

import type { ComponentProps } from "react";

import { isOneOf } from "@/shared/is-one-of";

type Props<T extends string> = Omit<ComponentProps<"select">, "value" | "onChange" | "children"> & {
  value: T;
  /** Every choice, in display order: one `<option>` each. */
  options: readonly T[];
  optionLabel: (option: T) => string;
  onChange: (value: T) => void;
};

/**
 * A native `<select>` over a union of string literals (`IncomeKind`, `SortKey`…). The DOM only
 * hands back a `string`; checking it against `options` turns it into `T` without a cast, and the
 * check always passes because the only options rendered are those. Styling and the accessible
 * name (`id`, `aria-*`, `className`) are passed through untouched.
 */
export default function ChoiceSelect<T extends string>({ value, options, optionLabel, onChange, ...rest }: Props<T>) {
  return (
    <select
      {...rest}
      value={value}
      onChange={(e) => {
        if (isOneOf(options, e.target.value)) onChange(e.target.value);
      }}
    >
      {options.map((option) => (
        <option key={option} value={option}>
          {optionLabel(option)}
        </option>
      ))}
    </select>
  );
}
