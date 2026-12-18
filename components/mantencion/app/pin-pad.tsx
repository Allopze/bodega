"use client"

import { useEffect, useRef, useState } from "react"
import { IconBackspace } from "./icons"
import { FieldError } from "./ui"

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const

/**
 * ¿Los puntos muestran un PIN rechazado? Sí desde que llega un error hasta que se teclea de nuevo. `shakes` cuenta los errores
 * nuevos: con él la sacudida se reinicia cuando una segunda falla llega estando la primera todavía a la vista.
 *
 * Un error es «nuevo» si aparece donde no había, o si su texto cambia tras un PIN entregado desde el error anterior («te quedan 2
 * intentos» → «te queda 1», o el aviso de bloqueo). Un texto que cambia sin PIN de por medio no es otra falla: es la cuenta regresiva
 * del bloqueo, que cambia cada segundo. Si un padre repite exactamente el mismo texto sin volver a montar el teclado, la segunda falla
 * no se distingue de la primera y la sacudida no se reinicia.
 */
function useRejected(error: string | null | undefined, attempts: number) {
  const current = error || null
  const [state, setState] = useState({ seen: current, shakes: current ? 1 : 0, typed: false, attemptsAtError: attempts })
  // Derivado durante el render (patrón de la documentación de React para «guardar lo del render anterior»): sin un efecto, el
  // primer fotograma con el error ya trae la clase y el reinicio de la sacudida no llega un fotograma tarde.
  if (state.seen !== current) {
    const isNew = current !== null && (state.seen === null || attempts > state.attemptsAtError)
    setState(isNew
      ? { seen: current, shakes: state.shakes + 1, typed: false, attemptsAtError: attempts }
      : { ...state, seen: current })
  }
  return { rejected: current !== null && !state.typed, shakes: state.shakes, typed: () => setState((value) => (value.typed ? value : { ...value, typed: true })) }
}

/**
 * Teclado de PIN de 4 dígitos con teclas grandes (guantes). Además de tocar, se
 * puede escribir con un teclado físico. Al completar el cuarto dígito avisa y se
 * vacía solo: quien decide si el PIN sirve es la pantalla que lo pidió.
 *
 * Con `error` los puntos se ponen rojos y se sacuden una vez (DESIGN.md § Motion › Entrada rechazada) hasta el siguiente dígito;
 * con movimiento reducido queda sólo el color.
 */
export function PinPad({ onComplete, error, disabled = false }: { onComplete: (pin: string) => void; error?: string | null; disabled?: boolean }) {
  const [digits, setDigits] = useState("")
  // PIN entregados a quien lo pidió: distingue una falla nueva de un texto de error que cambia solo (ver `useRejected`).
  const [attempts, setAttempts] = useState(0)
  const rejection = useRejected(error, attempts)
  const completeRef = useRef(onComplete)
  useEffect(() => { completeRef.current = onComplete })

  // Los actualizadores son puros (sólo calculan el valor siguiente): React puede
  // ejecutarlos dos veces (modo estricto, render concurrente), y un `setTimeout` o un
  // aviso a la pantalla dentro de ellos se dispararía dos veces. Quien avisa del PIN
  // completo es el efecto de abajo, que depende del valor.
  const push = (digit: string) => {
    if (disabled) return
    rejection.typed()
    setDigits((current) => (current.length >= 4 ? current : current + digit))
  }
  // Con el cuarto dígito ya puesto el teclado queda cerrado: el PIN completo se entrega
  // sí o sí, así que borrar en esa fracción de segundo no cambia nada.
  const erase = () => { if (!disabled) setDigits((current) => (current.length >= 4 ? current : current.slice(0, -1))) }

  useEffect(() => {
    if (digits.length !== 4) return
    // Se vacía en el siguiente turno para que el cuarto punto alcance a verse. Si la
    // pantalla se desmonta antes, el temporizador se cancela y no se entrega un PIN a nadie.
    const timer = setTimeout(() => { setDigits(""); setAttempts((count) => count + 1); completeRef.current(digits) }, 120)
    return () => clearTimeout(timer)
  }, [digits])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
      if (/^\d$/.test(event.key)) push(event.key)
      else if (event.key === "Backspace") erase()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  // `push` y `erase` sólo dependen de `disabled`.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled])

  return (
    <div className="pinbox">
      {/* `.b` alterna con cada error nuevo: la misma animación con otro nombre se reinicia sin volver a montar los puntos. */}
      <div className={`pindots${rejection.rejected ? (rejection.shakes % 2 === 0 ? " err b" : " err") : ""}`} role="img" aria-label={`${digits.length} de 4 dígitos escritos`}>
        {[0, 1, 2, 3].map((index) => <span key={index} className={index < digits.length ? "on" : ""} />)}
      </div>
      <FieldError message={error ?? undefined} />
      <div className="pinpad" role="group" aria-label="Teclado numérico">
        {KEYS.map((key) => <button key={key} type="button" onClick={() => push(key)} disabled={disabled}>{key}</button>)}
        <span aria-hidden="true" />
        <button type="button" onClick={() => push("0")} disabled={disabled}>0</button>
        <button type="button" className="fn" onClick={erase} disabled={disabled} aria-label="Borrar"><IconBackspace /></button>
      </div>
    </div>
  )
}
