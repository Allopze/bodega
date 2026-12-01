"use client"

import { useEffect, useState, useSyncExternalStore } from "react"
import {
  environmentSnapshot, hasDeferredPrompt, installMode, installSnapshot, isInstalledFlag,
  parseEnvironment, promptInstall, readSnooze, subscribeInstall, writeSnooze, type InstallMode,
} from "@/lib/mantencion/client/install"
import { IconInstall, IconShare } from "./icons"

const IOS_STEPS = [
  { key: "share", content: <>Toca <strong>Compartir</strong> <IconShare /> en la barra de Safari.</> },
  { key: "add", content: <>Elige <strong>Agregar a inicio</strong>.</> },
  { key: "confirm", content: <>Toca <strong>Agregar</strong>.</> },
]
const ANDROID_STEPS = [
  { key: "menu", content: <>Abre el menú <strong aria-label="de tres puntos">⋮</strong> del navegador.</> },
  { key: "install", content: <>Toca <strong>Instalar app</strong> o <strong>Agregar a la pantalla principal</strong>.</> },
]

/**
 * Invitación a instalar la app, arriba del login y del inicio, mientras la app
 * se abra en el navegador y no desde la pantalla de inicio. Se calla tres días
 * con «Ahora no». La lógica de cuándo mostrarla vive en `lib/mantencion/client/install.ts`.
 * `variant="inline"` la deja en una línea de cabecera (con su botón al lado).
 */
export function InstallPrompt({ variant = "banner" }: { variant?: "banner" | "inline" }) {
  const snapshot = useSyncExternalStore(subscribeInstall, installSnapshot, () => "server")
  // Plataforma y si ya corre instalada: `navigator` y `matchMedia` no existen en el servidor y
  // leerlos en el render (o en un efecto que luego pinta de nuevo) haría que el HTML del
  // servidor y el de la hidratación difieran. Con `useSyncExternalStore` el servidor y la
  // hidratación entregan «server» y el teléfono entrega su valor real en la misma pasada.
  const environmentText = useSyncExternalStore(subscribeInstall, environmentSnapshot, () => "server")
  const environment = parseEnvironment(environmentText)
  // Hora en que se abrió la pantalla (la regla de «Ahora no» se mide contra ella);
  // 0 mientras no se monta, porque el HTML del servidor no sabe nada del teléfono.
  const [openedAt, setOpenedAt] = useState(0)
  const [snoozedAt, setSnoozedAt] = useState<number | null>(null)
  const [stepsOpen, setStepsOpen] = useState(false)
  useEffect(() => {
    setSnoozedAt(readSnooze())
    setOpenedAt(Date.now())
  }, [])

  // Hasta montar no se sabe si está instalada ni en qué teléfono: el HTML del servidor no la muestra.
  const mode: InstallMode = openedAt === 0 || snapshot === "server" || environment === null
    ? "hidden"
    : installMode({
      standalone: environment.standalone,
      installed: isInstalledFlag(),
      platform: environment.platform,
      hasPrompt: hasDeferredPrompt(),
      snoozedAt,
      now: openedAt,
    })
  if (mode === "hidden") return null

  const later = () => {
    const now = Date.now()
    writeSnooze(now)
    setSnoozedAt(now)
  }
  const laterButton = <button type="button" className="lnk" onClick={later}>Ahora no</button>
  const text = "Instala la app en este teléfono: así funciona sin señal y no se pierden los borradores."
  const steps = mode === "ios" ? IOS_STEPS : ANDROID_STEPS

  // Sin el navegador no hay botón que apretar: los pasos se abren con un enlace, no quedan a la vista de entrada.
  const actions = mode === "prompt" ? (
    <>
      <button type="button" className="btns pri" style={{ minHeight: 52 }} onClick={() => { void promptInstall() }}>
        <IconInstall />Instalar
      </button>
      {laterButton}
    </>
  ) : (
    <>
      <button type="button" className="lnk" aria-expanded={stepsOpen} aria-controls="install-steps" onClick={() => setStepsOpen((open) => !open)}>
        Cómo instalarla
      </button>
      {laterButton}
    </>
  )

  const body = (
    <>
      <div>{text}</div>
      {mode !== "prompt" && stepsOpen ? (
        <ol id="install-steps" className="banner-steps">
          {steps.map((step) => <li key={step.key}>{step.content}</li>)}
        </ol>
      ) : null}
      <div className="banner-actions">{actions}</div>
    </>
  )

  // En la cabecera del inicio (sin la barra de registros que se borran, va el texto con su botón al lado).
  if (variant === "inline") {
    return (
      <section className="install-inline" aria-label="Instala la app en este teléfono">
        {body}
      </section>
    )
  }
  return (
    <section className="banner okb" aria-label="Instala la app en este teléfono" style={{ flexDirection: "column", gap: 0, textAlign: "left" }}>
      {body}
    </section>
  )
}
