/**
 * IR-9 (F52): quien entra al expediente como integrante del Comité Paritario no trabaja las etapas 1 a 6 (eso es del
 * equipo investigador y de Prevención): su parte es la reunión post accidente y el seguimiento de las medidas, la
 * etapa 7. Abrir en «el primer paso pendiente» lo dejaba en la declaración de un testigo sin decirle cuál era la suya.
 *
 * Es el rol `cphs` a secas: si además puede clasificar o revisar la calidad (Prevención, Jefatura) el expediente
 * sigue abriendo en el primer paso pendiente, que es lo que esa persona trabaja.
 */
export function isCommitteeMemberView(args: { roles: readonly string[]; canTriage: boolean; canReviewQuality: boolean }): boolean {
  return args.roles.includes("cphs") && !args.canTriage && !args.canReviewQuality
}

/** Dónde se ve lo que le toca decidir al Comité: las filas «Reunión post accidente» de Mis pendientes (`estado=reunion`). */
export const COMMITTEE_PENDING_MEETINGS_HREF = "/pendientes?module=incidentes&estado=reunion"
