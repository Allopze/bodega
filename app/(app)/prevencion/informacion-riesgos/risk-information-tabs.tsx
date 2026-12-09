import { SegmentedControl } from "@/components/ui/segmented-control"

/** Las dos vistas de Evaluaciones SST; el contador va sobre la pestaña (regla A5). */
export function RiskInformationTabs({ active, missingCount }: { active: "evaluaciones" | "sin-informacion"; missingCount: number }) {
  return (
    <SegmentedControl
      ariaLabel="Vista de Evaluaciones SST"
      variant="segmented"
      className="mb-4"
      items={[
        { key: "evaluaciones", label: "Evaluaciones", active: active === "evaluaciones", href: "/prevencion/evaluaciones" },
        { key: "sin-informacion", label: `Sin información de riesgos (${missingCount})`, active: active === "sin-informacion", href: "/prevencion/informacion-riesgos" },
      ]}
    />
  )
}
