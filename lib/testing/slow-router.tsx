import * as React from "react"
import { act } from "@testing-library/react"

/**
 * Un router con la demora del de verdad, para probar lo que pasa mientras la página nueva no llega: la dirección visible sigue siendo la
 * anterior, y pedir otra descarta la que venía en curso. Con un `replace` de mentira que no hace nada, esos casos no se ven.
 *
 *     vi.mock("next/navigation", async () => (await import("@/lib/testing/slow-router")).slowNavigation)
 *     vi.mock("next/link", async () => ({ default: (await import("@/lib/testing/slow-router")).SlowLink }))   // si hay enlaces
 *     render(<SlowRouter initial="estado=abierta"><Filtros /></SlowRouter>)
 *     await gesture(() => fireEvent.click(…))   // pide una dirección; `requests` la registra
 *     await pageArrives()                       // recién ahora `useSearchParams` la entrega
 */
interface Request { href: string; mode: "push" | "replace" }

const PATHNAME = "/lista"
const SearchParams = React.createContext(new URLSearchParams())

/** Lo que se le pidió al router, en orden. */
export const requests: Request[] = []
let setPage: ((page: Promise<string>) => void) | null = null
let deliver: ((address?: string) => void) | null = null

function go(href: string, mode: Request["mode"]) {
  requests.push({ href, mode })
  const page = new Promise<string>((resolve) => { deliver = (address = href) => resolve(address.split("?")[1] ?? "") })
  React.startTransition(() => setPage?.(page))
}

/** El que entrega `useRouter`. Desde la acción simulada de un formulario sirve para revalidar: la página de fondo se vuelve a pedir. */
export const router = {
  replace: (href: string) => go(href, "replace"),
  push: (href: string) => go(href, "push"),
  refresh: () => {},
}

export const slowNavigation = {
  usePathname: () => PATHNAME,
  useSearchParams: () => React.useContext(SearchParams),
  useRouter: () => router,
}

/** `next/link` con un clic normal: pregunta a `onNavigate` y, si no lo impide, pide la dirección. */
export function SlowLink({ href, replace, scroll: _scroll, prefetch: _prefetch, onNavigate, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string
  replace?: boolean
  scroll?: boolean
  prefetch?: boolean
  onNavigate?: (event: { preventDefault: () => void }) => void
}) {
  return (
    <a
      {...rest}
      href={href}
      onClick={(event) => {
        event.preventDefault()
        let prevented = false
        onNavigate?.({ preventDefault: () => { prevented = true } })
        if (!prevented) go(href, replace ? "replace" : "push")
      }}
    />
  )
}

function Page({ initial, children }: { initial: string; children: React.ReactNode }) {
  const [page, set] = React.useState<string | Promise<string>>(initial)
  const query = typeof page === "string" ? page : React.use(page)
  const params = React.useMemo(() => new URLSearchParams(query), [query])
  // Como Next: la dirección del navegador cambia recién al mostrar la página, y la entrada del historial se reescribe aunque sea la misma.
  React.useInsertionEffect(() => { window.history.replaceState({}, "", query ? `${PATHNAME}?${query}` : PATHNAME) }, [page, query])
  React.useEffect(() => {
    requests.length = 0
    setPage = set
    return () => { setPage = null }
  }, [])
  return <SearchParams.Provider value={params}>{children}</SearchParams.Provider>
}

export function SlowRouter({ initial = "", children }: { initial?: string; children: React.ReactNode }) {
  return <React.Suspense fallback="Cargando"><Page initial={initial}>{children}</Page></React.Suspense>
}

/** Lo que hace la persona. Siempre con `await`: un `act` sin esperar pierde lo que quedó en espera y la página no llega nunca. */
export async function gesture(run: () => void) {
  await act(async () => { run() })
}

/** Llega la última página pedida; las anteriores no llegan nunca, porque Next las descarta. Con `redirect`, el servidor respondió otra. */
export async function pageArrives({ redirect }: { redirect?: string } = {}) {
  await act(async () => { deliver?.(redirect) })
}

/** Una navegación que no pasa por los filtros: un enlace. */
export async function followLink(href: string) {
  await gesture(() => go(href, "push"))
}

/** «Atrás»: el navegador ya está en la otra dirección cuando Next se entera y pide la página. */
export async function goBack(href: string) {
  await gesture(() => {
    window.history.replaceState({}, "", href)
    go(href, "push")
  })
}
