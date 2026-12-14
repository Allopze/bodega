"use client"

/**
 * app/(public)/ppa/offline-saved.tsx
 *
 * Shown after the worker saves a PPA offline.
 * Confirms the data is stored and, by its queue id, tells the worker how THAT
 * PPA is doing (F24): still on its way, arrived (with the link to its result) or
 * rejected by the server (with the reason, so it can be redone).
 */

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { CheckCircle, WifiHigh, Bell, WarningOctagon, Info } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { usePpaOfflineQueue, usePpaQueueItem } from "@/lib/pwa/hooks"
import { requestNotificationPermission, getNotificationPermission, isIosSafari } from "@/lib/pwa/notifications"

interface OfflineSavedMessageProps {
  /**
   * Cuando se pasa (uso inline desde ppa-form.tsx tras un submit offline sin
   * navegar), "Hacer otro PPA" resetea estado local en vez de navegar —
   * router.push seguiría dependiendo de un roundtrip de red que puede no
   * existir aún. Sin este prop (acceso directo a /ppa?saved=offline por link
   * o refresh de página), sí navega vía router.push normalmente.
   */
  onRequestNew?: () => void
  /**
   * Clave del envío en la cola (la `clientSubmissionId` del payload). Sin ella
   * (acceso por `/ppa?saved=offline`) no se sabe cuál fue el PPA de esta
   * persona: la pantalla queda en el aviso general y la cuenta de pendientes.
   */
  submissionId?: string
}

export function OfflineSavedMessage({ onRequestNew, submissionId }: OfflineSavedMessageProps = {}) {
  const router = useRouter()
  const { online, pendingCount, triggerSync, syncing, refreshCount } = usePpaOfflineQueue()
  const { delivery } = usePpaQueueItem(submissionId)
  const inTransit = delivery.state === "pending"
  // El envío lo puede sacar otra instancia de la cola: al cambiar el estado de éste, la cuenta se relee para no contradecirlo.
  React.useEffect(() => { void refreshCount() }, [delivery.state, refreshCount])
  /*
   * `Notification.permission` y el user-agent sólo existen en el navegador. Al
   * leerlos durante el primer render, el HTML del servidor y la hidratación
   * divergían en estructura —el bloque "Activar notificaciones" se renderizaba
   * en el servidor (siempre "default") y desaparecía al hidratar en un equipo
   * que ya había concedido el permiso—, y React descarta el subárbol completo.
   * Se parte del mismo valor que emite el servidor y se corrige tras montar.
   */
  const [notifPermission, setNotifPermission] = React.useState<NotificationPermission>("default")
  const [iosSafari, setIosSafari] = React.useState(false)

  React.useEffect(() => {
    setNotifPermission(getNotificationPermission())
    setIosSafari(isIosSafari())
  }, [])

  return (
    <main className="mx-auto w-full max-w-lg px-4 py-8">
      {delivery.state === "arrived" && (
        <div className="rounded-xl border-2 border-[var(--color-success)] bg-[var(--color-success-tint)] p-6 text-center" role="status" aria-live="polite">
          <CheckCircle size={40} weight="fill" className="mx-auto text-[var(--color-success-ink)]" aria-hidden />
          <p className="mt-3 text-2xl font-semibold tracking-tight text-[var(--color-success-ink)]">Tu PPA llegó</p>
          <p className="mt-2 text-sm font-medium text-[var(--color-success-ink)]">
            Se envió y quedó registrado. Mira el resultado para saber si puedes iniciar el trabajo.
          </p>
          {delivery.token && (
            <Button asChild className="mt-4">
              <Link href={`/ppa/result/${delivery.token}`}>Ver el resultado</Link>
            </Button>
          )}
        </div>
      )}

      {delivery.state === "rejected" && (
        <div className="rounded-xl border-2 border-[var(--color-danger)] bg-[var(--color-danger-tint)] p-6 text-center" role="alert">
          <WarningOctagon size={40} weight="fill" className="mx-auto text-[var(--color-danger-ink)]" aria-hidden />
          <p className="mt-3 text-2xl font-semibold tracking-tight text-[var(--color-danger-ink)]">Tu PPA no llegó</p>
          <p className="mt-2 text-sm font-medium text-[var(--color-danger-ink)]">{delivery.reason}</p>
          <p className="mt-2 text-sm text-[var(--color-danger-ink)]">
            No quedó registrado: vuelve a identificarte y repítelo. Antes de iniciar el trabajo, avisa a tu supervisor.
          </p>
        </div>
      )}

      {delivery.state === "unknown" && (
        <div className="rounded-xl border-2 border-[var(--color-border-strong)] bg-[var(--color-surface-2)] p-6 text-center" role="status" aria-live="polite">
          <Info size={40} weight="fill" className="mx-auto text-[var(--color-text)]" aria-hidden />
          <p className="mt-3 text-2xl font-semibold tracking-tight">Ya no está en este teléfono</p>
          <p className="mt-2 text-sm font-medium">
            No podemos confirmar si tu PPA llegó. Si tienes dudas, repítelo con señal o avisa a tu supervisor.
          </p>
        </div>
      )}

      {inTransit && (
        <div className="rounded-xl border-2 border-[var(--color-warning)] bg-[var(--color-warning-tint)] p-6 text-center" role="status" aria-live="polite">
          <CheckCircle size={40} weight="fill" className="mx-auto text-[var(--color-warning-ink)]" aria-hidden />
          <p className="mt-3 text-2xl font-semibold tracking-tight text-[var(--color-warning-ink)]">
            PPA guardado offline
          </p>
          <p className="mt-2 text-sm font-medium text-[var(--color-warning-ink)]">
            Tu evaluación se ha almacenado en este dispositivo.
            {online
              ? " Se enviará ahora automáticamente."
              : " Se enviará cuando vuelva la conexión a internet."}
          </p>
          {delivery.lastError && (
            <p className="mt-2 text-sm text-[var(--color-warning-ink)]">{delivery.lastError}</p>
          )}
        </div>
      )}

      {pendingCount > 0 && (
        <div className="mt-5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4">
          <div className="flex items-center gap-2 text-sm">
            <WifiHigh size={16} className="shrink-0 text-[var(--color-info)]" />
            <span className="font-medium">
              {pendingCount} PPA{pendingCount > 1 ? "s" : ""} pendiente{pendingCount > 1 ? "s" : ""} de envío
            </span>
          </div>
          {online && (
            <Button
              size="sm"
              variant="secondary"
              className="mt-3 w-full"
              loading={syncing}
            onClick={async () => {
              try {
                const remaining = await triggerSync()
                if (remaining.length === 0) {
                  router.refresh()
                }
              } catch {
                // P2-6: swallow — triggerSync handles errors internally;
                // the user can retry by clicking again.
              }
            }}
            >
              Enviar ahora
            </Button>
          )}
        </div>
      )}

      {inTransit && (
        <div className="mt-5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4">
          <h2 className="mb-2 text-sm font-semibold">¿Qué pasa con mi PPA?</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm text-[var(--color-text-muted)]">
            <li>Los datos están seguros en la memoria de tu navegador.</li>
            <li>Se enviarán al servidor automáticamente cuando vuelva la conexión.</li>
            <li>Podrás ver el resultado una vez sincronizado.</li>
            <li>No cierres esta aplicación hasta que se envíe.</li>
          </ul>
        </div>
      )}

      {inTransit && notifPermission === "default" && (
        <div className="mt-5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4">
          <div className="flex items-center gap-2 text-sm">
            <Bell size={16} className="shrink-0 text-[var(--color-info)]" />
            <span className="flex-1 font-medium">
              Recibe una notificación cuando tu PPA se envíe.
            </span>
          </div>
          {iosSafari && (
            <p className="mt-2 text-xs text-[var(--color-text-muted)]">
              En iPhone/iPad, primero agrega esta app a tu pantalla de inicio desde el botón de compartir.
            </p>
          )}
          <Button
            size="sm"
            variant="secondary"
            className="mt-3 w-full"
            onClick={async () => {
              const perm = await requestNotificationPermission()
              setNotifPermission(perm)
            }}
          >
            Activar notificaciones
          </Button>
        </div>
      )}

      <div className="mt-8 text-center">
        <Button
          variant={delivery.state === "rejected" ? "primary" : "secondary"}
          onClick={onRequestNew ?? (() => router.push("/ppa"))}
        >
          {delivery.state === "rejected" ? "Volver a identificarme" : "Hacer otro PPA"}
        </Button>
      </div>
    </main>
  )
}
