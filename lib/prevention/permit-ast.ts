import { createHash } from "node:crypto"

/**
 * AST de un permiso tal como lo ven y lo acusan los dos canales de acuse (con
 * cuenta y por enlace). Archivo propio y no `permits.ts`: ese lo importan
 * componentes de cliente y `node:crypto` no puede ir en su bundle.
 */
export interface PermitAstSource {
  steps: readonly { stepOrder: number; hazards: unknown; controls: unknown }[]
  controls: readonly { description: string }[]
}

/** `jsonb` leído sin confiar en su forma: sólo textos no vacíos. */
function readTexts(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => typeof item === "string" && item.trim() ? [item.trim()] : [])
}

function unique(items: string[]) {
  return [...new Set(items)]
}

/** Peligros y controles completos del AST, sin repetidos y en orden de paso. */
export function permitAstLists(source: PermitAstSource) {
  const steps = [...source.steps].sort((a, b) => a.stepOrder - b.stepOrder)
  return {
    hazards: unique(steps.flatMap((step) => readTexts(step.hazards))),
    controls: unique([
      ...steps.flatMap((step) => readTexts(step.controls)),
      ...source.controls.map((control) => control.description.trim()).filter(Boolean),
    ]),
  }
}

/** Lo que se muestra antes del botón: pocos, para que se lea en el teléfono. */
export const AST_ACK_PREVIEW_MAX = 5

export function permitAstPreview(source: PermitAstSource) {
  const { hazards, controls } = permitAstLists(source)
  return {
    hazards: hazards.slice(0, AST_ACK_PREVIEW_MAX),
    controls: controls.slice(0, AST_ACK_PREVIEW_MAX),
    hiddenHazards: Math.max(0, hazards.length - AST_ACK_PREVIEW_MAX),
    hiddenControls: Math.max(0, controls.length - AST_ACK_PREVIEW_MAX),
  }
}

/** sha256 del AST completo: ata el acuse a lo que el trabajador leyó. */
export function permitAstDigest(source: PermitAstSource): string {
  return createHash("sha256").update(JSON.stringify(permitAstLists(source))).digest("hex")
}
