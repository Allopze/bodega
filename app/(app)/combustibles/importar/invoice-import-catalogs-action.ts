"use server"

import { z } from "zod"
import { safeActionMessage } from "@/lib/action-error"
import { guardPermission } from "@/lib/auth/can"
import { FUEL_PATHS } from "@/lib/combustibles/routes"
import { missingInvoiceImportCatalogs, type MissingInvoiceCatalogs } from "./invoice-import-catalogs"

/** Topes holgados para un Excel de facturas del mes; evitan que la acción sirva para sondear el padrón. */
const inputSchema = z.object({
  plates: z.array(z.string().max(40)).max(5000),
  suppliers: z.array(z.string().max(200)).max(500),
})

/**
 * Cuáles patentes y proveedores del archivo crearía la importación. Mismo
 * permiso que importar (`combustibles:import`): quien no puede importar no
 * pregunta por el padrón.
 */
export async function missingInvoiceImportCatalogsAction(input: { plates: string[]; suppliers: string[] }): Promise<
  { ok: true; data: MissingInvoiceCatalogs } | { ok: false; message: string }
> {
  const guard = await guardPermission("combustibles:import", FUEL_PATHS.fuentes)
  if (guard.error) return guard.error
  const parsed = inputSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: "El archivo trae demasiadas patentes o proveedores para contarlos" }
  try {
    return { ok: true, data: await missingInvoiceImportCatalogs(parsed.data) }
  } catch (error) {
    return { ok: false, message: safeActionMessage(error, "No se pudo calcular qué fichas se crearán") }
  }
}
