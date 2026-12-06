import type { ReactNode } from "react"
import { downloadBase64Xlsx } from "@/components/ui/export-button"

/** `ArrayBuffer` o `Uint8Array` → base64 sin `Buffer`: esto corre en el navegador. */
function toBase64(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
  let binary = ""
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  }
  return btoa(binary)
}

/**
 * Descarga el Excel con las filas rechazadas. Devuelve `false` si el libro no se
 * pudo generar: antes la promesa se descartaba y, al fallar `writeBuffer`, la
 * persona pulsaba y no pasaba nada.
 */
export async function downloadErrorsXlsx(
  errors: Array<{ rowIndex: number; field: string; message: string }>,
  filename: string,
): Promise<boolean> {
  try {
    const ExcelJS = await import("exceljs")
    const workbook = new ExcelJS.Workbook()
    const sheet = workbook.addWorksheet("Errores")
    sheet.columns = [
      { header: "Fila", key: "rowIndex", width: 8 },
      { header: "Campo", key: "field", width: 22 },
      { header: "Error", key: "message", width: 50 },
    ]
    errors.forEach((e) => sheet.addRow({ rowIndex: e.rowIndex, field: e.field, message: e.message }))
    const buffer = await workbook.xlsx.writeBuffer()
    downloadBase64Xlsx(toBase64(buffer as ArrayBuffer), filename)
    return true
  } catch {
    return false
  }
}

export function importErrorKey(error: { rowIndex: number; field: string; message: string }) {
  return `${error.rowIndex}-${error.field}-${error.message}`
}

export function Stat({ label, value, icon }: { label: string; value: string; icon?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 p-3 rounded-md border border-[var(--color-border)]">
      {icon}
      <div>
        <p className="text-lg font-semibold leading-tight">{value}</p>
        <p className="text-xs text-muted-foreground">{label}</p>
      </div>
    </div>
  )
}
