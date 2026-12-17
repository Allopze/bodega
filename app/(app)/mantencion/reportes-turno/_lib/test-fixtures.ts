import { REPORTE_EQUIPOS_FILAS } from "@/lib/sst/definitions/reporte-equipos-sections"
import type { PaperCellRead, PaperMark, PaperReadResult } from "@/lib/services/inspection-forms/paper-read"
import { EMPTY_SUGGESTION } from "@/lib/services/inspection-forms/header-read"
import { EMPTY_DETAIL_SUGGESTION } from "@/lib/services/inspection-forms/detail-read"
import type { IntakePageReview, IntakePageSummary, IntakePerson } from "@/lib/services/prevention-inspections/paper-intake-types"

export const SECTION_VEHICLE_TYPES: Record<string, string[] | null> = {
  estado_camion: null,
  exclusivo_carga: ["cargador", "excavadora", "retroexcavadora", "minicargador"],
  exclusivo_camion: ["camion", "camion_3_4"],
  estado_acoplado: ["camion", "tracto"],
}

export function cell(mark: PaperMark, confidence = 1): PaperCellRead {
  return { mark, confidence }
}

/** Lectura de las 25 filas: `camion`/`acoplado` por índice de fila; el resto en blanco. */
export function readOf(over: { camion?: Record<number, PaperMark>; acoplado?: Record<number, PaperMark>; ink?: Partial<NonNullable<PaperReadResult["ink"]>>; folio?: string | null } = {}): PaperReadResult {
  return {
    readerVersion: "test",
    tableFound: true,
    rows: REPORTE_EQUIPOS_FILAS.map((item, rowIndex) => ({
      rowIndex,
      itemId: item.id,
      camion: cell(over.camion?.[rowIndex] ?? "blank"),
      acoplado: cell(over.acoplado?.[rowIndex] ?? "blank"),
    })),
    ink: {
      observaciones: false,
      solucionado: false,
      controlMantencion: false,
      horometroTermino: true,
      firmas: { entrante: true, saliente: true, supervisor: false },
      ...over.ink,
    },
    folio: over.folio === undefined ? "03101" : over.folio,
    regions: {
      header: { x0: 0, y0: 0, x1: 1, y1: 0.2 },
      table: { x0: 0, y0: 0.2, x1: 1, y1: 0.7 },
      observaciones: { x0: 0, y0: 0.7, x1: 1, y1: 0.85 },
      firmas: { x0: 0, y0: 0.85, x1: 1, y1: 1 },
    },
    warning: null,
  }
}

export function summaryOf(over: Partial<IntakePageSummary> = {}): IntakePageSummary {
  return {
    id: "inspg-1",
    worksiteId: "ws-1",
    worksiteName: "Santa Fe",
    status: "pending",
    sourceFileName: "reportes-14-11-2026.pdf",
    pageNumber: 1,
    suggestedDate: "2026-11-14",
    folio: "03101",
    tableFound: true,
    fallaRows: 0,
    undecidedRows: 3,
    headerRead: "off",
    detailRead: "off",
    autoRegister: { state: "off" },
    uploadedAt: "2026-11-15T12:00:00.000Z",
    uploadedByName: "Supervisor",
    run: null,
    discardedReason: null,
    ...over,
  }
}

/** La lista de personas de la faena (nombres inventados), en orden alfabético como la entrega el servidor. */
export const PEOPLE: IntakePerson[] = [
  { key: "w:ana", name: "Ana Rojas Vidal", hint: "Operadora de maquinaria", inWorksite: true, hasAccount: false, operatesEquipment: true },
  { key: "w:juan", name: "Juan Pérez Soto", hint: "Operador de maquinaria", inWorksite: true, hasAccount: false, operatesEquipment: true },
  { key: "w:luis", name: "Luis Soto Rivas", hint: "Operador de maquinaria", inWorksite: true, hasAccount: false, operatesEquipment: true },
  { key: "u:marta", name: "Marta Díaz Ulloa", hint: "Cuenta de la plataforma", inWorksite: true, hasAccount: true, operatesEquipment: false },
  { key: "w:pedro", name: "Pedro Muñoz Lagos", hint: "Operador de maquinaria · Biodiversa", inWorksite: false, hasAccount: false, operatesEquipment: true },
]

export function reviewOf(over: Partial<IntakePageReview> = {}): IntakePageReview {
  return {
    page: summaryOf(),
    date: "2026-11-14",
    header: { view: "off", suggestion: EMPTY_SUGGESTION, read: null },
    detail: { view: "off", suggestion: EMPTY_DETAIL_SUGGESTION, read: null },
    imageUrl: "/api/prevencion/inspecciones/intake/inspg-1/imagen",
    extraction: readOf(),
    requirements: {
      templateId: "tpl-1",
      versionLabel: "v03",
      requiredItemIds: ["operador_entrante"],
      allowMissingSignatures: true,
      turnoOptions: [{ value: "dia", label: "Día" }, { value: "tarde", label: "Tarde" }, { value: "noche", label: "Noche" }],
      sectionVehicleTypes: SECTION_VEHICLE_TYPES,
    },
    vehicles: [
      { id: "v-1", code: "H-14", plate: "AB1234", type: "camion", plannedRunId: "run-1" },
      { id: "v-2", code: "KPL-133", plate: null, type: "cargador", plannedRunId: null },
    ],
    hints: [{ vehicleId: "v-1", operators: ["Juan Pérez", "Luis Soto"], areas: ["Patio madera"], lastMeter: { value: "134122", date: "2026-11-13" } }],
    people: PEOPLE,
    recentSupervisors: ["Marta Díaz"],
    duplicateOf: null,
    nextPendingPageId: "inspg-2",
    ...over,
  }
}
