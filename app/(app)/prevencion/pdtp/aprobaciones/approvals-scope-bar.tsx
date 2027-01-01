"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"

/**
 * `?programId=` y `?faena=` llegan desde la ficha y los avisos y no tienen control:
 * estos chips son lo que los nombra y los quita.
 */
export function ApprovalsScopeBar({ program, worksite }: {
  program: { id: string; title: string } | null
  worksite: { id: string; name: string } | null
}) {
  useWorksiteFilterPresence(Boolean(worksite))
  const { setFilter } = useUrlFilters()
  if (!program && !worksite) return null
  return (
    <ListingToolbar
      activeChips={[
        ...(program ? [{ key: "programId", label: "Programa", value: program.id, displayValue: program.title }] : []),
        ...(worksite ? [{ key: "faena", label: "Faena", value: worksite.id, displayValue: worksite.name }] : []),
      ]}
      onRemoveChip={(key) => setFilter(key, null)}
    />
  )
}
