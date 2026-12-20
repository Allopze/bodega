/**
 * Un solo estado por equipo (revisión de Administración 2026-12-19): antes había dos columnas, «Estado
 * operacional» y «Estado» (activo/inactivo), y las pestañas «Activos»/«Inactivos» ya separan la segunda.
 * La columna `isActive` queda como «Estado» y dice el operacional; sólo un equipo inactivo sin baja dice
 * «Inactivo». Se ordena por ese mismo texto.
 */
export const VEHICLE_STATE_ORDER: Record<string, number> = { operativo: 0, mantencion: 1, reparacion: 2, baja: 3 }

export const COLUMNS = [
  { key: "plate", label: "Patente", sortable: true, width: "w-36" },
  { key: "type", label: "Tipo de equipo", sortable: true, width: "min-w-[100px]" },
  { key: "worksiteName", label: "Faena", sortable: true, width: "min-w-[100px]" },
  { key: "responsibleName", label: "Responsable", sortable: true, width: "min-w-[100px]" },
  {
    key: "isActive",
    label: "Estado",
    sortable: true,
    width: "w-36",
    sortValue: (row: { isActive: boolean; operationalStatus: string }) =>
      (row.isActive ? 0 : 10) + (VEHICLE_STATE_ORDER[row.operationalStatus] ?? 9),
  },
  { key: "", label: "", sortable: false, width: "w-14" },
]

export const CONTRACT = {
  name: "Vehículos",
  columns: COLUMNS,
  searchKeys: ["plate", "code", "type", "worksiteName", "responsibleName"],
  hasMobileView: true,
}
