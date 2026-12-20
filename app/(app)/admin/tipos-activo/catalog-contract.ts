export const COLUMNS = [
  { key: "name", label: "Nombre", sortable: true },
  { key: "codePrefix", label: "Prefijo", sortable: true, width: "w-24" },
  { key: "category", label: "Categoría", sortable: true, width: "w-40" },
  { key: "hasSpecs", label: "Especificaciones", sortable: true, width: "w-36" },
  { key: "assetCount", label: "Activos", sortable: true, width: "w-24" },
  { key: "isActive", label: "Estado", sortable: true, width: "w-28" },
  { key: "", label: "", sortable: false, width: "w-24" },
]

export const CONTRACT = {
  name: "Tipos de activo TI",
  columns: COLUMNS,
  searchKeys: ["name", "codePrefix"],
  hasMobileView: true,
}
