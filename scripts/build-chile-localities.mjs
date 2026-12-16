// unzip -p CL.zip CL.txt | node scripts/build-chile-localities.mjs > lib/fleet/chile-localities.json
// Extracto público https://download.geonames.org/export/dump/CL.zip (GeoNames, CC BY 4.0).
import { readFileSync } from "node:fs"

const rows = readFileSync(0, "utf8").trimEnd().split("\n").map(line => line.split("\t"))
const communes = new Map(rows.filter(row => row[7] === "ADM3").map(row => [row[12], row[1].replace(/^Comuna de /, "")]))
const towns = rows.filter(row => /^PPL(A[23]?|C|F|L|X)?$/.test(row[7]))
  .map(row => [row[1], communes.get(row[12]) ?? "", Number(row[4]), Number(row[5])])
  .sort((a, b) => a[2] - b[2] || a[3] - b[3])
console.log('{"source":"GeoNames · https://www.geonames.org/ · https://creativecommons.org/licenses/by/4.0/","towns":[')
console.log(towns.map(row => JSON.stringify(row)).join(",\n"))
console.log("]}")
