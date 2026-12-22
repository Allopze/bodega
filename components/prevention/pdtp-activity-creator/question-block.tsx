import * as React from "react"

/**
 * Una de las cuatro preguntas del formulario: grupo con nombre y encabezado
 * numerado. `level` sigue al contenedor: `h4` bajo el título propio del
 * formulario, `h3` cuando el título lo pone el diálogo.
 */
export function QuestionBlock({
  number,
  question,
  level,
  headingId,
  children,
}: {
  number: number
  question: string
  level: "h3" | "h4"
  headingId: string
  children: React.ReactNode
}) {
  const Heading = level
  return (
    <div role="group" aria-labelledby={headingId} className="space-y-3">
      <Heading id={headingId} className="text-sm font-semibold text-[var(--color-text)]">
        {number}. {question}
      </Heading>
      {children}
    </div>
  )
}
