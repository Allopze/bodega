/**
 * Nombre del documento de cada serie de folios. El prefijo solo («GDI», «ENT»)
 * no dice qué se numera: la pantalla lo muestra junto al nombre.
 *
 * Las claves son los prefijos de `CODE_SERIES_TABLES` (`lib/code-sequences.ts`).
 * Un prefijo que no esté aquí (una serie nueva) se muestra sin nombre en vez de
 * inventar uno.
 */
export const FOLIO_DOCUMENT_NAMES: Record<string, string> = {
  OC: "Orden de compra",
  SOL: "Solicitud de compra",
  REP: "Solicitud de repuestos",
  SER: "Solicitud de servicio",
  REC: "Recepción de mercadería",
  ENT: "Entrega de bodega",
  GDI: "Guía de despacho interna",
  AJU: "Ajuste de stock",
  DES: "Desecho de stock",
  DEV: "Devolución de stock",
  CON: "Conteo de inventario físico",
  PF: "Propuesta de facturación",
  CTR: "Contrato",
  ACT: "Acta de entrega de equipo de TI",
  INC: "Ticket de TI",
  INSP: "Inspección",
  CAPA: "Acción correctiva o preventiva",
  CPHS: "Reunión del comité paritario",
  RD: "Revisión por la dirección",
  PE: "Plan de emergencia",
  PT: "Permiso de trabajo",
  CGRD: "Reunión del comité de gestión de riesgo de desastres",
  RPT: "Reporte público de incidente",
  CMP: "Campaña de prevención",
  COORD: "Coordinación con externos",
  FISC: "Fiscalización",
  OAL: "Interacción con organismo administrador",
  EXT: "Interacción con externos",
  NP: "Nota de pedido de repuestos",
}

export function folioDocumentName(prefix: string): string | null {
  return FOLIO_DOCUMENT_NAMES[prefix] ?? null
}
