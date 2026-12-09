/**
 * Rótulo con que se muestra un paso de aprobación del PDTP.
 *
 * PRG-02 (migración 0417): el paso `legal` pasó de «Aprobación Legal y RRHH» a
 * «Representante legal (Legal y RRHH)». Los programas que ya tenían huella
 * conservan la fila con el rótulo anterior (renombrarla cambiaría lo firmado),
 * así que la pantalla, el RE-36 y el Excel lo muestran por CÓDIGO y no por lo
 * que guarde la fila. Los literales deben coincidir con `LEGAL_STEP_LABEL` y
 * `LEGACY_LEGAL_STEP_LABEL` de `lib/services/pdtp/content-digest.ts` (hay un
 * test); se repiten aquí porque ese módulo toca la base y este lo importan
 * componentes de cliente.
 */
export const DISPLAY_LEGAL_STEP_LABEL = "Representante legal (Legal y RRHH)"
const LEGACY_LABEL = "Aprobación Legal y RRHH"

export function displayApprovalStepLabel(step: { code: string; label: string }): string {
  return step.code === "legal" && step.label === LEGACY_LABEL ? DISPLAY_LEGAL_STEP_LABEL : step.label
}
