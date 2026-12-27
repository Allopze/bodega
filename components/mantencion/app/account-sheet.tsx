"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { checkPin, setActiveAccount } from "@/lib/mantencion/client/accounts"
import { releaseMantPush } from "@/lib/mantencion/client/push"
import { queueStats } from "@/lib/mantencion/client/queue"
import type { DeviceAccount } from "@/lib/mantencion/client/types"
import { plural } from "@/lib/mantencion/format"
import { useAppData } from "./app-context"
import { Sheet } from "./dialog"
import { PinPad } from "./pin-pad"
import { PushOptIn } from "./push-opt-in"
import { initials } from "./ui"

/**
 * «Cambiar de cuenta»: lista las cuentas que ya entraron en este equipo y exige
 * el PIN de la elegida (con o sin señal, D7). «Entrar con otra cuenta» pasa por
 * el login normal de la plataforma y agrega a alguien nuevo.
 */
/** «0:25»: el tiempo que queda de un bloqueo de PIN. */
export function countdownText(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
}

export function AccountSheet({ onClose, onSwitched, onOtherAccount, onForgotPin }: {
  onClose: () => void
  onSwitched: (account: DeviceAccount) => void
  onOtherAccount: () => void
  onForgotPin: (account: DeviceAccount) => void
}) {
  const { account, accounts, queue, online, now, myHrUserId } = useAppData()
  const [picked, setPicked] = useState<DeviceAccount | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  /** Hasta cuándo está bloqueado el PIN de la cuenta elegida; el teclado se apaga hasta entonces (UI-APP-19). */
  const [lockedUntil, setLockedUntil] = useState<number | null>(null)
  const [clock, setClock] = useState(() => Date.now())
  const remaining = lockedUntil === null ? 0 : Math.max(0, lockedUntil - clock)
  const locked = remaining > 0
  const others = accounts.filter((entry) => entry.userId !== account.userId)

  // Cuenta regresiva de un segundo mientras dura el bloqueo; al vencer, el teclado vuelve a estar disponible.
  useEffect(() => {
    if (lockedUntil === null) return
    const timer = setInterval(() => {
      const at = Date.now()
      setClock(at)
      if (at >= lockedUntil) { setLockedUntil(null); setError(null) }
    }, 1000)
    return () => clearInterval(timer)
  }, [lockedUntil])

  const verify = async (pin: string) => {
    if (!picked) return
    setChecking(true)
    try {
      const result = await checkPin(picked.userId, pin)
      if (result.ok) {
        // Los avisos al teléfono eran de quien se va: no deben seguir sonando para quien entra (mejor esfuerzo, sin esperar).
        void releaseMantPush(account.userId)
        await setActiveAccount(picked.userId)
        onSwitched(picked)
        return
      }
      if (result.locked) {
        setClock(Date.now())
        setLockedUntil(result.until)
        setError(null)
      } else {
        setError(result.attemptsLeft > 0 ? `PIN incorrecto. Te ${result.attemptsLeft === 1 ? "queda 1 intento" : `quedan ${result.attemptsLeft} intentos`}.` : "Esta cuenta no tiene PIN en este teléfono. Entra con su contraseña.")
      }
    } finally {
      setChecking(false)
    }
  }

  if (picked) {
    const lockText = locked ? `Bloqueado. Podrás intentar de nuevo en ${countdownText(remaining)}.` : null
    return (
      <Sheet title={`PIN de ${picked.name}`} onClose={onClose}>
        <p className="hint" style={{ margin: 0 }}>Escribe los 4 números de tu PIN para registrar como {picked.name}.</p>
        <PinPad onComplete={(pin) => { void verify(pin) }} error={lockText ?? error} disabled={checking || locked} />
        <div className="banner-actions" style={{ marginTop: 0 }}>
          <button type="button" className="btns" onClick={() => { setPicked(null); setError(null); setLockedUntil(null) }}>Elegir otra cuenta</button>
          <button type="button" className="lnk" onClick={() => onForgotPin(picked)} disabled={!online} title={online ? undefined : "Necesitas señal para entrar con tu contraseña."}>Olvidé mi PIN</button>
        </div>
        {/* Lo que pasa al tocar «Olvidé mi PIN» se dice antes: no se pide nada más que la contraseña (UI-APP-20). */}
        <p className="hint" style={{ margin: 0 }}>Para crear un PIN nuevo entras otra vez con tu correo y contraseña.</p>
        {!online ? <p className="hint" style={{ margin: 0 }}>Para cambiar el PIN necesitas señal: se hace entrando con tu contraseña.</p> : null}
      </Sheet>
    )
  }

  return (
    <Sheet title="Cambiar de cuenta" onClose={onClose}>
      <p className="hint" style={{ margin: 0 }}>
        Estás registrando como <strong style={{ color: "var(--ink)" }}>{account.name}</strong>. Elige quién sigue: te pedimos su PIN.
      </p>
      {others.length > 0 ? (
        <div className="list" style={{ gap: 6 }}>
          {others.map((entry) => {
            const pending = queueStats(queue, entry.userId, now).pending
            return (
              <button key={entry.userId} type="button" className="eqrow" style={{ minHeight: 56 }} onClick={() => { setPicked(entry); setError(null); setLockedUntil(null) }}>
                <span className="avatar" aria-hidden="true">{initials(entry.name)}</span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: 16, fontWeight: 600 }}>{entry.name}</span>
                  {pending > 0 ? <span className="hint" style={{ display: "block", margin: 0 }}>{plural(pending, "registro por enviar", "registros por enviar")}</span> : null}
                </span>
              </button>
            )
          })}
        </div>
      ) : (
        <p className="empty">Todavía no entró nadie más en este teléfono. Con «Entrar con otra cuenta» puedes agregar a otro mecánico.</p>
      )}
      <button type="button" className="btns wide" onClick={onOtherAccount}>Entrar con otra cuenta</button>
      <p className="hint" style={{ margin: 0 }}>Entras con tu correo y contraseña, y agregas a otra persona a este teléfono.</p>
      {/* Sólo a quien abrió la sesión: a otra cuenta del teléfono `/mi` le mostraría el saldo y los datos de esa persona. */}
      {online && myHrUserId === account.userId ? (
        <Link className="btns wide" href="/mi" prefetch={false} style={{ color: "inherit", textDecoration: "none" }}>Mis vacaciones y permisos</Link>
      ) : null}
      {/* M10: el mecánico entra directo a esta app; si necesita la plataforma (pantalla de escritorio), la abre desde aquí. Sin precarga: no se gastan datos del teléfono en una pantalla que quizá nunca abra. */}
      {online ? (
        <Link className="btns wide" href="/dashboard" prefetch={false} style={{ color: "inherit", textDecoration: "none" }}>Ir a la plataforma</Link>
      ) : (
        <p className="hint" style={{ margin: 0 }}>Para ir a la plataforma necesitas señal.</p>
      )}
      <PushOptIn />
      <button type="button" className="btns wide" onClick={onClose}>Cancelar</button>
    </Sheet>
  )
}
