import { z } from "zod"
import { chileHolidays } from "@/lib/prevention/miper/business-days"
import { urbanPoints } from "./urban"
import mop from "./mop.json"

import { operators, tariffUrl, categories } from "./options"
export { operators, tariffUrl, categories } from "./options"
export const accountId = z.string().refine((v) => Object.hasOwn(operators, v))
export const profileSchema = z.object({
  category: z.enum(categories),
  payment: z.enum(["TAG", "Manual"]),
  since: z.iso.date(),
  vehicleId: z.string().min(1),
})
const money = z.number().min(0).max(1000000).nullable()
const label = z.string().trim().min(1).max(150)
const source = z.string().url().startsWith("https://")
const rateSchema = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
    payment: z.enum(["TAG", "Manual", "Ambos"]),
    direction: z.enum(["+", "-", "*"]),
    days: z.array(z.number().int().min(0).max(7)).min(1),
    start: z.number().int().min(0).max(1439),
    end: z.number().int().max(1440),
    amounts: z.array(money).length(categories.length),
    source,
    label,
  })
  .refine((r) => r.from <= r.to && r.start < r.end)
export const catalogSchema = z
  .object({
    holidays: z.array(z.iso.date()),
    calendarYears: z.array(z.number().int()),
    points: z
      .array(
        z
          .object({
            id: label,
            account: accountId,
            name: label,
            aliases: z.array(label),
            forward: label.default("+"),
            reverse: label.default("-"),
            toleranceSeconds: z.number().int().min(0).max(420).default(300),
            source,
            reviewed: z.iso.date().nullable(),
            lat: z.number().min(-57).max(-17).nullable(),
            lon: z.number().min(-76).max(-65).nullable(),
            heading: z.number().min(0).lt(360).nullable(),
            width: z.number().min(5).max(120),
            direction: z.enum(["+", "-", "*"]),
            rates: z.array(rateSchema),
          })
          .refine(
            (p) => !p.reviewed || (p.heading !== null && p.lat !== null && p.lon !== null && p.rates.length > 0),
          ),
      )
      .min(1)
      .max(1000),
  })
  .refine((c) => new Set(c.points.map((p) => p.id)).size === c.points.length)
export type Catalog = z.infer<typeof catalogSchema>
export type Gate = Catalog["points"][number]

const fixed: Record<string, (number | null)[]> = {
  INT_280: [1150, 3900, 3900, 7000, 11650, 12400, 19400, 11650, 11650, null],
  INT_281: [150, 550, 550, 950, 1600, 1750, 2700, 1600, 1600, null],
  INT_252: [800, 2750, 2750, 2750, 9400, 2750, 15700, 9400, 9400, null],
  INT_253: [600, null, null, null, 7850, null, 13100, 7850, 7850, null],
  INT_254: [600, 600, 600, 2300, 7850, 2300, 13100, 7850, 7850, null],
}
export const initialCatalog = catalogSchema.parse({
  holidays: chileHolidays(2026),
  calendarYears: [2026],
  points: [
    ...urbanPoints(tariffUrl),
    ...mop.map(([id, account, name, lat, lon, sense, kind]) => {
      const heading = id === "INT_280" ? 106 : id === "INT_281" ? 110 : null
      const maipo =
        account !== "ruta_maipo_chome"
          ? null
          : String(name).includes("Tocornal")
            ? [62, 207, 310, 372, 372, 662, 662, null, null, null]
            : /Gabriela|Río Maipo/.test(String(name))
              ? [186, 621, 931, 1117, 1117, 1986, 1986, null, null, null]
              : kind === "Lateral"
                ? [300, 900, 1400, 1600, 1600, 2900, 2900, null, null, null]
                : [1100, 3800, 5600, 6900, 6900, 12200, 12200, null, null, null]
      const amounts =
        fixed[String(id)] ??
        maipo ??
        (account === "ruta_sur_chome"
          ? kind === "Lateral"
            ? [300, 800, 1300, 1500, 1500, 2700, 2700, null, null, null]
            : kind === "Troncal"
              ? [1000, 3400, 5100, 6100, 6100, 10800, 10800, null, null, null]
              : null
          : null)
      return {
        id,
        account,
        name,
        lat,
        lon,
        aliases: heading ? ["Plaza de peaje " + name] : [],
        heading,
        // Huinanco tiene una pasada verificada a más de 22,5 m del centro MOP.
        width: id === "INT_280" ? 50 : 45,
        direction: sense === "ambos" ? "*" : "+",
        forward: id === "INT_280" ? "Oriente" : id === "INT_281" ? "Poniente" : sense,
        reverse: id === "INT_280" ? "Poniente" : id === "INT_281" ? "Oriente" : "-",
        // En las 18 pasadas de Puentes Negros del piloto, el TAG precede al GPS 330–370 s.
        toleranceSeconds: id === "INT_281" ? 420 : 300,
        reviewed: heading ? "2026-12-21" : null,
        source: "https://rest-sit.mop.gob.cl/arcgis/rest/services/CCOP/INFRA_DGC/MapServer/3",
        rates: amounts
          ? [
              {
                from: "2026-01-01",
                to: "2026-12-31",
                payment: "Ambos",
                direction: "*",
                days: [0, 1, 2, 3, 4, 5, 6, 7],
                start: 0,
                end: 1440,
                amounts,
                source: tariffUrl(String(account)),
                label: "Fija",
              },
            ]
          : [],
      }
    }),
    ...[
      [
        "COIHUE",
        "Coihue",
        -37.55748,
        -72.57996,
        72,
        "https://mapcarta.com/es/N12159040363",
        [400, 1300, 1300, 1300, 3900, 1300, 6500, 1300, 3900, null],
      ],
      [
        "RENAICO",
        "Renaico",
        -37.67467,
        -72.59514,
        356,
        "https://mapcarta.com/es/N12152931945",
        [700, 2250, 2250, 2250, 6800, 2250, 11350, 2250, 6800, null],
      ],
      [
        "SANTA_FE",
        "Santa Fe",
        null,
        null,
        null,
        "https://rutanahuelbuta.cl/ruta/",
        [0, 0, 0, 800, 2450, 800, 4050, 0, 2450, null],
      ],
      [
        "PIND",
        "Puente Industrial",
        null,
        null,
        null,
        "https://www.puenteindustrial.cl/instalacion-izaje-portico-free-flow-puente-industrial/",
        [232, 772, 772, 2316, 2316, 2316, 2316, null, null, 3860],
      ],
    ].map(([id, name, lat, lon, heading, source, amounts]) => {
      const account = id === "PIND" ? "puente_industrial_chome" : "ruta_nahuelbuta_chome"
      return {
        id,
        name,
        lat,
        lon,
        heading,
        source,
        account,
        aliases: [],
        reviewed: heading ? "2026-12-21" : null,
        width: 44,
        direction: "*",
        forward: id === "SANTA_FE" ? "Oriente" : "Norte",
        reverse: id === "SANTA_FE" ? "Poniente" : "Sur",
        rates: [
          {
            from: "2026-01-01",
            to: "2026-12-31",
            source: tariffUrl(account),
            payment: id === "PIND" ? "TAG" : "Ambos",
            days: [0, 1, 2, 3, 4, 5, 6, 7],
            start: 0,
            end: 1440,
            direction: "*",
            amounts,
            label: "Fija",
          },
        ],
      }
    }),
  ],
})
