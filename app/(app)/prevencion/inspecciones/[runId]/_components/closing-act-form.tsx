"use client"

import * as React from "react"
import { Field } from "@/components/ui/field"
import { Button } from "@/components/ui/button"
import { SignatureCapture, type SignatureCaptureValue } from "@/components/prevention/signature-capture"
import { SIGNATURE_METHOD_LABELS } from "@/lib/prevention/signatures"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { formatSignatureRole, type ClosingActSpec } from "@/lib/prevention/inspections"
import type { ClosingActInput } from "@/lib/prevention/inspections"
import type { InspectionDraftApi } from "../_hooks/use-inspection-draft"

/**
 * El acta de cierre que declara la plantilla, mientras se edita: resultado,
 * restricciones y nombre de quien firma. Lo escrito vive en el borrador
 * (`updateClosing`), no aquí.
 */
export function ClosingActForm({ closingAct, closing, updateClosing, currentUserName = "" }: {
  closingAct: ClosingActSpec
  closing: InspectionDraftApi["closing"]
  updateClosing: InspectionDraftApi["updateClosing"]
  /** Quien ejecuta: cada ranura de firma le ofrece «Soy yo». */
  currentUserName?: string
}) {
  return (
    // `id`: el resumen del progreso («acta incompleta») salta aquí.
    <section id="acta-cierre" className="scroll-mt-20 space-y-3">
      <h2 className="text-h2">{closingAct.title}</h2>
      <div className="space-y-3 rounded-lg border border-[var(--color-border)] p-4">
        <Field label="Resultado" required>
          <Select value={closing.result || "__unset__"} onValueChange={(value) => updateClosing((c) => ({ ...c, result: value === "__unset__" ? "" : value }))}>
            <SelectTrigger aria-label="Resultado del acta"><SelectValue placeholder="Sin declarar" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__unset__">Sin declarar</SelectItem>
              {closingAct.resultOptions.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        {closingAct.hasRestrictions && (
          <Field label="Restricciones" hint="Opcional.">
            <Textarea
              value={closing.restrictions ?? ""}
              onChange={(event) => updateClosing((c) => ({ ...c, restrictions: event.target.value }))}
              maxLength={3000}
              aria-label="Restricciones del acta"
            />
          </Field>
        )}
        {closing.signatures.length > 0 && (
          <div className="grid gap-3 md:grid-cols-2">
            {closing.signatures.map((signature, index) => (
              <SignatureSlot
                key={signature.role}
                signature={signature}
                optional={closingAct.allowMissingSignatures === true}
                currentUserName={currentUserName}
                onChange={(capture) => updateClosing((c) => ({
                  ...c,
                  signatures: c.signatures.map((item, i) => i === index
                    ? { ...item, name: capture?.signerName ?? "", userId: null, capture }
                    : item),
                }))}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

/**
 * Una firma del acta (CTL-20): se captura con `SignatureCapture` —en pantalla, en
 * papel o «No pudo firmar»— y queda como resumen con «Cambiar firma». Una firma
 * que sólo trae el nombre (acta de antes) se dice como tal y se reemplaza
 * firmando de nuevo. El lienzo avisa «sin firma» al montarse: eso no borra lo ya
 * capturado, sólo «Cambiar firma» lo hace.
 */
function SignatureSlot({ signature, optional, currentUserName, onChange }: {
  signature: ClosingActInput["signatures"][number]
  optional: boolean
  currentUserName: string
  onChange: (capture: SignatureCaptureValue | null) => void
}) {
  const role = formatSignatureRole(signature.role)
  const captured = signature.capture ?? null
  if (captured) {
    return (
      <div className="space-y-2 rounded-md border border-[var(--color-border)] p-3">
        <p className="text-sm font-semibold">Firma: {role}</p>
        <p className="text-sm">
          {captured.signerName} · {SIGNATURE_METHOD_LABELS[captured.method]}
          {captured.method === "no_pudo_firmar" ? `: ${captured.unableReason}` : ""}
        </p>
        <Button type="button" size="sm" variant="ghost" className="min-h-11 sm:min-h-0" onClick={() => onChange(null)}>Cambiar firma</Button>
      </div>
    )
  }
  return (
    <div className="space-y-2">
      {signature.name.trim() && (
        <p className="text-xs text-[var(--color-text-subtle)]">Firma registrada como nombre (anterior): {signature.name}. Firma de nuevo para reemplazarla.</p>
      )}
      <SignatureCapture
        name={`firma-${signature.role}`}
        title={`Firma: ${role}${optional ? " (opcional)" : ""}`}
        suggestedSignerName={currentUserName}
        onChange={(value) => { if (value) onChange(value) }}
      />
      {optional && <p className="text-xs text-[var(--color-text-subtle)]">Déjala sin firmar si el papel no trae esta firma.</p>}
    </div>
  )
}
