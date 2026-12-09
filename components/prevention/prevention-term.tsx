import * as React from "react"
import { Abbreviation } from "@/components/ui/abbreviation"
import { preventionTerm } from "@/lib/prevention/glossary"

/**
 * Una abreviatura de Prevención con su definición del glosario
 * (`lib/prevention/glossary.ts`). Un término que el glosario no conoce se
 * imprime tal cual, sin `title`.
 */
export function PreventionTerm({ term, children }: { term: string; children?: React.ReactNode }) {
  const entry = preventionTerm(term)
  if (!entry) return <>{children ?? term}</>
  return <Abbreviation expansion={entry.expansion} definition={entry.definition}>{children ?? term}</Abbreviation>
}
