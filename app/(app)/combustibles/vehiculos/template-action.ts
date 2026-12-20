"use server"

import { requirePermission } from "@/lib/auth/can"
import { buildImportTemplateBase64, FLEET_VEHICLE_IMPORT_TEMPLATE } from "@/lib/services/catalog-import-template"

const FLEET_CATALOG_PATH = "/admin/flota-catalogos/vehiculos"

/** Plantilla del importador de vehículos: las columnas que lee `parseFleetXlsx`, más sus instrucciones. */
export async function downloadFuelVehiclesTemplateAction() {
  try { await requirePermission("admin:fleet_vehicles", FLEET_CATALOG_PATH) }
  catch { return { ok: false as const, message: "Sin permisos" } }
  return {
    ok: true as const,
    data: { base64: await buildImportTemplateBase64(FLEET_VEHICLE_IMPORT_TEMPLATE), filename: FLEET_VEHICLE_IMPORT_TEMPLATE.filename },
  }
}
