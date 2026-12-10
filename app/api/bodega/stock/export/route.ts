/**
 * GET /api/bodega/stock/export?faena=<id>&q=<texto>
 *
 * Returns current stock as an Excel download, scoped by RBAC.
 */
import { type NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth/auth"
import { can } from "@/lib/auth/can"
import { getStockExport } from "@/lib/services/stock"
import { getExportMaxRows } from "@/lib/services/system-settings"
import { logger } from "@/lib/logger"
import { encodeContentDisposition } from "@/lib/utils"

export async function GET(req: NextRequest) {
  const session = await auth()
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  }
  // Exportar es opt-in con `warehouse:export` (decisión 2026-11-16) y sigue pidiendo ver el stock.
  if (!can(session, "warehouse:view_stock") || !can(session, "warehouse:export")) {
    return NextResponse.json({ error: "Sin permisos" }, { status: 403 })
  }

  const worksiteId = req.nextUrl.searchParams.get("faena") ?? undefined
  // La búsqueda de la pantalla de Stock (nombre o SKU): el Excel baja lo que se ve.
  const q = req.nextUrl.searchParams.get("q")?.trim().slice(0, 200) || undefined

  try {
    // Tope del ajuste `ops.export.max_rows`, no una constante local (WS7).
    const maxRows = await getExportMaxRows()
    const { buffer, filename, truncated } = await getStockExport(
      session,
      { worksiteId, q },
      maxRows,
    )

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": encodeContentDisposition(filename, "attachment"),
        ...(truncated ? { "X-Row-Limit-Applied": "true" } : {}),
      },
    })
  } catch (err) {
    logger.error("[bodega/stock/export]", err)
    return NextResponse.json({ error: "Error al generar el archivo" }, { status: 500 })
  }
}
