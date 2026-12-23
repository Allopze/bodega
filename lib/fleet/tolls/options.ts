export const operators: Record<string, [string, string]> = {
  valles_biobio_chome: ["Valles del Biobío", "01/CONCE-CABRERO"],
  ruta_nahuelbuta_chome: ["Ruta Nahuelbuta", "01/NAHUELBUTA"],
  costa_arauco_chome: ["Costa Arauco", "01/RUTA-160"],
  puente_industrial_chome: ["Puente Industrial", "01/PUENTE-INDUSTRIAL-1"],
  ruta_maipo_chome: ["Ruta del Maipo", "04/SANTIAGO-TALCA"],
  ruta_sur_chome: ["Ruta Sur", "01/CHILLAN-COLLIPULLI"],
  costanera_norte_chome: ["Costanera Norte", "07/COSTANERA-NORTE"],
  vespucio_sur_chome: ["Vespucio Sur", "01/VESPUCIO-SUR"],
  vespucio_norte_chome: ["Vespucio Norte", "01/VESPUCIO-NORTE"],
  // Sólo cobros: sus pórticos todavía no están en el catálogo, así que no genera estimación GPS.
  survias_chome: ["Survías", "01/TALCA-CHILLAN"],
}
export const tariffUrl = (account: string) =>
  "https://concesiones.mop.gob.cl/uploads/sites/4/2026/" + operators[account]![1] + ".pdf"
export const categories = [
  "Moto",
  "Liviano",
  "Liviano con remolque",
  "Bus 2 ejes",
  "Camión 2 ejes",
  "Bus más de 2 ejes",
  "Camión más de 2 ejes",
  "Camioneta doble rueda",
  "Maquinaria",
  "Camión con remolque",
] as const

/** Coberturas de una consulta que no vienen del lote: el portal no dejó entrar, o sólo se probó el ingreso y funcionó. */
export const NO_LOGIN = "sin_ingreso"
export const LOGIN_ONLY = "solo_ingreso"
