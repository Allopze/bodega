import "server-only"
import localities from "./chile-localities.json"

/**
 * Comunas que se sugieren al escribir la de una faena. Salen de `chile-localities.json` (la segunda columna de
 * cada localidad) y se calculan sólo en el servidor: el JSON pesa ~300 KB y no debe viajar entero al navegador;
 * al formulario llegan los ~340 nombres.
 */

// GeoNames escribe sin tilde buena parte de los nombres («Aisen», «Chillan», «Rio Bueno»). La persona elige de
// esta lista, así que lo que se sugiere lleva el nombre oficial: si no, la misma comuna acaba guardada de dos maneras.
const OFFICIAL_SPELLING: Record<string, string> = {
  "Aisen": "Aysén",
  "Alhue": "Alhué",
  "Alto Biobio": "Alto Biobío",
  "Chaiten": "Chaitén",
  "Chepica": "Chépica",
  "Chillan": "Chillán",
  "Cochamo": "Cochamó",
  "Colbun": "Colbún",
  "Combarbala": "Combarbalá",
  "Conchali": "Conchalí",
  "Concon": "Concón",
  "Constitucion": "Constitución",
  "Copiapo": "Copiapó",
  "Curacautin": "Curacautín",
  "Curacavi": "Curacaví",
  "Curaco de Velez": "Curaco de Vélez",
  "Curico": "Curicó",
  "Estacion Central": "Estación Central",
  "Futaleufu": "Futaleufú",
  "Hualañe": "Hualañé",
  "Huailaihue": "Hualaihué",
  "La Union": "La Unión",
  "Licanten": "Licantén",
  "Longavi": "Longaví",
  "Los Alamos": "Los Álamos",
  "Los Angeles": "Los Ángeles",
  "Machali": "Machalí",
  "Mafil": "Máfil",
  "Maria Elena": "María Elena",
  "Maria Pinto": "María Pinto",
  "O Higgins": "O'Higgins",
  "Ollague": "Ollagüe",
  "Olmue": "Olmué",
  "Peñalolen": "Peñalolén",
  "Pitrufquen": "Pitrufquén",
  "Puchuncavi": "Puchuncaví",
  "Pucon": "Pucón",
  "Puqueldon": "Puqueldón",
  "Puren": "Purén",
  "Ranquil": "Ránquil",
  "Queilen": "Queilén",
  "Quellon": "Quellón",
  "Quillon": "Quillón",
  "Quilpue": "Quilpué",
  "Requinoa": "Requínoa",
  "Rio Bueno": "Río Bueno",
  "Rio Claro": "Río Claro",
  "Rio Hurtado": "Río Hurtado",
  "Rio Ibañez": "Río Ibáñez",
  "Rio Negro": "Río Negro",
  "Rio Verde": "Río Verde",
  "San Fabian": "San Fabián",
  "San Joaquin": "San Joaquín",
  "San Jose de Maipo": "San José de Maipo",
  "Santa Barbara": "Santa Bárbara",
  "Santa Maria": "Santa María",
  "Tolten": "Toltén",
  "Tome": "Tomé",
  "Traiguen": "Traiguén",
  "Vilcun": "Vilcún",
  "Ñiquen": "Ñiquén",
}

const towns = localities.towns as [string, string, number, number][]

let cached: readonly string[] | null = null

/** Comunas distintas y no vacías del JSON, con su nombre oficial y en orden alfabético del español. */
export function listChileCommunes(): readonly string[] {
  cached ??= [...new Set(towns.flatMap(([, commune]) => (commune ? [OFFICIAL_SPELLING[commune] ?? commune] : [])))]
    .sort((a, b) => a.localeCompare(b, "es"))
  return cached
}
