import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { MetaBadge } from "@/components/states/state-badge"
import { Callout } from "@/components/ui/callout"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { SummaryBar, type SummaryStat } from "@/components/ui/summary-bar"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableRoot } from "@/components/ui/table"
import { can, requireAnyPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import {
  ART_55_VERIFY_NOTICE,
  CPHS_MIN_HEADCOUNT_EXCLUSIVE,
  SUGGESTED_CATEGORY_LABEL,
} from "@/lib/prevention/department"
import {
  DEPARTMENT_MANAGE_PERMISSION,
  getDepartmentSummary,
  listExpertReports,
} from "@/lib/services/prevention-department"
import { EXPERT_CATEGORY_LABEL, EXPERT_CONTRACT_LABEL } from "@/lib/services/prevention-experts"
import { ADMIN_ORGANIZATIONS, ADMIN_ORGANIZATION_LABEL } from "@/lib/services/system-settings"
import { codeYear, formatDate, formatQty, todayInChile } from "@/lib/utils"
import { DepartmentProfileForm } from "./department-profile-form"
import { EndExpertDialog, RegisterExpertDialog } from "./expert-actions"
import { ExpertReportsSection } from "./expert-reports-section"

export const metadata: Metadata = { title: "Departamento de Prevención" }

const categoryLabel = (value: string) => EXPERT_CATEGORY_LABEL[value as keyof typeof EXPERT_CATEGORY_LABEL] ?? value
const contractLabel = (value: string) => EXPERT_CONTRACT_LABEL[value as keyof typeof EXPERT_CONTRACT_LABEL] ?? value

export default async function DepartamentoPage() {
  let session
  try { session = await requireAnyPermission(["prevention:cphs:view", "prevention:department:manage"]) }
  catch { redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/departamento")}`) }

  const canEdit = can(session, DEPARTMENT_MANAGE_PERMISSION)
  const isAdmin = can(session, "admin:config")
  const summary = await getDepartmentSummary({
    userId: session.user.id,
    userEmail: session.user.email ?? undefined,
    permissions: session.user.permissions,
  })
  const { activeExpert, structure, headcount, profile } = summary
  // GOB-04: informes del experto del año, acotados a las faenas de quien consulta.
  const worksiteScope = resolveWorksiteScope(session)
  const expertReports = await listExpertReports(
    codeYear(),
    worksiteScope.mode === "all" ? "all" : worksiteScope.mode === "some" ? worksiteScope.ids : [],
  )
  const today = todayInChile()

  const department = structure.find((row) => row.id === "department")
  const cphs = structure.find((row) => row.id === "cphs")
  const departmentText = department?.applies === null ? "Sin evaluar" : department?.applies ? "Corresponde" : "No corresponde"

  const stats: SummaryStat[] = [
    {
      key: "headcount",
      label: "Dotación considerada",
      value: headcount ? headcount.value : "Sin cargar",
      valueKind: headcount ? "number" : "text",
      secondary: headcount ? (headcount.source === "declarada" ? "Declarada en el perfil" : "Suma de las faenas") : "Declárala en el perfil",
    },
    {
      key: "cphs",
      label: "Faenas con comité exigible",
      value: cphs?.applies === null ? "Sin evaluar" : summary.worksiteHeadcounts.filter((row) => row.headcount > CPHS_MIN_HEADCOUNT_EXCLUSIVE).length,
      valueKind: cphs?.applies === null ? "text" : "number",
      secondary: `de ${summary.worksiteHeadcounts.length} faenas`,
      href: "/prevencion/faenas",
    },
    { key: "department", label: "Departamento", value: departmentText, valueKind: "text", tone: summary.missingExpert ? "danger" : undefined, toneWhenZero: summary.missingExpert },
    { key: "expert", label: "Experto vigente", value: activeExpert ? "Registrado" : "Sin registrar", valueKind: "text", tone: summary.missingExpert ? "danger" : undefined, toneWhenZero: summary.missingExpert },
  ]

  return (
    <PageContainer>
      <PageHeader
        title="Departamento de Prevención"
        description="Estructura preventiva que exige la dotación, experto en prevención y perfil de la empresa."
        breadcrumb={<Breadcrumbs items={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Prevención", href: "/prevencion" },
          { label: "Departamento de Prevención" },
        ]} />}
        actions={canEdit ? (
          <RegisterExpertDialog
            categories={Object.entries(EXPERT_CATEGORY_LABEL).map(([value, label]) => ({ value, label }))}
            contracts={Object.entries(EXPERT_CONTRACT_LABEL).map(([value, label]) => ({ value, label }))}
            today={today}
            hasActive={Boolean(activeExpert)}
          />
        ) : undefined}
      />

      <div className="space-y-6">
        <SummaryBar stats={stats} board numerals="sans" />

        {summary.missingExpert && (
          <Callout tone="danger" role="alert" title="Falta el experto en prevención">
            Con más de 100 personas trabajadoras corresponde Departamento de Prevención dirigido por un experto
            inscrito en la SEREMI (arts. 50 y 55 DS 44) y no hay uno vigente registrado.
          </Callout>
        )}
        {!summary.expertCategoryMeetsSuggestion && activeExpert && summary.categorySuggestion.status === "ok" && (
          <Callout tone="warning" title="La categoría del experto podría no cumplir">
            Según el art. 54 DS 44 corresponde {SUGGESTED_CATEGORY_LABEL[summary.categorySuggestion.category].toLocaleLowerCase("es-CL")}
            {" "}({summary.categorySuggestion.basis}) y el registrado es {categoryLabel(activeExpert.category).toLocaleLowerCase("es-CL")}.
            Es un aviso: confirma la categoría en la presentación oficial de la Dirección del Trabajo.
          </Callout>
        )}

        <section className="space-y-3" aria-labelledby="dep-structure">
          <h2 id="dep-structure" className="text-sm font-semibold">Estructura exigible</h2>
          <TableRoot>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Órgano</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead>Detalle</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {structure.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="font-medium">
                      {row.label}
                      <span className="block text-xs font-normal text-[var(--color-text-subtle)]">{row.basis}</span>
                    </TableCell>
                    <TableCell>
                      <MetaBadge meta={row.applies === null
                        ? { label: "Sin evaluar", variant: "outline" }
                        : row.applies ? { label: "Corresponde", variant: "primary" } : { label: "No corresponde", variant: "outline" }} />
                    </TableCell>
                    <TableCell className="text-sm text-[var(--color-text-muted)]">{row.detail}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableRoot>
          {department?.applies && (
            <p className="text-sm text-[var(--color-text-muted)]">
              Categoría sugerida del experto (art. 54):{" "}
              <span className="font-medium text-[var(--color-text)]">
                {summary.categorySuggestion.status === "ok"
                  ? `${SUGGESTED_CATEGORY_LABEL[summary.categorySuggestion.category]} · ${summary.categorySuggestion.basis}`
                  : summary.categorySuggestion.reason}
              </span>
              . Dedicación del art. 55: {ART_55_VERIFY_NOTICE}.
            </p>
          )}
        </section>

        <section className="space-y-3" aria-labelledby="dep-expert">
          <h2 id="dep-expert" className="text-sm font-semibold">Experto en prevención</h2>
          {activeExpert ? (
            <div className="space-y-3 rounded-lg border border-[var(--color-border)] p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">{activeExpert.fullName}{activeExpert.rut ? ` · ${activeExpert.rut}` : ""}</p>
                  <p className="text-xs text-[var(--color-text-subtle)]">
                    Designado el {formatDate(activeExpert.validFrom)}{activeExpert.validTo ? ` · hasta ${formatDate(activeExpert.validTo)}` : " · sin fecha de término"}
                  </p>
                </div>
                {canEdit && (
                  <EndExpertDialog expertId={activeExpert.id} expertName={activeExpert.fullName} today={today} validFrom={activeExpert.validFrom} />
                )}
              </div>
              <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <dt className="text-eyebrow">Inscripción SEREMI</dt>
                  <dd>
                    {activeExpert.seremiRegistration ?? "Sin número"}
                    {activeExpert.seremiRegistrationPath ? (
                      <>
                        {" · "}
                        <a className="underline" href={`/api/prevencion/departamento/evidence/${activeExpert.seremiRegistrationPath.split("/").pop()}`} target="_blank" rel="noreferrer">Ver constancia</a>
                      </>
                    ) : <span className="block text-xs text-[var(--color-text-subtle)]">Sin constancia adjunta</span>}
                  </dd>
                </div>
                <div><dt className="text-eyebrow">Categoría</dt><dd>{categoryLabel(activeExpert.category)}</dd></div>
                <div><dt className="text-eyebrow">Horas semanales</dt><dd>{activeExpert.weeklyHours ?? "Sin registrar"}</dd></div>
                <div><dt className="text-eyebrow">Contrato</dt><dd>{contractLabel(activeExpert.contractKind)}</dd></div>
              </dl>
              {activeExpert.transitoryArt1 && (
                <p className="text-sm text-[var(--color-text-muted)]">
                  Contratado antes del 27-07-2024 bajo el reglamento anterior (art. 1° transitorio DS 44): mantiene su calidad mientras preste esos servicios (Dictamen DT 525/22).
                </p>
              )}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-[var(--color-border)] p-4 text-sm text-[var(--color-text-muted)]">
              No hay un experto vigente registrado.
              {canEdit ? " Usa «Registrar experto» en el encabezado." : " Pide a Prevención que lo registre."}
            </p>
          )}

          {summary.history.length > 0 && (
            <details className="rounded-lg border border-[var(--color-border)] p-3">
              <summary className="cursor-pointer text-sm font-medium">Designaciones anteriores ({summary.history.length})</summary>
              <TableRoot className="mt-3">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Experto</TableHead>
                      <TableHead>Inscripción SEREMI</TableHead>
                      <TableHead>Categoría</TableHead>
                      <TableHead>Vigencia</TableHead>
                      <TableHead>Estado</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {summary.history.map((expert) => (
                      <TableRow key={expert.id}>
                        <TableCell>{expert.fullName}</TableCell>
                        <TableCell>{expert.seremiRegistration ?? "Sin número"}</TableCell>
                        <TableCell>{categoryLabel(expert.category)}</TableCell>
                        <TableCell>{formatDate(expert.validFrom)}{expert.validTo ? ` a ${formatDate(expert.validTo)}` : " en adelante"}</TableCell>
                        <TableCell>
                          <MetaBadge meta={!expert.isActive
                            ? { label: "Dado de baja", variant: "outline" }
                            : expert.validFrom > today ? { label: "Por iniciar", variant: "info" } : { label: "Terminada", variant: "outline" }} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableRoot>
            </details>
          )}
        </section>

        <ExpertReportsSection reports={expertReports} canOpenProgram={can(session, "prevention:pdtp:view")} />

        <section className="space-y-3" aria-labelledby="dep-profile">
          <h2 id="dep-profile" className="text-sm font-semibold">Perfil preventivo de la empresa</h2>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-eyebrow">Razón social</dt><dd>{summary.company.name}</dd></div>
            <div>
              <dt className="text-eyebrow">RUT</dt>
              <dd>
                {summary.company.rut || "Sin RUT"}
                {isAdmin && (
                  <>{" · "}<Link href="/admin/configuracion" className="underline">Editar en Configuración</Link></>
                )}
              </dd>
            </div>
          </dl>
          <DepartmentProfileForm
            profile={profile}
            organizations={ADMIN_ORGANIZATIONS.map((value) => ({ value, label: ADMIN_ORGANIZATION_LABEL[value] }))}
            canEdit={canEdit}
          />
          {profile.headcountDeclared !== null && (
            <p className="text-xs text-[var(--color-text-subtle)]">
              Dotación declarada: {formatQty(profile.headcountDeclared)}. Suma de las faenas: {formatQty(summary.worksiteHeadcounts.reduce((sum, row) => sum + row.headcount, 0))}.
            </p>
          )}
        </section>
      </div>
    </PageContainer>
  )
}
