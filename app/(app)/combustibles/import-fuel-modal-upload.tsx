"use client"

import { FileText } from "@phosphor-icons/react"
import { Callout } from "@/components/ui/callout"
import { FileDropzone } from "@/components/ui/file-dropzone"

interface UploadStepProps {
  onFile: (file: File) => void
}

export function UploadStep({ onFile }: UploadStepProps) {
  return (
    <div className="space-y-3">
      <FileDropzone
        accept=".xlsx,.xls"
        acceptLabel="Archivos Excel (.xlsx, .xls)"
        title="Arrastra tu archivo aquí o haz clic para buscar"
        description="Excel «Control de facturas de combustible» (.xlsx o .xls)"
        onFileSelect={onFile}
      />

      <details className="group rounded-[var(--radius-lg)] border border-[var(--color-border)] px-3.5 py-2.5">
        <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium text-[var(--color-text)] [&::-webkit-details-marker]:hidden">
          <FileText className="h-4 w-4 text-[var(--color-text-muted)]" />
          Formato esperado
        </summary>
        <p className="mt-2 text-xs leading-relaxed text-[var(--color-text-muted)]">
          Columnas: MES-AÑO, SERVICIO, VEHICULO, PROVEEDOR, CLIENTE, FAENA,
          PRODUCTO, FACTURA, LITROS, IEC Fijo, IEC Variable, Base Afecta,
          IMPUESTO IEC, IVA, TOTAL FACTURA A PAGAR
        </p>
      </details>

      <Callout tone="info" icon={<FileText size={16} />}>
        Los vehículos, proveedores y faenas deben existir previamente en el sistema. Podrás revisar los datos antes de confirmar.
      </Callout>
    </div>
  )
}
