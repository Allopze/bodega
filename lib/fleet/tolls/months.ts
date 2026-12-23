import { addDaysToPlainDate } from "@/lib/utils"

/** Primer y último día de un mes `AAAA-MM`. */
export function monthRange(month: string): { from: string; to: string } {
  const from = month + "-01"
  return { from, to: addDaysToPlainDate(addDaysToPlainDate(from, 31).slice(0, 7) + "-01", -1) }
}
