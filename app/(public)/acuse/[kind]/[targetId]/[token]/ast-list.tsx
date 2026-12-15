import { CaretDown } from "@phosphor-icons/react/dist/ssr"

/**
 * Una lista del AST en la pantalla de acuse: los primeros, a la vista, y el resto plegado en la misma pantalla.
 *
 * F97: antes el resto no llegaba («y 3 más en el permiso; pídelo a tu supervisor») aunque el trabajador declara haber recibido
 * el AST completo. `<details>` nativo, como «Ver N más» de «EPP por entregar»: sin JS, que quien abre el enlace en terreno
 * no depende de que hidrate. El resumen dice cuántos hay detrás y el desplegable lleva TODOS los que faltan.
 */
export function AstList({ title, items, more, moreLabel }: { title: string; items: string[]; more: string[]; moreLabel: string }) {
  if (items.length === 0) return null
  const listClass = "list-disc space-y-0.5 pl-5 text-sm text-(--color-text)"
  return (
    <div className="mt-3">
      <h2 className="text-sm font-semibold text-(--color-text)">{title}</h2>
      <ul className={`mt-1 ${listClass}`}>
        {items.map((item) => <li key={item}>{item}</li>)}
      </ul>
      {more.length > 0 && (
        <details className="group/ast">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm font-medium text-(--color-primary-ink) hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden">
            <span>{moreLabel}</span>
            <span className="font-normal text-(--color-text-muted)">{more.length} más</span>
            <CaretDown className="size-3.5 transition-transform group-open/ast:rotate-180 motion-reduce:transition-none" aria-hidden />
          </summary>
          <ul className={listClass}>
            {more.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </details>
      )}
    </div>
  )
}
