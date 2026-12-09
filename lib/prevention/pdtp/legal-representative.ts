/**
 * PRG-02 (art. 8 inc. 3 DS 44): el programa preventivo lo aprueba el
 * representante legal. En Chome firma el paso «Legal y RRHH» y declara, al
 * firmar, que actúa como representante legal según poder vigente. La
 * declaración se guarda con la decisión (`pdtp_approval_decisions.acting_as*`).
 */
export const LEGAL_REPRESENTATIVE_ACTING_AS = "representante_legal" as const

export const LEGAL_REPRESENTATIVE_STEP_CODE = "legal"

/** Texto exacto de la casilla; lo que se muestra es lo que se guarda. */
export function legalRepresentativeStatement(companyName?: string | null): string {
  const name = companyName?.trim()
  return `Firmo como representante legal de ${name ? name : "la empresa"} según poder vigente`
}

export type LegalRepresentativeDeclaration = {
  actingAs: typeof LEGAL_REPRESENTATIVE_ACTING_AS
  actingAsStatement: string
}

/** Valida la declaración recibida; el CHECK de la tabla exige ≥ 10 caracteres. */
export function parseLegalRepresentativeDeclaration(input: {
  actingAs?: string | null
  actingAsStatement?: string | null
} | null | undefined): LegalRepresentativeDeclaration | null {
  if (!input || input.actingAs !== LEGAL_REPRESENTATIVE_ACTING_AS) return null
  const statement = input.actingAsStatement?.trim() ?? ""
  if (statement.length < 10 || statement.length > 500) return null
  return { actingAs: LEGAL_REPRESENTATIVE_ACTING_AS, actingAsStatement: statement }
}

/** Fila de aprobación del RE-36 y de su Excel. */
export function legalApprovalRowLabel(name: string): string {
  return `Aprobado por el representante legal: ${name}, Legal y RRHH (según poder vigente)`
}
