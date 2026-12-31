import { NextResponse } from "next/server"
import { logger } from "@/lib/logger"
import { encodeContentDisposition } from "@/lib/utils"
import type { readReportFile } from "./reports"

/** La misma respuesta para las dos rutas que entregan un informe: el PDF se abre en el navegador, lo demás se descarga. */
export async function reportFileResponse(read: () => ReturnType<typeof readReportFile>, onDelivered?: () => void): Promise<Response> {
  try {
    const file = await read()
    if (!file) return NextResponse.json({ error: "Informe no encontrado" }, { status: 404 })
    onDelivered?.()
    return new Response(new Uint8Array(file.bytes), {
      headers: {
        "Content-Type": file.mimeType,
        "Content-Disposition": encodeContentDisposition(file.fileName, file.mimeType === "application/pdf" ? "inline" : "attachment"),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch (error) {
    logger.error("[informes] no se pudo entregar el archivo", error)
    return NextResponse.json({ error: "No se pudo abrir el informe" }, { status: 500 })
  }
}
