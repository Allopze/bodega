import urban from "./urban.json"

// Dos tablas distintas. La ubicación histórica proviene de PuntosPeajes (2017).
// Los valores y franjas se transcriben de los tres pliegos MOP de 2026.
// Ninguna posición antigua queda habilitada por tener una tarifa.
type Row = [string, string, number, number, string, [Array<number | null>, number[][]] | null]
export function urbanPoints(url: (account: string) => string) {
  return Object.entries(urban as unknown as Record<string, Row>).map(
    ([id, [account, name, lat, lon, sense, data]]) => {
      const rates = []
      if (data) {
        const [prices, [a = [], b = [], c = [], d = []]] = data
        const costanera = account === "costanera_norte_chome"
        const norte = account === "vespucio_norte_chome"
        const daily = [
          { days: [1, 2, 3, 4, 5], peak: a, saturated: costanera ? b : d },
          { days: norte ? [6, 7] : [6], peak: costanera ? c : b, saturated: costanera ? d : [] },
          { days: norte ? [0] : [0, 7], peak: costanera ? [] : c, saturated: [] },
        ]
        for (const { days, peak, saturated } of daily) {
          const edges = [...new Set([0, ...peak, ...saturated, 1440])].sort((x, y) => x - y)
          for (const [index, start] of edges.slice(0, -1).entries()) {
            const inBand = (band: number[]) =>
              band.some((x, i) => i % 2 === 0 && start >= x && start < band[i + 1]!)
            const tier = inBand(saturated) ? 2 : inBand(peak) ? 1 : 0
            const light = prices[tier],
              heavy = prices[tier + 3]
            rates.push({
              days,
              start,
              end: edges[index + 1],
              label: ["Fuera de punta", "Punta", "Saturación"][tier],
              from: "2026-01-01",
              to: "2026-12-31",
              source: url(account),
              payment: "TAG",
              direction: "*",
              amounts: [
                light,
                light,
                costanera ? light : null,
                heavy,
                heavy,
                heavy,
                heavy,
                null,
                null,
                prices[tier + 6],
              ],
            })
          }
        }
      }
      return {
        id,
        account,
        name,
        lat,
        lon,
        source: "https://rest-sit.mop.gob.cl/arcgis/rest/services/CCOP/PuntosPeajes/MapServer/0",
        reviewed: null,
        aliases: [],
        direction: "+",
        forward: sense,
        heading: null,
        width: 15,
        rates,
      }
    },
  )
}
