export const SPEEDING_EPISODE_GAP_MINUTES = 5

export interface SpeedingAlertPoint {
  vehicleId: string
  occurredAt: string
  speedKph: number | null
}

export interface SpeedingEpisode<T extends SpeedingAlertPoint> {
  vehicleId: string
  startedAt: string
  endedAt: string
  durationMinutes: number
  maxSpeedKph: number | null
  alertCount: number
  first: T
  last: T
  peak: T
}

function finiteSpeed(value: number | null): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

export function groupSpeedingAlertsIntoEpisodes<T extends SpeedingAlertPoint>(
  alerts: readonly T[],
  options: { maxGapMinutes?: number } = {},
): SpeedingEpisode<T>[] {
  const maxGapMs = (options.maxGapMinutes ?? SPEEDING_EPISODE_GAP_MINUTES) * 60_000
  const byVehicle = new Map<string, Array<{ alert: T; time: number }>>()

  for (const alert of alerts) {
    const time = Date.parse(alert.occurredAt)
    if (!Number.isFinite(time)) continue
    const list = byVehicle.get(alert.vehicleId) ?? []
    list.push({ alert, time })
    byVehicle.set(alert.vehicleId, list)
  }

  const episodes: SpeedingEpisode<T>[] = []

  for (const [vehicleId, list] of byVehicle) {
    list.sort((a, b) => a.time - b.time)

    let current: {
      first: T
      last: T
      peak: T
      alertCount: number
      maxSpeed: number | null
      startedTime: number
      endedTime: number
    } | null = null

    const flush = () => {
      if (!current) return
      episodes.push({
        vehicleId,
        startedAt: current.first.occurredAt,
        endedAt: current.last.occurredAt,
        durationMinutes: (current.endedTime - current.startedTime) / 60_000,
        maxSpeedKph: current.maxSpeed,
        alertCount: current.alertCount,
        first: current.first,
        last: current.last,
        peak: current.peak,
      })
      current = null
    }

    for (const { alert, time } of list) {
      const speed = finiteSpeed(alert.speedKph)

      if (current && time - current.endedTime <= maxGapMs) {
        current.last = alert
        current.endedTime = time
        current.alertCount += 1
        if (speed !== null && (current.maxSpeed === null || speed > current.maxSpeed)) {
          current.maxSpeed = speed
          current.peak = alert
        }
        continue
      }

      flush()
      current = {
        first: alert,
        last: alert,
        peak: alert,
        alertCount: 1,
        maxSpeed: speed,
        startedTime: time,
        endedTime: time,
      }
    }

    flush()
  }

  episodes.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))
  return episodes
}
