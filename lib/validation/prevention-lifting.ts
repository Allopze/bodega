import { z } from "zod"
import { civilDate } from "./dates"
import { LIFTING_ACCESSORY_KINDS, LIFTING_INSPECTION_RESULTS } from "@/lib/prevention/lifting"

/**
 * Validación del izaje (Tanda 3, CTL-01). Los topes repiten los CHECK de la
 * migración 0419: acá el mensaje sale en español y por campo.
 */

const id = (message: string) => z.string().trim().min(1, message)
const optionalId = z.string().trim().transform((value) => value || null).nullable().optional().transform((value) => value ?? null)
const optionalText = (max: number) => z.string().trim().max(max).transform((value) => value || null).nullable().optional().transform((value) => value ?? null)

export const liftingPlanSchema = z.object({
  permitId: id("Permiso requerido"),
  craneDescription: z.string().trim().min(3, "Describe el equipo de izaje.").max(200),
  craneIdentifier: optionalText(60),
  loadWeightKg: z.number({ error: "Indica el peso de la carga." }).positive("El peso de la carga debe ser mayor que 0."),
  riggingWeightKg: z.number({ error: "Indica el peso de los accesorios." }).min(0, "El peso de los accesorios no puede ser negativo."),
  radiusM: z.number({ error: "Indica el radio de trabajo." }).positive("El radio debe ser mayor que 0."),
  configuration: z.string().trim().min(3, "Describe la configuración (pluma, contrapeso, estabilizadores).").max(300),
  chartCapacityKg: z.number({ error: "Indica la capacidad de la tabla de carga." }).positive("La capacidad debe ser mayor que 0."),
  maxWindKmh: z.number().positive("El viento máximo debe ser mayor que 0.").nullable(),
  hasAnemometer: z.boolean(),
  powerLinesNearby: z.boolean(),
  powerLineClearanceM: z.number().positive("La distancia a las líneas debe ser mayor que 0.").nullable(),
  operatorWorkerId: optionalId,
  riggerWorkerId: optionalId,
  signalerWorkerId: optionalId,
  accessoryIds: z.array(z.string().trim().min(1)).max(40),
  notes: optionalText(1000),
}).superRefine((value, ctx) => {
  if (value.powerLinesNearby && value.powerLineClearanceM === null) {
    ctx.addIssue({ code: "custom", path: ["powerLineClearanceM"], message: "Con líneas eléctricas cerca, indica la distancia de seguridad que se respeta." })
  }
})
export type LiftingPlanInput = z.infer<typeof liftingPlanSchema>

export const liftingAccessorySchema = z.object({
  worksiteId: id("Elige la faena."),
  kind: z.enum(LIFTING_ACCESSORY_KINDS, { message: "Elige el tipo de accesorio." }),
  identifier: z.string().trim().min(2, "Escribe la marca o el código del accesorio.").max(60),
  description: optionalText(300),
  workingLoadLimitKg: z.number({ error: "Indica la carga de trabajo segura." }).positive("La carga de trabajo debe ser mayor que 0."),
  certificatePath: z.string().trim().startsWith("storage/", "Sube el certificado del accesorio."),
  certificateExpiresOn: civilDate("Indica el vencimiento del certificado."),
})
export type LiftingAccessoryInput = z.infer<typeof liftingAccessorySchema>

export const liftingCertificateRenewalSchema = z.object({
  accessoryId: id("Accesorio requerido"),
  certificatePath: z.string().trim().startsWith("storage/", "Sube el certificado renovado."),
  certificateExpiresOn: civilDate("Indica el vencimiento del certificado."),
})
export type LiftingCertificateRenewalInput = z.infer<typeof liftingCertificateRenewalSchema>

export const liftingAccessoryInspectionSchema = z.object({
  accessoryId: id("Accesorio requerido"),
  inspectedOn: civilDate("Indica la fecha de la inspección."),
  result: z.enum(LIFTING_INSPECTION_RESULTS, { message: "Elige el resultado." }),
  notes: optionalText(1000),
}).superRefine((value, ctx) => {
  if (value.result !== "conforme" && (value.notes ?? "").length < 5) {
    ctx.addIssue({ code: "custom", path: ["notes"], message: "Describe lo observado (mínimo 5 caracteres)." })
  }
})
export type LiftingAccessoryInspectionInput = z.infer<typeof liftingAccessoryInspectionSchema>

export const liftingAccessoryRetireSchema = z.object({
  accessoryId: id("Accesorio requerido"),
  reason: z.string().trim().min(5, "Indica el motivo (mínimo 5 caracteres).").max(500),
})
