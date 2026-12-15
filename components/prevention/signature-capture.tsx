"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { SignaturePad } from "@/components/ui/signature-pad"
import { EvidenceField } from "@/components/prevention/evidence-field"
import {
  MIN_SIGNER_NAME_LENGTH,
  SIGNATURE_METHOD_LABELS,
  SIGNATURE_PRESENCE_NOTICE,
  type SignatureCaptureInput,
  type SignatureMethod,
} from "@/lib/prevention/signatures"

/**
 * Captura de una firma de Prevención (plan normativo, Tanda 1).
 *
 * Tres maneras, en este orden:
 * 1. **En pantalla** (por defecto): la persona firma en el equipo de quien
 *    registra y se pulsa «Guardar firma», que sube el PNG.
 * 2. **En papel**: se sube el escaneo o la foto del impreso firmado.
 * 3. **No pudo firmar**: se escribe el motivo; el documento queda con la firma
 *    pendiente y se ve como pendiente.
 *
 * Funciona dentro de un `<form action>`: deja campos ocultos
 * `<name>.method`, `<name>.signerName`, `<name>.imagePath`, … que el servidor
 * lee con `readSignatureFromForm(formData, name)`. Sin firma completa no manda
 * `method`, y el servidor lo trata como «sin firma». Para un handler imperativo,
 * `onChange` entrega el mismo valor.
 */
export type SignatureCaptureValue = SignatureCaptureInput

interface SignatureCaptureProps {
  /** Prefijo de los campos ocultos (`firmaTrabajador`). */
  name: string
  /** Qué firma se pide, p. ej. «Firma de la persona trabajadora». */
  title: string
  /** Nombre de quien firma, precargado (la persona del registro). */
  defaultSignerName?: string
  /** Si el nombre se puede corregir (no cuando viene del padrón). */
  signerNameEditable?: boolean
  /** Quien registra (sesión): ofrece «Soy yo» para poner su nombre con un toque, sin precargarlo. */
  suggestedSignerName?: string
  /** Ofrecer «No pudo firmar». */
  allowUnable?: boolean
  disabled?: boolean
  /** Endpoint que recibe `file` y devuelve `{ path, checksumSha256 }`. */
  uploadUrl?: string
  /**
   * Mostrar bajo la firma en pantalla el aviso de que no es firma electrónica
   * avanzada. Un formulario con varias firmas lo apaga en cada una y lo muestra
   * una sola vez arriba del bloque.
   */
  showPresenceNotice?: boolean
  onChange?: (value: SignatureCaptureValue | null) => void
  /**
   * El nombre escrito, al montar y en cada cambio. `onChange` entrega `null` tanto si falta el nombre como si falta la firma;
   * quien aloja el captador lo usa para decir cuál de las dos cosas falta.
   */
  onSignerNameChange?: (signerName: string) => void
}

type Saved = { path: string; sha256: string }

/** Espera tras el último trazo antes de subir la firma. */
const AUTOSAVE_DELAY_MS = 600

export function SignatureCapture({
  name,
  title,
  defaultSignerName = "",
  signerNameEditable = true,
  suggestedSignerName = "",
  allowUnable = true,
  disabled = false,
  uploadUrl = "/api/prevencion/firmas",
  showPresenceNotice = true,
  onChange,
  onSignerNameChange,
}: SignatureCaptureProps) {
  const [method, setMethod] = React.useState<SignatureMethod>("pantalla")
  const [signerName, setSignerName] = React.useState(defaultSignerName)
  const [drawn, setDrawn] = React.useState<Blob | null>(null)
  const [saved, setSaved] = React.useState<Saved | null>(null)
  const [paperPath, setPaperPath] = React.useState("")
  const [unableReason, setUnableReason] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const value = React.useMemo<SignatureCaptureValue | null>(() => {
    const signer = signerName.trim()
    if (signer.length < MIN_SIGNER_NAME_LENGTH) return null
    if (method === "pantalla") return saved ? { method, signerName: signer, imagePath: saved.path, imageSha256: saved.sha256 } : null
    if (method === "papel") return paperPath ? { method, signerName: signer, paperEvidencePath: paperPath } : null
    return unableReason.trim().length >= 5 ? { method, signerName: signer, unableReason: unableReason.trim() } : null
  }, [method, paperPath, saved, signerName, unableReason])

  const onChangeRef = React.useRef(onChange)
  React.useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])
  React.useEffect(() => {
    onChangeRef.current?.(value)
  }, [value])
  const onSignerNameChangeRef = React.useRef(onSignerNameChange)
  React.useEffect(() => {
    onSignerNameChangeRef.current = onSignerNameChange
  }, [onSignerNameChange])
  React.useEffect(() => {
    onSignerNameChangeRef.current?.(signerName)
  }, [signerName])

  // Último trazo y último trazo que falló al subirse: el guardado automático no reintenta en bucle.
  const drawnRef = React.useRef<Blob | null>(null)
  const failedRef = React.useRef<Blob | null>(null)
  React.useEffect(() => {
    drawnRef.current = drawn
  }, [drawn])

  const saveDrawing = React.useCallback(async (blob: Blob) => {
    setSaving(true)
    setError(null)
    try {
      const body = new FormData()
      body.set("file", new File([blob], "firma.png", { type: "image/png" }))
      const response = await fetch(uploadUrl, { method: "POST", body })
      const json = await response.json().catch(() => ({}))
      if (!response.ok || typeof json.path !== "string" || typeof json.checksumSha256 !== "string") {
        failedRef.current = blob
        setError(typeof json.error === "string" ? json.error : "No se pudo guardar la firma. Pulsa «Guardar firma» para reintentar.")
        return
      }
      // Si mientras subía se limpió o se siguió trazando, ese archivo ya no es la firma vigente.
      if (drawnRef.current !== blob) return
      setSaved({ path: json.path, sha256: json.checksumSha256 })
    } catch {
      failedRef.current = blob
      setError("No se pudo guardar la firma: revisa la conexión y pulsa «Guardar firma» para reintentar.")
    } finally {
      setSaving(false)
    }
  }, [uploadUrl])

  // La firma dibujada se guarda sola al terminar el trazo: sin «Guardar firma» no se envían
  // los campos ocultos y el formulario se enviaría sin firma.
  React.useEffect(() => {
    if (method !== "pantalla" || !drawn || saved || saving || disabled || failedRef.current === drawn) return
    const timer = window.setTimeout(() => { void saveDrawing(drawn) }, AUTOSAVE_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [drawn, saved, saving, method, disabled, saveDrawing])

  const methods: SignatureMethod[] = allowUnable ? ["pantalla", "papel", "no_pudo_firmar"] : ["pantalla", "papel"]

  return (
    <fieldset className="space-y-3 rounded-md border border-[var(--color-border)] p-3" disabled={disabled}>
      <legend className="px-1 text-sm font-semibold">{title}</legend>

      <SegmentedControl
        ariaLabel={`Cómo firma: ${title}`}
        variant="segmented"
        items={methods.map((option) => ({
          key: option,
          label: SIGNATURE_METHOD_LABELS[option],
          active: method === option,
          onClick: () => { setMethod(option); setError(null) },
        }))}
      />

      <Field label="Nombre de quien firma">
        <Input value={signerName} onChange={(event) => setSignerName(event.target.value)} readOnly={!signerNameEditable} autoComplete="off" />
      </Field>

      {signerNameEditable && suggestedSignerName.trim() && signerName.trim() !== suggestedSignerName.trim() && (
        <Button type="button" size="sm" variant="ghost" className="-mt-2 min-h-11 w-fit sm:min-h-0" onClick={() => setSignerName(suggestedSignerName.trim())}>
          Soy yo ({suggestedSignerName.trim()})
        </Button>
      )}

      {method === "pantalla" && (
        saved ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-[var(--color-success-tint)] px-3 py-2 text-sm text-[var(--color-success-ink)]">
            <span>Firma guardada</span>
            <Button type="button" variant="ghost" size="sm" onClick={() => { setSaved(null); setDrawn(null) }}>Firmar de nuevo</Button>
          </div>
        ) : (
          <div className="space-y-2">
            <SignaturePad label={title} disabled={disabled || saving} onChange={(blob) => { failedRef.current = null; setDrawn(blob) }} />
            <Button type="button" size="sm" onClick={() => { if (drawn) { failedRef.current = null; void saveDrawing(drawn) } }} disabled={!drawn || saving || disabled}>
              {saving ? "Guardando firma…" : "Guardar firma"}
            </Button>
            {drawn && !saving && (
              <p role="status" className="text-xs text-[var(--color-warning-ink)]">
                La firma se guarda sola al dejar de trazar. Espera el aviso «Firma guardada» antes de registrar.
              </p>
            )}
          </div>
        )
      )}

      {method === "papel" && (
        <EvidenceField
          label="Impreso firmado"
          helper="Foto o escaneo legible de la hoja firmada (PDF o imagen)."
          uploadUrl={uploadUrl}
          value={paperPath}
          onChange={setPaperPath}
          disabled={disabled}
        />
      )}

      {method === "no_pudo_firmar" && (
        <Field label="Por qué no pudo firmar" helper="El registro queda con la firma pendiente hasta que firme en pantalla o en papel.">
          <Textarea value={unableReason} onChange={(event) => setUnableReason(event.target.value)} rows={2} />
        </Field>
      )}

      {error && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{error}</p>}
      {showPresenceNotice && method === "pantalla" && (
        <p className="text-xs text-[var(--color-text-subtle)]">{SIGNATURE_PRESENCE_NOTICE}</p>
      )}

      {value && (
        <>
          <input type="hidden" name={`${name}.method`} value={value.method} />
          <input type="hidden" name={`${name}.signerName`} value={value.signerName} />
          {value.method === "pantalla" && (
            <>
              <input type="hidden" name={`${name}.imagePath`} value={value.imagePath} />
              <input type="hidden" name={`${name}.imageSha256`} value={value.imageSha256} />
            </>
          )}
          {value.method === "papel" && <input type="hidden" name={`${name}.paperEvidencePath`} value={value.paperEvidencePath} />}
          {value.method === "no_pudo_firmar" && <input type="hidden" name={`${name}.unableReason`} value={value.unableReason} />}
        </>
      )}
    </fieldset>
  )
}
