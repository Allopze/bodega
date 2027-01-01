/**
 * Los bloques de información que Chome puede mostrarle a un mandante. Cuáles ve cada uno se define en Administración ›
 * Portal de mandantes. Módulo puro: lo usan el servicio, el portal y las pantallas de Chome.
 *
 * Agregar un bloque es ofrecer un dato a otra empresa: nace apagado (no va en `DEFAULT_PORTAL_BLOCKS`) y su servicio
 * devuelve sólo lo que dice `detail`.
 */
export const PORTAL_BLOCKS = [
  "equipos", "documentos", "mantencion", "disponibilidad", "uso",
  "accidentes", "capacitaciones", "inspecciones",
  "dotacion", "licencias", "cursos",
  "informes",
] as const
export type PortalBlock = (typeof PORTAL_BLOCKS)[number]

/** Lo que ve un mandante mientras nadie lo defina: lo que el portal mostraba antes de poder elegirlo. */
export const DEFAULT_PORTAL_BLOCKS: readonly PortalBlock[] = ["equipos", "documentos", "mantencion", "informes"]

interface BlockMeta {
  label: string
  /** Qué ve exactamente, en palabras de quien lo enciende. */
  detail: string
  /** Sin este otro no tiene dónde mostrarse. */
  needs?: PortalBlock
}

export const PORTAL_BLOCK_META: Record<PortalBlock, BlockMeta> = {
  equipos: { label: "Equipos", detail: "Los asignados a sus contratos: código, patente, tipo, marca, año y si están en taller." },
  documentos: { label: "Documentos de los equipos", detail: "Vencimiento del permiso de circulación, la revisión técnica y el SOAP.", needs: "equipos" },
  mantencion: { label: "Mantención preventiva", detail: "Si está al día, cuándo toca la próxima y las últimas hechas.", needs: "equipos" },
  disponibilidad: { label: "Disponibilidad", detail: "Por faena y mes: porcentaje del tiempo operativo y días detenidos." },
  uso: { label: "Uso de los equipos", detail: "Kilómetros y horas de motor de cada equipo en el mes, según su GPS. Los que no tienen GPS salen sin medición." },
  accidentes: { label: "Accidentes y tasas", detail: "Accidentes con tiempo perdido, días perdidos y tasas del año. Sin nombres ni relatos." },
  capacitaciones: { label: "Capacitaciones", detail: "Cuántas sesiones se hicieron en el año y cuántas asistencias sumaron." },
  inspecciones: { label: "Inspecciones", detail: "Cuántas inspecciones de seguridad se hicieron en el año." },
  dotacion: { label: "Dotación", detail: "Cuántas personas de Chome trabajan hoy en la faena. Sin nombres." },
  licencias: { label: "Licencias de conducir", detail: "De quienes conducen u operan: cuántos la tienen al día, por vencer o pendiente. Sin nombres." },
  cursos: { label: "Curso de prevención", detail: "Cuántas personas tienen vigente el curso obligatorio de 8 horas. Sin nombres." },
  informes: { label: "Informes", detail: "Los archivos que Chome le sube." },
}

/** Una pantalla del portal. Existe para un mandante si ve alguno de sus bloques. */
export const PORTAL_SECTIONS = [
  { key: "equipos", href: "/portal", label: "Equipos", group: "Equipos", blocks: ["equipos"] },
  { key: "operacion", href: "/portal/operacion", label: "Disponibilidad y uso", group: "Equipos", blocks: ["disponibilidad", "uso"] },
  { key: "seguridad", href: "/portal/seguridad", label: "Seguridad", group: "Seguridad", blocks: ["accidentes", "capacitaciones", "inspecciones"] },
  { key: "personal", href: "/portal/personal", label: "Personal", group: "Personal de la faena", blocks: ["dotacion", "licencias", "cursos"] },
  { key: "informes", href: "/portal/informes", label: "Informes", group: "Informes", blocks: ["informes"] },
] as const satisfies ReadonlyArray<{ key: string; href: string; label: string; group: string; blocks: readonly PortalBlock[] }>
export type PortalSection = (typeof PORTAL_SECTIONS)[number]
export type PortalSectionKey = PortalSection["key"]

/** Cómo se agrupan al elegirlos. */
export const PORTAL_BLOCK_GROUPS: ReadonlyArray<{ label: string; blocks: readonly PortalBlock[] }> = [
  { label: "Equipos", blocks: ["equipos", "documentos", "mantencion", "disponibilidad", "uso"] },
  { label: "Seguridad", blocks: ["accidentes", "capacitaciones", "inspecciones"] },
  { label: "Personal de la faena", blocks: ["dotacion", "licencias", "cursos"] },
  { label: "Informes", blocks: ["informes"] },
]

/** Se calculan con los equipos asignados a sus contratos. */
const EQUIPMENT_BLOCKS: readonly PortalBlock[] = ["equipos", "disponibilidad", "uso"]
/** Se calculan por faena, no por contrato: en una faena compartida mezclarían a la gente de otro mandante. */
const WORKSITE_BLOCKS: readonly PortalBlock[] = ["accidentes", "capacitaciones", "inspecciones", "dotacion", "licencias", "cursos"]

/** Los conocidos, sin repetir, en orden y sin los que quedaron sin su base. */
export function normalizePortalBlocks(input: readonly string[]): PortalBlock[] {
  const chosen = new Set(input)
  return PORTAL_BLOCKS.filter((block) => {
    const { needs } = PORTAL_BLOCK_META[block]
    return chosen.has(block) && (!needs || chosen.has(needs))
  })
}

export const sectionsFor = (blocks: readonly PortalBlock[]): PortalSection[] =>
  PORTAL_SECTIONS.filter((section) => section.blocks.some((block) => blocks.includes(block)))

export const needsEquipment = (blocks: readonly PortalBlock[]) => blocks.some((block) => EQUIPMENT_BLOCKS.includes(block))
export const usesWorksiteFigures = (blocks: readonly PortalBlock[]) => blocks.some((block) => WORKSITE_BLOCKS.includes(block))
