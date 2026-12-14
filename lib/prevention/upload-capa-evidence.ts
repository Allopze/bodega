/**
 * Sube el archivo de una evidencia de CAPA (foto o documento) y devuelve la ruta almacenada con su SHA-256:
 * lo que el contrato de evidencia exige para registrarla. Lo comparten la ficha de la CAPA y el panel del
 * PPA detenido (PREV-1), que antes sólo aceptaba enlaces porque no había dónde subir el archivo.
 */
export type CapaEvidenceUpload =
  | { ok: true; path: string; checksumSha256: string }
  | { ok: false; message: string }

export async function uploadCapaEvidence(actionId: string, file: File): Promise<CapaEvidenceUpload> {
  const form = new FormData()
  form.set("actionId", actionId)
  form.set("file", file)
  const response = await fetch("/api/prevencion/capa/evidence", { method: "POST", body: form })
  const uploaded = await response.json().catch(() => null) as { path?: string; checksumSha256?: string; error?: string } | null
  if (!response.ok || !uploaded?.path || !uploaded.checksumSha256) {
    return { ok: false, message: uploaded?.error ?? "No se pudo subir el archivo de evidencia." }
  }
  return { ok: true, path: uploaded.path, checksumSha256: uploaded.checksumSha256 }
}
