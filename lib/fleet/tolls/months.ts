import { addDaysToPlainDate } from "@/lib/utils"

/** Primer y último día de un mes `AAAA-MM`. */
export function monthRange(month: string): { from: string; to: string } {
  const from = month + "-01"
  return { from, to: addDaysToPlainDate(addDaysToPlainDate(from, 31).slice(0, 7) + "-01", -1) }
}

export const isMonth = (value: unknown): value is string => typeof value === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(value)
