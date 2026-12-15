/**
 * IR-9 (F52): quién abre el expediente en la parte del Comité Paritario (la reunión post accidente y el seguimiento, la
 * etapa 7). La regla vive en `lib/` porque también decide qué filas y avisos de incidentes le llegan (F106).
 */
export { isCommitteeMemberView } from "@/lib/prevention/incident-committee-view"

/** Dónde se ve lo que le toca decidir al Comité: las filas «Reunión post accidente» de Mis pendientes (`estado=reunion`). */
export const COMMITTEE_PENDING_MEETINGS_HREF = "/pendientes?module=incidentes&estado=reunion"
