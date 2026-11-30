import { z } from "zod"
import { id, isoDate, isoDateTime, uuid } from "./primitives"

// ── Taller: POST /api/mantencion/sync/taller ─────────────────────────────────

export const workshopUpdateSchema = z.discriminatedUnion("kind", [
  z.object({ id: uuid, recordId: uuid, kind: z.literal("sigue"), note: z.string().trim().min(3, "Cuenta en qué está el equipo.").max(1000), createdAt: isoDateTime, deviceId: uuid }),
  z.object({ id: uuid, recordId: uuid, kind: z.literal("salio"), exitDate: isoDate, createdAt: isoDateTime, deviceId: uuid }),
])
export type WorkshopUpdatePayload = z.infer<typeof workshopUpdateSchema>

export type SyncWorkshopResponse =
  | { ok: true; id: string; receivedAt: string; duplicate: boolean }
  | { ok: false; code: "rejected"; message: string }

// ── Respuesta a una observación: POST /api/mantencion/sync/observaciones ────

export const observationReplySchema = z.object({
  observationId: id,
  response: z.string().trim().min(2).max(2000),
})
export type ObservationReply = z.infer<typeof observationReplySchema>
