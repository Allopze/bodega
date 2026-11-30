import { z } from "zod"
import { civilDate } from "@/lib/validation/dates"

// Primitivas de los esquemas de sincronización. Las usan los archivos de `contracts/`; `contracts.ts` no las reexporta.
export const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "Identificador inválido")
// `civilDate` valida que la fecha exista de verdad: la regex sola deja pasar
// `2026-02-31`, que se guarda como texto y revienta el `::date` del panel.
export const isoDate = civilDate("Fecha inválida")
export const isoDateTime = z.string().datetime({ offset: true })
export const id = z.string().min(1).max(64)
