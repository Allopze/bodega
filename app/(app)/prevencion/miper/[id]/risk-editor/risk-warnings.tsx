import { Callout } from "@/components/ui/callout"
import type { RiskWarning } from "@/lib/prevention/miper/risk-checks"

/** Advertencias que no bloquean el envío (RIE-04: sólo EPP o administrativas; RIE-21: Moderado con consecuencia Alta). */
export function RiskWarnings({ warnings, only }: { warnings: readonly RiskWarning[]; only?: RiskWarning["key"] }) {
  const shown = only ? warnings.filter((warning) => warning.key === only) : warnings
  if (shown.length === 0) return null
  return <div className="space-y-2">{shown.map((warning) => <Callout key={warning.key} tone="warning" title="Revisa este riesgo">{warning.message}</Callout>)}</div>
}
