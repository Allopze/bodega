import Link from "next/link"

/** Enlace de una línea de la tarjeta: en el teléfono el dedo tiene 44 px sin que la línea crezca. */
export const LINE_LINK = "relative -my-3 inline-flex min-h-11 items-center text-[var(--color-text)] hover:underline sm:static sm:my-0 sm:min-h-0"

/** De quién es la fila. Enlaza a su ficha si ya la tiene. */
export function PersonCell({ name, rut, workerId }: { name: string; rut: string | null; workerId: string | null }) {
  return (
    <>
      {workerId ? (
        <Link href={`/rrhh/personas/${workerId}`} className={`${LINE_LINK} text-sm font-medium`}>{name}</Link>
      ) : (
        <span className="text-sm font-medium text-[var(--color-text)]">{name}</span>
      )}
      {rut && <p className="font-mono text-xs text-[var(--color-text-subtle)]">{rut}</p>}
    </>
  )
}
