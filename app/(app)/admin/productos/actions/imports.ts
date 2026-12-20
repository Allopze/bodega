"use server"

import { safeActionMessage } from "@/lib/action-error"

import { revalidatePath } from "next/cache"
import { and, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { products, productCategories } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { requirePermission } from "@/lib/auth/can"
import { logger } from "@/lib/logger"
import { cancelEppImportBatch, confirmEppImportBatch, reviewEppImportRow, stageEppImportXlsx } from "@/lib/services/epp-import"
import { parseCatalogWorkbook } from "@/lib/services/catalog-import"
import { buildImportTemplateBase64, PRODUCT_IMPORT_TEMPLATE } from "@/lib/services/catalog-import-template"
import type { ActionState } from "@/lib/validation/masters"
import { nanoid } from "@/lib/id"
import { lockCatalogProductsForUpdateTx } from "@/lib/services/catalog-product-locks"
import { formString, generateUniqueSkus, REVALIDATE } from "./helpers"
import { isSparePartsCategory, SPARE_PARTS_CATEGORY_RESERVED_MESSAGE } from "@/lib/products/spare-parts-category"

// ── EPP Import (Excel → review → confirm) ──────────────────────────────────────

export async function importProductsXlsx(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:epp_import_upload") }
  catch { return { ok: false, message: "Sin permisos" } }

  const file = formData.get("file")
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, fieldErrors: { file: ["Selecciona un archivo Excel"] } }
  }

  const fileName = file.name.toLocaleLowerCase("es-CL")
  if (!fileName.endsWith(".xlsx")) {
    return { ok: false, fieldErrors: { file: ["El archivo debe estar en formato .xlsx"] } }
  }

  const maxBytes = 5 * 1024 * 1024
  if (file.size > maxBytes) {
    return { ok: false, fieldErrors: { file: ["El archivo no puede superar 5 MB"] } }
  }

  const result = await stageEppImportXlsx({ buffer: Buffer.from(await file.arrayBuffer()), fileName: file.name, userId: session.user.id })
  if (!result.ok) {
    return {
      ok: false,
      message: "No se pudo analizar el Excel",
      data: {
        errors: result.errors.slice(0, 20), totalErrors: result.errors.length,
      },
    }
  }
  const needsReview = result.blocked + result.pending
  return {
    ok: true,
    message: needsReview > 0
      ? `Lote de ${result.rowCount} filas: ${needsReview} necesitan revisión antes de confirmar`
      : `Lote de ${result.rowCount} filas listo para confirmar`,
    data: { batchId: result.batchId, totalRows: result.rowCount, blocked: result.blocked, pending: result.pending, ready: result.ready },
  }
}

export async function reviewEppImportRowAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try { await requirePermission("admin:epp_import_review") }
  catch { return { ok: false, message: "Sin permisos" } }
  const batchId = formString(formData, "batchId")
  const rowId = formString(formData, "rowId")
  const decision = formString(formData, "decision")
  if (!batchId || !rowId || !["create", "update", "skip"].includes(decision)) return { ok: false, message: "Decisión de revisión inválida" }
  try {
    await reviewEppImportRow({ batchId, rowId, decision: decision as "create" | "update" | "skip", targetProductId: formString(formData, "targetProductId") || null, normalizedJson: formString(formData, "normalizedJson") || undefined, reason: formString(formData, "reason") || null })
    return { ok: true, message: "Fila revisada" }
  } catch (error) {
    logger.error("[admin/productos] reviewEppImportRowAction", error)
    return { ok: false, message: safeActionMessage(error, "No se pudo revisar la fila") }
  }
}

export async function cancelEppImportBatchAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:epp_import_confirm") }
  catch { return { ok: false, message: "Sin permisos" } }
  const batchId = formString(formData, "batchId")
  if (!batchId) return { ok: false, message: "Lote requerido" }
  try {
    await cancelEppImportBatch(batchId)
    await recordAudit({ userId: session.user.id, userEmail: session.user.email ?? undefined, action: "update", entityType: "epp_import_batch", entityId: batchId, oldState: { status: "review" }, newState: { status: "cancelled" }, reason: "Cancelación manual de importación EPP" })
    revalidatePath(REVALIDATE)
    return { ok: true, message: "Lote cancelado. Puedes volver a importar el archivo." }
  } catch (error) {
    logger.error("[admin/productos] cancelEppImportBatchAction", error)
    return { ok: false, message: safeActionMessage(error, "No se pudo cancelar el lote") }
  }
}

export async function confirmEppImportBatchAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:epp_import_confirm") }
  catch { return { ok: false, message: "Sin permisos" } }
  const batchId = formString(formData, "batchId")
  if (!batchId) return { ok: false, message: "Lote requerido" }
  try {
    const result = await confirmEppImportBatch(batchId, session.user.id)
    await recordAudit({ userId: session.user.id, userEmail: session.user.email ?? undefined, action: "create", entityType: "epp_import_batch", entityId: batchId, newState: result, reason: "Confirmación humana de importación EPP" })
    revalidatePath(REVALIDATE)
    return { ok: true, message: `Lote confirmado: ${result.created} creados, ${result.updated} actualizados`, data: result }
  } catch (error) {
    logger.error("[admin/productos] confirmEppImportBatchAction", error)
    return { ok: false, message: safeActionMessage(error, "No se pudo confirmar el lote") }
  }
}

// ── Catalog Import (bulk Excel → direct create/update) ─────────────────────────

async function resolveImportCategory(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], name: string) {
  const slug = name.toLowerCase().replace(/\s+/g, "_").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  const existing = await tx.query.productCategories.findFirst({ where: eq(productCategories.slug, slug) })
  if (existing) return existing
  const id = `cat-${slug}`
  await tx.insert(productCategories).values({ id, name, slug, isEpp: false, requiresPrevencion: false, sortOrder: 10 }).onConflictDoNothing()
  return { id, name, slug }
}

export async function importProductsFromXlsx(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:products") }
  catch { return { ok: false, message: "Sin permisos" } }

  const file = formData.get("file")
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, fieldErrors: { file: ["Selecciona un archivo Excel"] } }
  }
  if (!file.name.toLowerCase().endsWith(".xlsx")) {
    return { ok: false, fieldErrors: { file: ["El archivo debe estar en formato .xlsx"] } }
  }
  if (file.size > 10 * 1024 * 1024) {
    return { ok: false, fieldErrors: { file: ["El archivo no puede superar 10 MB"] } }
  }

  const buffer = Buffer.from(await file.arrayBuffer())
  const result = await parseCatalogWorkbook(buffer)
  if (!result.ok) return { ok: false, message: result.errors.join("; ") }

  const activeRows = result.rows.filter((r) => r.decision !== "skip")
  const skippedRows = result.rows.filter((r) => r.decision === "skip")
  let created = 0
  let updated = 0
  const skipped = skippedRows.length
  const updateProductIds = activeRows.flatMap((row) => (
    row.decision === "update" && row.existingId ? [row.existingId] : []
  ))

  try {
    await db.transaction(async (tx) => {
      const lockedProductIds = await lockCatalogProductsForUpdateTx(tx, updateProductIds)
      const missingTargetId = updateProductIds.find((productId) => !lockedProductIds.has(productId))
      if (missingTargetId) throw new Error("Uno de los productos del archivo ya no existe")
      // Catálogo de repuestos: un repuesto se edita en su catálogo (como en
      // `updateProduct`), no reescribiéndolo por su ID desde esta planilla.
      if (updateProductIds.length > 0) {
        const spareTargets = await tx.select({ id: products.id }).from(products)
          .where(and(inArray(products.id, updateProductIds), eq(products.isSparePart, true)))
        const spareIds = new Set(spareTargets.map((row) => row.id))
        const spareRow = activeRows.find((row) => row.existingId && spareIds.has(row.existingId))
        if (spareRow) {
          throw new Error(`Fila ${spareRow.rowNumber}: es un repuesto; los repuestos se editan en Mantención → Catálogo de repuestos`)
        }
      }

      // Todos los SKU del lote de una sola consulta y sobre `tx`: generarlos de
      // a uno con `db` consultaba fuera de la transacción, así que dos filas del
      // mismo archivo podían sacar el mismo SKU (la consulta no ve las filas aún
      // sin commitear) y el import moría con un error de constraint crudo.
      const pendingSkus = await generateUniqueSkus(
        tx,
        activeRows.filter((row) => !(row.decision === "update" && row.existingId)).length,
        false,
      )
      let nextSkuIndex = 0

      for (const row of activeRows) {
        const v = row.values
        const name = (v["Nombre"] ?? "").trim()
        const isActive = v["Activo"]?.trim() !== "No"
        // Una celda vacía cuenta como ausente: con `??` a secas, "" creaba una categoría sin nombre.
        const categoryName = v["Categoría"]?.trim() || "Elementos de Protección Personal"
        const category = await resolveImportCategory(tx, categoryName)
        if (isSparePartsCategory(category)) throw new Error(`Fila ${row.rowNumber}: ${SPARE_PARTS_CATEGORY_RESERVED_MESSAGE}`)

        if (row.decision === "update" && row.existingId) {
          updated++
          await tx.update(products).set({
            name,
            categoryId: category.id,
            description: (v["Descripción"] ?? "").trim() || null,
            unitOfMeasure: v["Unidad"]?.trim() || "unidad",
            isEpp: v["EPP"]?.trim() === "Sí",
            requiresPrevencion: v["Prevención"]?.trim() === "Sí",
            referencePrice: parseFloat(v["Precio ref."] ?? "") || null,
            isActive,
            updatedAt: new Date().toISOString(),
          }).where(eq(products.id, row.existingId!))
        } else {
          created++
          const sku = pendingSkus[nextSkuIndex++]!
          const id = nanoid()
          await tx.insert(products).values({
            id, sku, name,
            categoryId: category.id,
            description: (v["Descripción"] ?? "").trim() || null,
            unitOfMeasure: v["Unidad"]?.trim() || "unidad",
            isEpp: v["EPP"]?.trim() === "Sí",
            requiresPrevencion: v["Prevención"]?.trim() === "Sí",
            referencePrice: parseFloat(v["Precio ref."] ?? "") || null,
            isActive,
          })
        }
      }
    })
    await recordAudit({
      userId: session.user.id, userEmail: session.user.email ?? undefined,
      action: "create", entityType: "product", entityId: "import_xlsx",
      newState: { created, updated, skipped },
    })
    revalidatePath(REVALIDATE)
    const rowErrors = skippedRows.map((row) => row.error).filter((error): error is string => Boolean(error))
    return {
      ok: true,
      message: `Importados: ${created} creados, ${updated} actualizados, ${skipped} omitidos`,
      data: { created, updated, skipped, errors: rowErrors.slice(0, 20), totalErrors: rowErrors.length },
    }
  } catch (err) {
    logger.error("[admin/productos] importXlsx", err)
    return { ok: false, message: (err as Error).message }
  }
}

/** Plantilla del importador del catálogo: las columnas que lee `importProductsFromXlsx`, más sus instrucciones. */
export async function downloadProductImportTemplateAction() {
  try { await requirePermission("admin:products") }
  catch { return { ok: false as const, message: "Sin permisos" } }
  return {
    ok: true as const,
    data: { base64: await buildImportTemplateBase64(PRODUCT_IMPORT_TEMPLATE), filename: PRODUCT_IMPORT_TEMPLATE.filename },
  }
}
