"use client"

import * as React from "react"
import { Copy, WhatsappLogo } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { PublicFormQrDialog, type PublicFormQrOption } from "@/components/public-access/public-form-qr-dialog"
import { toast } from "@/lib/toast"

/**
 * F20: el supervisor entrega el enlace de acuse en dos toques —copiar o
 * mandarlo por WhatsApp— o lo muestra como QR para que el trabajador lo
 * escanee. El origen sale del navegador: es la dirección que alcanza el teléfono.
 */
export function AckLinkActions({ path, workerName, permitCode }: { path: string; workerName: string; permitCode: string }) {
  const [origin, setOrigin] = React.useState("")
  React.useEffect(() => { setOrigin(window.location.origin) }, [])
  const url = origin ? `${origin}${path}` : ""

  const options = React.useMemo<PublicFormQrOption[]>(() => url
    ? [{ id: "acuse", label: workerName, url, pdfTitle: `Acuse del permiso ${permitCode}`, pdfFileName: `acuse-${permitCode}-qr.pdf` }]
    : [], [url, workerName, permitCode])

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      toast.success("Enlace copiado")
    } catch {
      toast.error("No se pudo copiar el enlace")
    }
  }
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(`Permiso ${permitCode}: lee el AST y confirma aquí, ${workerName}: ${url}`)}`

  return (
    <div className="mt-1 flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="secondary" className="min-h-11 sm:min-h-0" disabled={!url} onClick={copy}>
        <Copy size={15} />Copiar enlace
      </Button>
      <Button asChild size="sm" variant="secondary" className="min-h-11 sm:min-h-0">
        <a href={url ? whatsapp : undefined} target="_blank" rel="noreferrer" aria-disabled={!url}>
          <WhatsappLogo size={15} />WhatsApp
        </a>
      </Button>
      <PublicFormQrDialog
        title={`Acuse de ${workerName}`}
        description="El trabajador escanea este código con su teléfono, lee el AST y confirma."
        selectorLabel="Trabajador"
        options={options}
        selectedOptionId="acuse"
        onSelectedOptionChange={() => {}}
        pdfSubtitle="Escanea, lee el AST y confirma"
        triggerLabel="Mostrar QR"
        qrAlt={() => `Código QR del acuse de ${workerName}`}
        hideSelector
      />
    </div>
  )
}
