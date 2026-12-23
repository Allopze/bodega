import { SegmentedControl } from "@/components/ui/segmented-control"
import { TRAINING_VIEWS, trainingViewHref, type TrainingView } from "./training-view"

/**
 * «Control anual» · «Cursos»: las dos lecturas de la página. Son enlaces
 * (`?vista=`), así que cambian de vista con `replace` y sin mover el scroll, y
 * funcionan antes de que la página termine de hidratar.
 */
export function TrainingViewSwitch({ view, year }: { view: TrainingView; year: number }) {
  return (
    <SegmentedControl
      ariaLabel="Vista de campañas y capacitación"
      variant="segmented"
      className="mb-4"
      items={TRAINING_VIEWS.map((item) => ({
        key: item.value,
        label: item.label,
        active: view === item.value,
        href: trainingViewHref(item.value, year),
      }))}
    />
  )
}
