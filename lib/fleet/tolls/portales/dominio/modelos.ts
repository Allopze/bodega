import { z } from "zod"

/**
 * Un tránsito (pasada por pórtico o plaza de peaje) obtenido desde una
 * concesionaria. Es la unidad básica: todo lo demás se agrega a partir de aquí.
 */
export const TransitoSchema = z.object({
  /** Clave del adapter, ej. "ruta_sur". */
  concesionaria: z.string().min(1),
  /** Cuenta de Chome en el portal, ej. "ruta_sur_chome". */
  cuentaId: z.string().min(1),
  /** Patente normalizada, sin guion: "JGZH29". */
  patente: z.string().min(5),
  patentePortal: z.string().optional(),
  /** Fecha y hora local "AAAA-MM-DDTHH:mm:ss". */
  fechaHora: z.iso.datetime({ local: true }).regex(/T\d{2}:\d{2}:\d{2}$/),
  horaInformada: z.boolean().optional(),
  /** Pórtico o plaza de peaje. */
  puntoCobro: z.string().trim().min(1).max(160),
  sentido: z.string().max(160).nullish(),
  categoria: z.string().nullish(),
  /** Monto en CLP, entero. Puede ser negativo en caso de notas de crédito. */
  monto: z.number().int().min(-2147483647).max(2147483647),
  /** Boleta/factura asociada, si el portal la informa. */
  documento: z.string().nullish(),
  /** Fila original del portal, para trazabilidad. */
  raw: z.record(z.string(), z.unknown()).default({}),
  /**
   * N° de pasada cuando el portal no informa hora y la misma patente pasa varias veces
   * el mismo día por el mismo pórtico (1 = primera; se omite si es única).
   */
  ocurrencia: z.number().int().min(1).optional(),
})

export type Transito = z.infer<typeof TransitoSchema>

/**
 * Clave de deduplicación: el mismo tránsito descargado dos veces se guarda una sola vez.
 * Incluye la cuenta, para que dos cuentas de la misma concesionaria nunca pisen sus filas.
 */
export function claveTransito(
  t: Pick<Transito, "concesionaria" | "cuentaId" | "patente" | "fechaHora" | "puntoCobro"> & { ocurrencia?: number; monto?: number },
): string {
  const base = [t.concesionaria, t.cuentaId, t.patente, t.fechaHora, t.puntoCobro.trim().toUpperCase()].join("|")
  const movimiento = (t.monto ?? 0) < 0 ? `${base}|ABONO` : base
  return t.ocurrencia && t.ocurrencia > 1 ? `${movimiento}#${t.ocurrencia}` : movimiento
}

/** Los lotes antiguos usaban medianoche como marcador de hora desconocida. */
export function sinHora(fechaHora: string, horaInformada?: boolean): boolean {
  return horaInformada === undefined ? fechaHora.endsWith("T00:00:00") : !horaInformada
}
