export interface SelectOptionItem {
  value: string;
  label: string;
}

/**
 * Removes empty or duplicate option values while preserving first-seen order.
 * Prevents Mantine v7 Combobox/Select from throwing on duplicate option keys.
 */
export function dedupeSelectOptions(items: SelectOptionItem[]): SelectOptionItem[] {
  const seen = new Set<string>();
  const out: SelectOptionItem[] = [];
  for (const item of items) {
    const value = String(item?.value ?? "").trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    out.push({ value, label: String(item.label ?? value) });
  }
  return out;
}
