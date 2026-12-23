/**
 * PREV-B02: un caso manual declara que la actividad se hizo, y eso exige un
 * archivo salvo la excepción declarada en la actividad. Los que abren los
 * conectores (`integration`) se respaldan en su registro de origen.
 *
 * La usan `reportPdtpObligation`, que decide, y la pantalla, que lo dice antes
 * de enviar.
 */
export function pdtpObligationRequiresFile(origin: string, manualEvidencePolicy: string | undefined): boolean {
  return origin !== "integration" && manualEvidencePolicy !== "declaration_allowed"
}
