/**
 * GET /api/reportes/export?tipo=<tipo>&from=<date>&to=<date>&faena=<id>&status=<status>
 *
 * Exports the requested report as Excel with optional filters.
 */

import { type NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth/auth"
import { canExportReportType, isReportType } from "@/lib/reports/export-permissions"
import { buildXlsxBuffer, getReportData, type ExportFilters } from "@/lib/reports/export"
import { getExportMaxRows } from "@/lib/services/system-settings"
import { recordAudit } from "@/lib/audit"
import { DteCodEmpMissingError } from "@/lib/services/dte-portal/require-cod-emp"
import { logger } from "@/lib/logger"
import { encodeContentDisposition } from "@/lib/utils"

/** Tipos cuyo export el manifiesto promete auditado ("queda auditado"). */
const TYPE_AUDIT_ENTITY: Record<string, string> = {
  facturacion_cobranza: "billing_cobranza",
}

export async function GET(req: NextRequest) {
  const session = await auth()
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  }

  const tipo = req.nextUrl.searchParams.get("tipo") ?? "gasto_faena"
  if (!isReportType(tipo)) {
    return NextResponse.json({ error: "Tipo de reporte inválido" }, { status: 400 })
  }
  // La tabla de permisos es la misma con la que Reportes decide qué ofrecer.
  if (!canExportReportType(session, tipo)) {
    return NextResponse.json({ error: "Sin permisos" }, { status: 403 })
  }

  const filters: ExportFilters = {}
  const from = req.nextUrl.searchParams.get("from")
  const to = req.nextUrl.searchParams.get("to")
  const faena = req.nextUrl.searchParams.get("faena")
  const proveedor = req.nextUrl.searchParams.get("proveedor")
  const vehiculo = req.nextUrl.searchParams.get("vehiculo")
  const status = req.nextUrl.searchParams.get("status")
  const q = req.nextUrl.searchParams.get("q")
  const urgencia = req.nextUrl.searchParams.get("urgencia")
  if (from) filters.fromDate = from
  if (to) filters.toDate = to
  if (faena) filters.worksiteId = faena
  if (proveedor) filters.supplierId = proveedor
  if (vehiculo) filters.vehicleId = vehiculo
  if (status) filters.status = status
  if (q) filters.q = q
  if (urgencia) filters.urgency = urgencia
  if (req.nextUrl.searchParams.get("factura") === "pendiente") filters.invoicePending = true

  try {
    // El tope sale del ajuste `ops.export.max_rows` en cada petición: la
    // constante local de 10.000 dejó de ser la fuente (WS7, 2026-12).
    const maxRows = await getExportMaxRows()
    const report = await getReportData(tipo, session, filters, maxRows)

    const auditEntityType = TYPE_AUDIT_ENTITY[tipo]
    if (auditEntityType) {
      await recordAudit({
        userId: session.user.id,
        userEmail: session.user.email ?? undefined,
        action: "export",
        entityType: auditEntityType,
        entityId: "export",
        newState: { filters: JSON.parse(JSON.stringify(filters)), rows: report.rows.length },
      })
    }

    /**
     * REP-001 y REP-002 (auditoría 2026-09-14): el truncado al tope de filas
     * sólo viajaba en la cabecera `X-Row-Limit-Applied`, que el enlace de
     * descarga no lee —el archivo salía incompleto sin decirlo—, y el centro de
     * reportes era el único exportador que no adjuntaba la hoja de metadatos
     * que otras ocho rutas sí incluyen.
     *
     * La corrección ya existía en el repositorio: la exportación de
     * trazabilidad agregó su hoja de advertencia por este mismo motivo
     * (OP-02). Acá se aplica a los dieciséis tipos de una sola vez.
     */
    const xlsx = await buildXlsxBuffer(report, {
      session,
      filters,
      from: from ?? null,
      to: to ?? null,
      rowLimit: maxRows,
    })
    const headers: Record<string, string> = {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": encodeContentDisposition(`${report.filenameBase}.xlsx`, "attachment"),
    }
    if (report.rowLimitApplied) {
      headers["X-Row-Limit-Applied"] = "true"
    }
    return new NextResponse(xlsx, {
      status: 200,
      headers,
    })
  } catch (err) {
    // Un libro de compras vacío nunca debe salir con 200: sin `codEmp` no hay
    // consulta posible y el reporte se declara no disponible, con la causa.
    if (err instanceof DteCodEmpMissingError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    logger.error("[reportes/export]", err)
    return NextResponse.json({ error: "Error al generar el reporte" }, { status: 500 })
  }
}
