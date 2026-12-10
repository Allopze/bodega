import Link from "next/link"
import { MetaBadge } from "@/components/states/state-badge"
import { Card } from "@/components/ui/card"
import { DRIVER_LICENSE_CLASS_INFO, DRIVER_STATUS_LABEL } from "@/lib/validation/driver-licenses"
import type { DriverRosterRow } from "@/lib/services/driver-licenses-contract"
import { HEALTH_FITNESS_LABELS, HEALTH_RECORD_TYPE_LABELS, HEALTH_VALIDITY_LABELS, type HealthValidity, type WorkerHealthHabilitation } from "@/lib/services/prevention-health"
import { formatDate } from "@/lib/utils"

const HEALTH_VARIANT: Record<HealthValidity, "success" | "warning" | "danger" | "neutral"> = { vigente: "success", por_vencer: "warning", vencido: "danger", sin_vigencia: "neutral" }
const LICENSE_VARIANT = { vigente: "success", por_vencer: "warning", sin_fecha: "warning", vencida: "danger", sin_licencia: "danger", clase_insuficiente: "danger" } as const

/**
 * PER-12: carpeta de habilitación de la persona. NO guarda datos propios: enlaza
 * a donde ya viven. La licencia de conducir se mantiene en Flota
 * (`/flota/conductores`); los exámenes ocupacionales son datos de salud
 * reservados: acá se lee sólo tipo, vigencia y estado apto (nunca el diagnóstico) y
 * sólo con el permiso de salud; y los documentos de ingreso se acreditan
 * hoy como Cumple / No cumple en el acta de ingreso, sin adjuntos ni vigencia.
 */
export function HabilitationCard({ workerId, license, health, canViewLicenses, canViewEvaluations }: {
  workerId: string
  license: DriverRosterRow | null
  /** `null` = el perfil no tiene el permiso de salud. */
  health: WorkerHealthHabilitation | null
  canViewLicenses: boolean
  canViewEvaluations: boolean
}) {
  const link = "inline-flex min-h-11 items-center text-xs font-medium text-[var(--color-primary-ink)] underline-offset-2 hover:underline sm:min-h-0"
  return (
    <Card variant="floating" as="section" id="habilitacion" aria-labelledby="habilitation-title" className="mb-4 scroll-mt-4 p-4">
      <h2 id="habilitation-title" className="text-base font-semibold text-[var(--color-text)]">Carpeta de habilitación</h2>
      <p className="mt-1 text-xs text-[var(--color-text-muted)]">
        Reúne dónde está cada documento de la persona. No los copia: se mantienen en el módulo que corresponde.
      </p>
      <dl className="mt-3 grid gap-3 md:grid-cols-3">
        <div>
          <dt className="flex flex-wrap items-center gap-2 text-sm font-medium text-[var(--color-text)]">
            Licencia de conducir
            {license && <MetaBadge meta={{ label: DRIVER_STATUS_LABEL[license.status], variant: LICENSE_VARIANT[license.status] }} />}
          </dt>
          <dd className="mt-1 text-xs text-[var(--color-text-muted)]">
            {!canViewLicenses
              ? "Tu perfil no ve las licencias."
              : license?.license
                ? <>
                  Clase {license.license.classes.map((cls) => DRIVER_LICENSE_CLASS_INFO[cls]?.short ?? cls).join(", ")}
                  {license.license.expiresAt ? `, vigente hasta el ${formatDate(license.license.expiresAt)}` : ", sin fecha de vencimiento"}.
                  {license.requiredClasses.length > 0 && ` Su cargo exige ${license.requiredClasses.map((cls) => DRIVER_LICENSE_CLASS_INFO[cls]?.short ?? cls).join(" o ")}.`}
                  {license.status === "clase_insuficiente" && " La clase que tiene no calza con la que exige el cargo."}
                </>
                : license?.requiresLicense
                  ? "Su cargo exige licencia y no hay una registrada."
                  : "Su cargo no exige licencia de conducir y no hay una registrada."}
          </dd>
          {canViewLicenses && <dd><Link href={`/flota/conductores?editar=${workerId}`} className={link}>Abrir en Flota › Conductores</Link></dd>}
        </div>
        <div>
          <dt className="text-sm font-medium text-[var(--color-text)]">Exámenes ocupacionales</dt>
          {!health ? (
            <dd className="mt-1 text-xs text-[var(--color-text-muted)]">
              Son datos de salud reservados: tu perfil no los ve. Quien tiene el permiso de vigilancia de la salud ve la aptitud y la vigencia aquí.
            </dd>
          ) : health.records.length === 0 && health.surveillance.length === 0 ? (
            <dd className="mt-1 text-xs text-[var(--color-text-muted)]">No hay examen ocupacional ni aptitud registrados para esta persona.</dd>
          ) : (
            <>
              {health.records.map((record) => (
                <dd key={record.id} className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]">
                  <span>{HEALTH_RECORD_TYPE_LABELS[record.recordType]}: {HEALTH_FITNESS_LABELS[record.fitnessStatus] ?? record.fitnessStatus}</span>
                  <MetaBadge meta={{ label: HEALTH_VALIDITY_LABELS[record.validity], variant: HEALTH_VARIANT[record.validity] }} />
                  {record.validUntil && <span>hasta el {formatDate(record.validUntil)}</span>}
                </dd>
              ))}
              {health.surveillance.map((control) => (
                <dd key={control.id} className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]">
                  <span>Control de vigilancia el {formatDate(control.dueOn)}</span>
                  <MetaBadge meta={{ label: HEALTH_VALIDITY_LABELS[control.validity], variant: HEALTH_VARIANT[control.validity] }} />
                </dd>
              ))}
              <dd className="mt-1 text-xs text-[var(--color-text-muted)]">Sólo tipo, vigencia y estado apto: el diagnóstico no sale de Vigilancia de la salud.</dd>
            </>
          )}
        </div>
        <div>
          <dt className="text-sm font-medium text-[var(--color-text)]">Documentos de ingreso</dt>
          <dd className="mt-1 text-xs text-[var(--color-text-muted)]">
            Contrato, examen preocupacional y certificación de competencias constan hoy como Cumple / No cumple en el acta de ingreso, sin adjunto ni vigencia.
          </dd>
          {canViewEvaluations && <dd><Link href="#evaluaciones" className={link}>Ver las actas de la persona</Link></dd>}
        </div>
      </dl>
    </Card>
  )
}
