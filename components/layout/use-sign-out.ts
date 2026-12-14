"use client"

import * as React from "react"
import { getSession, signOut } from "next-auth/react"
import { clearAllNewNoteDrafts } from "@/components/mantencion/jefatura/notas-pedido/new-note-draft-keys"
import { clearAllInspectionDrafts } from "@/lib/prevention/inspection-draft-storage"
import { clearAllSensitivePurposes } from "@/lib/prevention/sensitive-purpose-storage"
import { clearAllLocalFormDrafts } from "@/lib/pwa/local-form-draft"

/**
 * Vacía lo que el trabajo sin conexión dejó en este equipo: los borradores de
 * Incidentes / RE-20 (reportes por enviar y copia local de los expedientes), la
 * cola antigua de incidentes, PPA e inspecciones. Import dinámico para no cargar
 * IndexedDB ni el árbol de Prevención en el bundle de la barra superior.
 */
async function clearOfflineQueues() {
  try {
    const [{ purgeIncidentOfflineData }, { clearPpaQueue }, { clearInspectionSubmissionQueue }] = await Promise.all([
      import("@/app/(app)/prevencion/incidentes/reportar/offline-incident-queue"),
      import("@/lib/pwa/offline-queue"),
      // Las respuestas de una inspección y los nombres de quienes firman el
      // acta viven en claro en IndexedDB hasta 30 días, en equipos compartidos.
      import("@/app/(app)/prevencion/inspecciones/[runId]/offline-inspection-queue"),
    ])
    await Promise.allSettled([purgeIncidentOfflineData(), clearPpaQueue(), clearInspectionSubmissionQueue()])
  } catch {
    /* no-op: cerrar sesión nunca se bloquea por la limpieza local */
  }
}

/**
 * Quita los avisos al teléfono (web push) de este navegador antes de cerrar la sesión: en un equipo compartido, los de
 * quien se va no deben seguir sonando cuando entre otra persona. Import dinámico (no carga nada del push en la barra
 * superior si nadie los activó) y con tope de tiempo; la baja en el servidor necesita la sesión, así que va ANTES del
 * `signOut`.
 */
async function releasePush() {
  try {
    const { releasePlatformPush } = await import("@/lib/push/platform-release")
    await releasePlatformPush()
  } catch {
    /* no-op: cerrar sesión nunca se bloquea por los avisos */
  }
}

/**
 * Vacía el espejo local de las inspecciones en curso (`localStorage`). Es
 * síncrono, sin dependencias y no lanza, así que va estático y fuera de
 * `clearOfflineQueues`: que un import dinámico de esas colas falle no puede
 * dejar las respuestas de un inspector en un equipo de faena compartido.
 */
function clearLocalInspectionDrafts() {
  try {
    clearAllInspectionDrafts()
  } catch {
    /* no-op: cerrar sesión nunca se bloquea por la limpieza local */
  }
}

/**
 * Vacía el borrador de «Nueva nota de pedido» (`localStorage`, uno por persona): lo escrito a medias en terreno vive en claro y
 * no puede heredarlo quien use el equipo después. Síncrono y sin dependencias (sólo la clave), por la misma razón que las
 * inspecciones: va estático y aparte de las colas.
 */
function clearLocalNewNoteDrafts() {
  try {
    clearAllNewNoteDrafts()
  } catch {
    /* no-op: cerrar sesión nunca se bloquea por la limpieza local */
  }
}

/**
 * Cierre de sesión compartido por la barra superior y el perfil del panel
 * lateral.
 *
 * Dos garantías, aprendidas de sendos fallos reales:
 *
 * 1. **La navegación va en `finally`.** Con `await signOut(...)` suelto,
 *    cualquier fallo de esa llamada dejaba al usuario exactamente donde estaba:
 *    en una pantalla autenticada, después de haber pulsado "Cerrar sesión", sin
 *    ningún aviso de que no había salido.
 *
 * 2. **No se da por hecho que surtió efecto.** La sesión es un JWT en cookie y
 *    `signOut({ redirect: false })` puede resolver sin que la cookie llegue a
 *    invalidarse; entonces `/login` reconoce la sesión viva y devuelve al panel,
 *    de modo que el usuario ve su cuenta abierta tras haber cerrado sesión. Se
 *    confirma contra el servidor y se reintenta una vez antes de salir.
 *
 * Salir siempre hacia `/login` es lo seguro: si pese a todo la cookie sobrevive,
 * la pantalla de acceso lo resolverá; nunca se deja al usuario dentro.
 */
export function useSignOut() {
  const [isSigningOut, setIsSigningOut] = React.useState(false)

  const handleSignOut = React.useCallback(async () => {
    setIsSigningOut(true)
    try {
      // Lo que quedó guardado sin conexión (borradores de incidentes y RE-20,
      // cola antigua de incidentes, PPA, inspecciones y el borrador de nueva
      // nota de pedido) vive en claro en este equipo y no puede sobrevivir al
      // cambio de usuario en un equipo de faena compartido. Lo aún sin enviar
      // se pierde: por eso los avisos de sin conexión piden no cerrar sesión
      // hasta que vuelva la señal. Best-effort: no bloquea el cierre.
      clearLocalInspectionDrafts()
      clearLocalNewNoteDrafts()
      // Borradores genéricos `chome:draft:*` (no lanza; ver `clearAllLocalFormDrafts`).
      clearAllLocalFormDrafts()
      // El último propósito de acceso a datos reservados (precarga del velo del RE-20).
      clearAllSensitivePurposes()
      // En paralelo con las colas: los avisos al teléfono de quien se va se dan de baja con la sesión todavía viva.
      await Promise.all([clearOfflineQueues(), releasePush()])
      await signOut({ redirect: false })
      // Tercera lección (2026-08-06): el middleware re-emite la cookie de
      // sesión (JWT rolling) en CADA respuesta, y las páginas con muchos
      // prefetches en vuelo (el tablero prefetchea todas sus vistas) la
      // RESUCITAN después del signout — el reintento único también perdía esa
      // carrera. Se insiste con un respiro entre intentos hasta que la
      // tormenta de respuestas pase y la sesión esté muerta de verdad;
      // getSession() con sesión ya limpia no re-emite nada.
      for (let attempt = 0; attempt < 5; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 400))
        if (!(await getSession())) break
        await signOut({ redirect: false })
      }
    } finally {
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- al cerrar sesión se recarga entero para no dejar estado del cliente de la sesión anterior
      window.location.href = "/login"
    }
  }, [])

  return { isSigningOut, handleSignOut }
}
