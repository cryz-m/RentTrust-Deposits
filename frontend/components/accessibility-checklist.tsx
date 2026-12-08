"use client";

import { ACCESSIBILITY_FEATURE_OPTIONS } from "@/lib/accessibility";

/**
 * Optional host-facing checklist of accessibility features. Values previously
 * saved as free text stay selectable so editing a property never drops them.
 */
export function AccessibilityChecklist({
  value,
  onChange,
}: {
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const known: readonly string[] = ACCESSIBILITY_FEATURE_OPTIONS;
  const options = [...known, ...value.filter((item) => !known.includes(item))];
  const toggle = (option: string, checked: boolean) =>
    onChange(checked ? [...value, option] : value.filter((item) => item !== option));

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-slate-700">
        Características de accesibilidad (opcional)
      </legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((option) => (
          <label
            key={option}
            className="flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm text-slate-700"
          >
            <input
              type="checkbox"
              checked={value.includes(option)}
              onChange={(event) => toggle(option, event.target.checked)}
              className="h-4 w-4"
            />
            {option}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
