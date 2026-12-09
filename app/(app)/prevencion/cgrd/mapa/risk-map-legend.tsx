import { CLASSIFICATION_LABEL, type RiskClassification } from "@/lib/prevention/miper/methodology"
import { normalizeRiskLevel, type RiskLevel } from "@/lib/prevention/risk-levels"
import { formatDate } from "@/lib/utils"

/*
 * Leyenda y pie del mapa de riesgos (art. 62 DS 44). Sin hooks: la usan la
 * pantalla y la hoja de impresión a tamaño de exhibición. Los colores son los de
 * `RiskClassificationBadge`; el color nunca es la única señal, así que cada
 * nivel suma una forma.
 */

const LEVEL_CLASSIFICATION: Record<RiskLevel, RiskClassification> = {
  low: "tolerable",
  medium: "moderate",
  high: "important",
  critical: "intolerable",
}

const LEVEL_FILL: Record<RiskLevel, string> = {
  low: "var(--color-success, #2f7d4f)",
  medium: "var(--color-warning, #d99a00)",
  high: "var(--color-danger, #c0392b)",
  critical: "var(--color-danger-ink, #7a1f16)",
}

export const MAP_LEGEND_LEVELS: RiskLevel[] = ["low", "medium", "high", "critical"]

export function mapLevelLabel(level: string): string {
  const normalized = normalizeRiskLevel(level)
  return normalized ? CLASSIFICATION_LABEL[LEVEL_CLASSIFICATION[normalized]] : "Sin evaluar"
}

/** Marcador: círculo (Tolerable), cuadrado (Moderado), triángulo (Importante), rombo (Intolerable). */
export function RiskMarkerGlyph({ level, size = 16 }: { level: string; size?: number }) {
  const normalized = normalizeRiskLevel(level) ?? "medium"
  const fill = LEVEL_FILL[normalized]
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false" className="drop-shadow">
      {normalized === "low" && <circle cx="8" cy="8" r="6.5" fill={fill} stroke="#fff" strokeWidth="1.5" />}
      {normalized === "medium" && <rect x="2" y="2" width="12" height="12" rx="1.5" fill={fill} stroke="#fff" strokeWidth="1.5" />}
      {normalized === "high" && <polygon points="8,1.5 15,14 1,14" fill={fill} stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />}
      {normalized === "critical" && <polygon points="8,0.8 15.2,8 8,15.2 0.8,8" fill={fill} stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />}
    </svg>
  )
}

export function RiskMapLegend({ className }: { className?: string }) {
  return (
    <section aria-label="Leyenda del mapa de riesgos" className={className}>
      <h3 className="text-eyebrow">Leyenda</h3>
      <ul className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
        {MAP_LEGEND_LEVELS.map((level) => (
          <li key={level} className="inline-flex items-center gap-1.5">
            <RiskMarkerGlyph level={level} />
            {CLASSIFICATION_LABEL[LEVEL_CLASSIFICATION[level]]}
          </li>
        ))}
      </ul>
      <p className="mt-1.5 text-xs text-[var(--color-text-subtle)]">
        Verificar (Res. Ex. 129/2025): los símbolos por tipo de peligro de la resolución no están cargados; mientras tanto el marcador distingue el nivel de riesgo por color y forma.
      </p>
    </section>
  )
}

export interface RiskMapFooterData {
  worksiteName: string
  /** Versión de la MIPER vigente de la faena (`null` si no hay versión sellada). */
  currentVersion: { number: number; approvedAt: string } | null
  /** Versión con la que se fechó el mapa. */
  layoutVersion: { number: number; approvedAt: string } | null
  /** Fecha de carga del plano y de su última revisión. */
  createdAt: string
  updatedAt: string
}

export function RiskMapFooter({ data, className }: { data: RiskMapFooterData; className?: string }) {
  const basis = data.layoutVersion ?? null
  return (
    <dl className={className ?? "grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2"} aria-label="Datos del mapa">
      <div><dt className="inline font-semibold">Faena: </dt><dd className="inline">{data.worksiteName}</dd></div>
      <div>
        <dt className="inline font-semibold">Base: </dt>
        <dd className="inline">
          {basis
            ? `MIPER v${basis.number} vigente desde ${formatDate(basis.approvedAt)}`
            : "El mapa no registra la versión de la MIPER en que se basa"}
        </dd>
      </div>
      <div><dt className="inline font-semibold">Plano fechado el: </dt><dd className="inline">{formatDate(data.createdAt)}</dd></div>
      <div><dt className="inline font-semibold">Última revisión: </dt><dd className="inline">{formatDate(data.updatedAt)}</dd></div>
      <div className="sm:col-span-2">
        <dt className="inline font-semibold">Participación del CPHS o del Delegado (arts. 62-63 DS 44): </dt>
        <dd className="inline text-[var(--color-text-subtle)]">sin registro en la plataforma; se deja constancia en el acta del comité.</dd>
      </div>
    </dl>
  )
}
