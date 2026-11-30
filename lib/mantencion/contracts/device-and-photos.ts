import { z } from "zod"
import { isoDateTime, uuid } from "./primitives"

// ── Credencial de dispositivo ────────────────────────────────────────────────

export const deviceCredentialRequestSchema = z.object({
  deviceId: uuid,
  label: z.string().trim().max(120).optional(),
})
export type DeviceCredentialRequest = z.infer<typeof deviceCredentialRequestSchema>

export interface DeviceCredentialResponse {
  token: string
  expiresAt: string
  user: { id: string; name: string; email: string }
}

// ── Fotos: PUT /api/mantencion/sync/fotos/{id} (multipart: `file` + `meta`) ──

export const MANT_PHOTO_MAX_BYTES = 10 * 1024 * 1024
/** Tope de claves del `exif` declarado: el teléfono manda un puñado de campos; el resto es relleno. */
export const MANT_PHOTO_EXIF_MAX_KEYS = 40

export const photoMetaSchema = z.object({
  kind: z.enum(["filtros", "sticker", "correctiva"]),
  sha256: z.string().regex(/^[0-9a-f]{64}$/, "Huella inválida"),
  width: z.number().int().positive().max(10_000),
  height: z.number().int().positive().max(10_000),
  stampedAt: isoDateTime,
  takenAtExif: isoDateTime.nullable(),
  exif: z.record(z.string(), z.string().max(200))
    .refine((exif) => Object.keys(exif).length <= MANT_PHOTO_EXIF_MAX_KEYS, `Los datos EXIF de la foto traen más de ${MANT_PHOTO_EXIF_MAX_KEYS} campos.`)
    .nullable(),
  deviceId: uuid,
})
export type PhotoMeta = z.infer<typeof photoMetaSchema>

// ── Registro desde el PC (formulario web de la OT) ──────────────────────────

/**
 * Dispositivo y versión con los que queda un registro firmado desde el PC (la
 * ficha de la OT) y no desde la app: así se distingue en la bitácora y en la
 * fila. El servidor los impone; lo que mande el navegador no cuenta.
 */
export const MANT_WEB_DEVICE_ID = "00000000-0000-4000-8000-00000000c0de"
export const MANT_WEB_APP_VERSION = "web"
/** Lo que Chrome de escritorio decodifica sin ayuda: HEIC (iPhone) no, y por eso no se acepta. */
export const MANT_WEB_PHOTO_TYPES = ["image/jpeg", "image/png"] as const
/** Campos del `FormData` del registro web: `record` (JSON del contrato) y, por foto, el archivo y su `meta` en JSON. */
export const webPhotoField = (id: string) => `photo:${id}`
export const webMetaField = (id: string) => `meta:${id}`
