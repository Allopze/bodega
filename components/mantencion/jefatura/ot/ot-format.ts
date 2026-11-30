import { formatDateTime } from "@/lib/utils"

/** Hora `HH:mm` (en Chile) de un instante ISO, para las casillas «Hora» del talonario. */
export function formatTimeOnly(iso: string): string {
  return formatDateTime(iso).split(" ")[1] ?? "—"
}

/** Los eventos de la más reciente a la más antigua, sin suponer el orden en que llegan. */
export function sortEventsNewestFirst<T extends { createdAt: string }>(events: T[]): T[] {
  return [...events].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}
