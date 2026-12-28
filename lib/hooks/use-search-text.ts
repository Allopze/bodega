"use client"

import * as React from "react"
import { useSearchParams } from "next/navigation"
import { lastUrlRequest } from "@/lib/hooks/use-url-navigation"

/** Lo que dice `query` y `before` no. */
function added(query: string, before: string) {
  const known = new URLSearchParams(before)
  return new URLSearchParams(Array.from(new URLSearchParams(query)).filter(([key, value]) => !known.getAll(key).includes(value))).toString()
}

/**
 * El texto de un buscador que se aplica solo: un momento después de dejar de escribir, o apenas se sale de la caja o se pulsa Enter.
 * Se usa así: `const search = useSearchText(getFilter("q"), (text) => setFilter("q", text))` y `<Input {...search} />`.
 *
 * `applied` es lo que ya está filtrando. Si cambia por otro lado —un chip quitado, «Limpiar filtros», volver atrás— la caja lo sigue, pero
 * lo recién escrito y todavía sin aplicar se respeta: antes la llegada de una búsqueda borraba lo tecleado mientras cargaba (y hasta el
 * espacio de «casco blanco», porque lo aplicado va sin espacios al final).
 *
 * Al salir de la caja se aplica sin esperar porque el gesto que sigue suele ser un clic en una fila: la espera vencía después y Next, que
 * descarta la navegación en curso cuando se pide otra, dejaba a la persona en la lista.
 *
 * `delayMs: null` aplica sólo al salir de la caja o con Enter: para lo que se compara exacto (una patente), que a medio escribir no
 * encuentra nada.
 */
export function useSearchText(applied: string, apply: (text: string) => void, delayMs: number | null = 350) {
  // Lo que filtra o está por filtrar: desde que se pide una búsqueda es la pedida, y si otra navegación la reemplaza vuelve a lo aplicado.
  const [current, setCurrent] = React.useOptimistic(applied)
  const [text, setText] = React.useState(applied)
  const [seen, setSeen] = React.useState({ applied, current: applied })
  const address = useSearchParams().toString()
  // La última búsqueda pedida: desde qué dirección y qué le agregaba.
  const [asked, setAsked] = React.useState({ address, change: "" })
  // Durante el render y no en un efecto: React repite el componente antes de pintar y el valor viejo no alcanza a verse.
  if (seen.current !== current || seen.applied !== applied) {
    setSeen({ applied, current })
    // Llegó otra página sin la búsqueda: la descartó un enlace (ordenar, pasar de página), que partió de lo que se veía. Lo escrito queda
    // en la caja y se vuelve a pedir. En cambio, la caja sigue a la página si el navegador ya estaba en ella antes de pintarla («Atrás»), si
    // no agrega nada («Limpiar filtros», o el servidor no quiso la búsqueda: insistir no terminaría nunca) o si otro control la quitó.
    const discardedByLink = current === applied && applied === seen.applied
      && new URLSearchParams(window.location.search).toString() !== address
      && added(address, asked.address) !== "" && added(asked.change, lastUrlRequest()) === ""
    if (current !== seen.current && text.trim() === seen.current.trim() && !discardedByLink) setText(current)
  }

  const next = text.trim()
  const isApplied = next === current.trim()
  const submit = () => {
    React.startTransition(() => {
      setCurrent(next)
      apply(next)
    })
    setAsked({ address, change: added(lastUrlRequest(), address) })
  }
  const submitLate = React.useEffectEvent(submit)

  React.useEffect(() => {
    if (isApplied || delayMs === null) return
    const timer = window.setTimeout(() => submitLate(), delayMs)
    return () => window.clearTimeout(timer)
  }, [next, isApplied, delayMs])

  return {
    value: text,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => setText(event.target.value),
    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => { if (event.key === "Enter" && !isApplied) submit() },
    onBlur: () => { if (!isApplied) submit() },
  }
}
