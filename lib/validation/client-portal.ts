import { z } from "zod"

const text = (label: string, min: number, max: number) =>
  z.string({ message: `${label} es obligatorio` }).trim()
    .min(min, `${label} necesita al menos ${min} caracteres`)
    .max(max, `${label} no puede pasar de ${max} caracteres`)

const clientId = z.string({ message: "Elige el mandante" }).min(1, "Elige el mandante")

export const invitePortalPersonSchema = z.object({
  clientId,
  name: text("El nombre", 3, 100),
  email: z.string().trim().toLowerCase().email("Escribe un correo válido"),
  jobTitle: z.preprocess((value) => (typeof value === "string" && value.trim() === "" ? null : value), text("El cargo", 2, 120).nullable()),
})

/** Tope de un informe: el de las acciones de servidor es 21 MB con el sobre incluido (`next.config.ts`). */
export const CLIENT_REPORT_MAX_MB = 20

export const publishClientReportSchema = z.object({
  clientId,
  title: text("El título", 3, 160),
  /** Valor de `ReportTarget`: a qué faena o contrato corresponde. */
  target: z.string().min(1, "Elige para qué faena o contrato es"),
})
