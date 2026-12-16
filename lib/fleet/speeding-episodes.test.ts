import { describe, expect, it } from "vitest"
import {
  SPEEDING_EPISODE_GAP_MINUTES,
  groupSpeedingAlertsIntoEpisodes,
} from "./speeding-episodes"

const alert = (
  vehicleId: string,
  occurredAt: string,
  speedKph: number | null,
  extra: { tag?: string } = {},
): { vehicleId: string; occurredAt: string; speedKph: number | null; tag?: string } => ({
  vehicleId,
  occurredAt,
  speedKph,
  ...extra,
})

const at = (minute: number) =>
  new Date(Date.parse("2026-12-15T10:00:00.000Z") + minute * 60_000).toISOString()

describe("groupSpeedingAlertsIntoEpisodes", () => {
  it("expone el hueco por defecto y no inventa episodios sin alertas", () => {
    expect(SPEEDING_EPISODE_GAP_MINUTES).toBe(5)
    expect(groupSpeedingAlertsIntoEpisodes([])).toEqual([])
  })

  it("agrupa alertas del mismo vehículo dentro de 5 minutos y separa el resto", () => {
    const alerts = [
      alert("v1", at(0), 60),
      alert("v1", at(2), 80),
      alert("v1", at(4), 70),
      alert("v1", at(10), 90),
    ]
    const episodes = groupSpeedingAlertsIntoEpisodes(alerts)
    expect(episodes).toHaveLength(2)

    const first = episodes[0]!
    expect(first.vehicleId).toBe("v1")
    expect(first.startedAt).toBe(at(0))
    expect(first.endedAt).toBe(at(4))
    expect(first.durationMinutes).toBe(4)
    expect(first.maxSpeedKph).toBe(80)
    expect(first.alertCount).toBe(3)
    expect(first.first.occurredAt).toBe(at(0))
    expect(first.last.occurredAt).toBe(at(4))
    expect(first.peak.occurredAt).toBe(at(2))

    const second = episodes[1]!
    expect(second.startedAt).toBe(at(10))
    expect(second.endedAt).toBe(at(10))
    expect(second.durationMinutes).toBe(0)
    expect(second.maxSpeedKph).toBe(90)
    expect(second.alertCount).toBe(1)
  })

  it("considera el hueco de exactamente 5 minutos parte del mismo episodio", () => {
    const episodes = groupSpeedingAlertsIntoEpisodes([
      alert("v1", at(0), 60),
      alert("v1", at(5), 70),
    ])
    expect(episodes).toHaveLength(1)
    expect(episodes[0]!.durationMinutes).toBe(5)
    expect(episodes[0]!.alertCount).toBe(2)
  })

  it("no mezcla vehículos y ordena los episodios por su inicio", () => {
    const episodes = groupSpeedingAlertsIntoEpisodes([
      alert("v2", at(1), 50),
      alert("v1", at(0), 60),
      alert("v1", at(6), 70),
    ])
    expect(episodes.map((episode) => [episode.vehicleId, episode.startedAt])).toEqual([
      ["v1", at(0)],
      ["v2", at(1)],
      ["v1", at(6)],
    ])
  })

  it("mantiene juntas las alertas repetidas en el mismo instante", () => {
    const episodes = groupSpeedingAlertsIntoEpisodes([
      alert("v1", at(0), 70, { tag: "primera" }),
      alert("v1", at(0), 70, { tag: "segunda" }),
    ])
    expect(episodes).toHaveLength(1)
    expect(episodes[0]!.alertCount).toBe(2)
    expect(episodes[0]!.durationMinutes).toBe(0)
    expect(episodes[0]!.maxSpeedKph).toBe(70)
    expect(episodes[0]!.peak.tag).toBe("primera")
  })

  it("conserva el punto de velocidad máxima y tolera velocidades ausentes", () => {
    const mixed = groupSpeedingAlertsIntoEpisodes([
      alert("v1", at(0), null, { tag: "sin-dato" }),
      alert("v1", at(1), 65, { tag: "pico" }),
      alert("v1", at(2), null, { tag: "cola" }),
    ])
    expect(mixed).toHaveLength(1)
    expect(mixed[0]!.maxSpeedKph).toBe(65)
    expect(mixed[0]!.peak.tag).toBe("pico")

    const missing = groupSpeedingAlertsIntoEpisodes([
      alert("v1", at(0), null, { tag: "primera" }),
      alert("v1", at(1), null, { tag: "segunda" }),
    ])
    expect(missing[0]!.maxSpeedKph).toBeNull()
    expect(missing[0]!.peak.tag).toBe("primera")
  })

  it("acepta un hueco personalizado y descarta marcas de tiempo inválidas", () => {
    const episodes = groupSpeedingAlertsIntoEpisodes(
      [
        alert("v1", at(0), 60),
        alert("v1", "fecha-invalida", 90),
        alert("v1", at(1.5), 65),
        alert("v1", at(2.5), 66),
      ],
      { maxGapMinutes: 1 },
    )
    expect(episodes).toHaveLength(2)
    expect(episodes[0]!.alertCount).toBe(1)
    expect(episodes[0]!.maxSpeedKph).toBe(60)
    expect(episodes[1]!.alertCount).toBe(2)
    expect(episodes[1]!.maxSpeedKph).toBe(66)
  })
})
