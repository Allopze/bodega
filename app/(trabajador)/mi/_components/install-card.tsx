"use client"

import * as React from "react"
import { Export } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import {
  environmentSnapshot, hasDeferredPrompt, installMode, installSnapshot, isInstalledFlag, parseEnvironment, promptInstall, readSnooze,
  subscribeInstall, writeSnooze, type InstallMode,
} from "@/lib/pwa/install"
import { MI_BUTTON, MI_PAIR, MiCard } from "./mi-screen"

const SNOOZE_KEY = "mi-install-snoozed-at"

const IOS_STEPS = [
  <>Toca <strong>Compartir</strong> <Export size={18} aria-hidden className="inline align-text-bottom" /> en el navegador.</>,
  <>Elige <strong>Agregar a inicio</strong> y después <strong>Agregar</strong>.</>,
  <>Ábrela desde el ícono <strong>Mi Chome</strong>. La primera vez puede pedirte entrar de nuevo.</>,
]
const ANDROID_STEPS = [
  <>Abre el menú <strong aria-label="de tres puntos">⋮</strong> del navegador.</>,
  <>Toca <strong>Instalar app</strong> o <strong>Agregar a la pantalla principal</strong>.</>,
]

/** Invita a dejar `/mi` en la pantalla de inicio. Sólo en un teléfono, y se calla tres días con «Ahora no». */
export function InstallCard() {
  const snapshot = React.useSyncExternalStore(subscribeInstall, installSnapshot, () => "server")
  const environment = parseEnvironment(React.useSyncExternalStore(subscribeInstall, environmentSnapshot, () => "server"))
  // 0 hasta montar: el HTML del servidor no sabe en qué teléfono está ni si se dijo «Ahora no».
  const [openedAt, setOpenedAt] = React.useState(0)
  const [snoozedAt, setSnoozedAt] = React.useState<number | null>(null)
  React.useEffect(() => {
    setSnoozedAt(readSnooze(SNOOZE_KEY))
    setOpenedAt(Date.now())
  }, [])

  const mode: InstallMode = openedAt === 0 || snapshot === "server" || !environment || environment.platform === "other"
    ? "hidden"
    : installMode({ ...environment, installed: isInstalledFlag(), hasPrompt: hasDeferredPrompt(), snoozedAt, now: openedAt })
  if (mode === "hidden") return null

  const later = () => {
    const now = Date.now()
    writeSnooze(SNOOZE_KEY, now)
    setSnoozedAt(now)
  }
  const laterButton = <Button type="button" variant="secondary" size="lg" className={MI_BUTTON} onClick={later}>Ahora no</Button>

  return (
    <MiCard title="Instala la app en tu teléfono">
      <p className="text-sm text-(--color-text-muted)">Entras desde su ícono y puedes activar los avisos.</p>
      {mode === "prompt" ? (
        <div className={`mt-4 grid gap-2 ${MI_PAIR}`}>
          <Button type="button" size="lg" className={MI_BUTTON} onClick={() => { void promptInstall() }}>Instalar</Button>
          {laterButton}
        </div>
      ) : (
        <>
          <ol className="my-4 flex list-decimal flex-col gap-2 pl-5 text-sm text-(--color-text)">
            {(mode === "ios" ? IOS_STEPS : ANDROID_STEPS).map((step, index) => <li key={index}>{step}</li>)}
          </ol>
          {laterButton}
        </>
      )}
    </MiCard>
  )
}
