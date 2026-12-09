import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { MetaBadge } from "@/components/states/state-badge"
import { Badge } from "@/components/ui/badge"
import { Callout } from "@/components/ui/callout"
import { EmptyState } from "@/components/ui/empty-state"
import { FilterSelect } from "@/components/ui/filter-select"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableRoot } from "@/components/ui/table"
import { can, requireAnyPermission } from "@/lib/auth/can"
import { serviceWorksiteScope } from "@/lib/auth/scope"
import { db } from "@/db"
import { worksites } from "@/db/schema"
import { eq, asc } from "drizzle-orm"
import {
  HAZARD_CLASS_LABEL,
  SDS_AGE_NOTICE,
  SDS_DELIVERY_BASIS,
  SDS_DOCUMENT_TYPE_LABEL,
  SDS_STATE_LABEL,
  SLUDGE_AUTHORIZATION_LABEL,
  SLUDGE_BASIS,
  SLUDGE_CLASS_LABEL,
  SLUDGE_VACCINATION_NOTICE,
  hazardClassLabel,
  substanceEvidenceUrl,
} from "@/lib/prevention/substances"
import {
  SUBSTANCES_MANAGE_PERMISSION,
  SUBSTANCES_VIEW_PERMISSION,
  getSubstanceFormOptions,
  listSdsDeliveries,
  listSludgeGenerators,
  listSubstances,
  sludgeAttention,
  type SludgeGeneratorRow,
  type SubstancesAccess,
} from "@/lib/services/prevention-substances"
import { formatDate, todayInChile } from "@/lib/utils"
import { ExportSubstancesButton } from "./export-substances-button"
import { RetireDialog, SdsDeliveryDialog, SludgeGeneratorDialog, SubstanceDialog } from "./substances-dialogs"

export const metadata: Metadata = { title: "Sustancias y lodos" }

type View = "sustancias" | "entregas" | "lodos"
const VIEWS: readonly View[] = ["sustancias", "entregas", "lodos"]

const AUTH_VARIANT = { vigente: "success", por_vencer: "warning", vencido: "danger", sin_autorizacion: "danger", sin_fecha: "neutral" } as const

function authorizationBadge(row: SludgeGeneratorRow) {
  const state = row.authorization.state
  return <MetaBadge meta={{ label: SLUDGE_AUTHORIZATION_LABEL[state], variant: AUTH_VARIANT[state] }} />
}

export default async function SustanciasPage({ searchParams }: { searchParams: Promise<{ vista?: string; sustancia?: string }> }) {
  let session
  try { session = await requireAnyPermission([SUBSTANCES_VIEW_PERMISSION]) }
  catch { redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/sustancias")}`) }

  const query = await searchParams
  const view: View = VIEWS.includes(query.vista as View) ? (query.vista as View) : "sustancias"
  const canManage = can(session, SUBSTANCES_MANAGE_PERMISSION)
  const access: SubstancesAccess = {
    userId: session.user.id,
    userEmail: session.user.email ?? undefined,
    scope: serviceWorksiteScope(session),
    permissions: session.user.permissions,
  }
  const today = todayInChile()

  const [substances, generators, deliveries, options, worksiteRows] = await Promise.all([
    listSubstances(access),
    listSludgeGenerators(access, { today }),
    listSdsDeliveries(access, { substanceId: view === "entregas" ? query.sustancia || undefined : undefined }),
    canManage ? getSubstanceFormOptions() : Promise.resolve(null),
    db.select({ id: worksites.id, name: worksites.name }).from(worksites).where(eq(worksites.isActive, true)).orderBy(asc(worksites.name)),
  ])
  const visibleWorksites = access.scope === "all" ? worksiteRows : worksiteRows.filter((w) => (access.scope as string[]).includes(w.id))
  const worksiteOptions = visibleWorksites.map((w) => ({ value: w.id, label: w.name }))
  const substanceOptions = substances.map((s) => ({ value: s.id, label: s.name }))
  const attention = sludgeAttention(generators)
  const withoutSds = substances.filter((s) => s.sdsState === "sin_hds").length

  const formOptions = options && {
    hazardOptions: Object.entries(HAZARD_CLASS_LABEL).map(([value, label]) => ({ value, label })),
    products: options.products.map((p) => ({ value: p.id, label: p.name, hint: p.sku })),
    positions: options.positions.map((p) => ({ value: p.id, label: p.name })),
    risks: options.risks.map((r) => ({ value: r.id, label: r.label, hint: r.worksiteName })),
  }

  const actions = canManage && formOptions ? (
    view === "sustancias" ? (
      <div className="flex flex-wrap gap-2">
        <ExportSubstancesButton />
        <SubstanceDialog {...formOptions} />
      </div>
    ) : view === "entregas" ? (
      <SdsDeliveryDialog
        substances={substanceOptions}
        worksites={worksiteOptions}
        documentTypes={Object.entries(SDS_DOCUMENT_TYPE_LABEL).map(([value, label]) => ({ value, label }))}
        today={today}
      />
    ) : (
      <SludgeGeneratorDialog worksites={worksiteOptions} classes={Object.entries(SLUDGE_CLASS_LABEL).map(([value, label]) => ({ value, label }))} />
    )
  ) : view === "sustancias" ? <ExportSubstancesButton /> : undefined

  const sludgeClassOptions = Object.entries(SLUDGE_CLASS_LABEL).map(([value, label]) => ({ value, label }))

  return (
    <PageContainer>
      <PageHeader
        title="Sustancias y lodos"
        description="Hojas de datos de seguridad, entrega de la hoja al transportar y generadores de lodos sanitarios."
        breadcrumb={<Breadcrumbs items={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Prevención", href: "/prevencion" },
          { label: "Sustancias y lodos" },
        ]} />}
        actions={actions}
      />

      <SegmentedControl
        ariaLabel="Vista de Sustancias y lodos"
        variant="segmented"
        className="mb-4"
        items={[
          { key: "sustancias", label: `Sustancias (${substances.length})`, active: view === "sustancias", href: "/prevencion/sustancias" },
          { key: "entregas", label: "Entregas de HDS", active: view === "entregas", href: "/prevencion/sustancias?vista=entregas" },
          { key: "lodos", label: `Lodos (${generators.length})`, active: view === "lodos", href: "/prevencion/sustancias?vista=lodos" },
        ]}
      />

      {view === "sustancias" && (
        <div className="space-y-4">
          {withoutSds > 0 && (
            <Callout tone="warning" title={`${withoutSds} ${withoutSds === 1 ? "sustancia sin hoja de datos" : "sustancias sin hoja de datos"}`}>
              La hoja de datos de seguridad en formato SGA (DS 57/2019) debe estar disponible en el puesto y trasladarse a la información de riesgos (art. 15 N°4 DS 44). Adjúntala en cada ficha.
            </Callout>
          )}
          <p className="text-xs text-[var(--color-text-subtle)]">{SDS_AGE_NOTICE}</p>
          {substances.length === 0 ? (
            <EmptyState
              title="Aún no hay sustancias registradas"
              description="Registra cada producto peligroso con su hoja de datos de seguridad y los puestos que lo usan: se informa a la persona al ingresar."
              action={canManage && formOptions ? <SubstanceDialog {...formOptions} /> : undefined}
            />
          ) : (
            <>
              <div className="hidden md:block">
                <TableRoot>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Sustancia</TableHead>
                        <TableHead>N° ONU</TableHead>
                        <TableHead>Clases de peligro</TableHead>
                        <TableHead>Hoja de datos</TableHead>
                        <TableHead>Puestos</TableHead>
                        {canManage && <TableHead><span className="sr-only">Acciones</span></TableHead>}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {substances.map((s) => (
                        <TableRow key={s.id}>
                          <TableCell className="font-medium">
                            {s.name}
                            {s.productName && <span className="block text-xs font-normal text-[var(--color-text-subtle)]">Bodega: {s.productName}</span>}
                          </TableCell>
                          <TableCell>{s.unNumber ?? "—"}</TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              {s.hazardClasses.length === 0 ? "—" : s.hazardClasses.map((c) => <Badge key={c} variant="neutral" size="sm">{hazardClassLabel(c)}</Badge>)}
                            </div>
                          </TableCell>
                          <TableCell>
                            <MetaBadge meta={s.sdsState === "con_hds" ? { label: SDS_STATE_LABEL.con_hds, variant: "success" } : { label: SDS_STATE_LABEL.sin_hds, variant: "danger" }} />
                            {s.sdsPath && (
                              <span className="block text-xs text-[var(--color-text-subtle)]">
                                <a className="underline" href={substanceEvidenceUrl(s.sdsPath) ?? "#"} target="_blank" rel="noreferrer">Ver hoja</a>
                                {s.sdsVersion ? ` · versión ${s.sdsVersion}` : ""}{s.sdsIssuedOn ? ` · emitida el ${formatDate(s.sdsIssuedOn)}` : ""}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-sm text-[var(--color-text-muted)]">{s.positionNames.length === 0 ? "Ninguno" : s.positionNames.join(", ")}</TableCell>
                          {canManage && formOptions && (
                            <TableCell>
                              <div className="flex items-center justify-end gap-1">
                                <SubstanceDialog
                                  {...formOptions}
                                  substance={{ id: s.id, name: s.name, productId: s.productId, sdsPath: s.sdsPath, sdsIssuedOn: s.sdsIssuedOn, sdsVersion: s.sdsVersion, hazardClasses: s.hazardClasses, unNumber: s.unNumber, storage: s.storage, incompatibilities: s.incompatibilities, riskEntryId: s.riskEntryId, positionIds: s.positionIds }}
                                  trigger={<Button type="button" variant="ghost" size="sm" aria-label={`Editar ${s.name}`}>Editar</Button>}
                                />
                                <RetireDialog kind="substance" id={s.id} name={s.name} />
                              </div>
                            </TableCell>
                          )}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableRoot>
              </div>
              <div className="space-y-3 md:hidden">
                {substances.map((s) => (
                  <ResponsiveDataListCard
                    key={s.id}
                    title={s.name}
                    description={s.productName ? `Bodega: ${s.productName}` : undefined}
                    status={<MetaBadge meta={s.sdsState === "con_hds" ? { label: SDS_STATE_LABEL.con_hds, variant: "success" } : { label: SDS_STATE_LABEL.sin_hds, variant: "danger" }} />}
                    actions={canManage && formOptions ? (
                      <>
                        <SubstanceDialog
                          {...formOptions}
                          substance={{ id: s.id, name: s.name, productId: s.productId, sdsPath: s.sdsPath, sdsIssuedOn: s.sdsIssuedOn, sdsVersion: s.sdsVersion, hazardClasses: s.hazardClasses, unNumber: s.unNumber, storage: s.storage, incompatibilities: s.incompatibilities, riskEntryId: s.riskEntryId, positionIds: s.positionIds }}
                          trigger={<Button type="button" variant="ghost" size="sm" className="min-h-11" aria-label={`Editar ${s.name}`}>Editar</Button>}
                        />
                        <RetireDialog kind="substance" id={s.id} name={s.name} />
                      </>
                    ) : undefined}
                  >
                    <ResponsiveDataListField label="N° ONU">{s.unNumber ?? "—"}</ResponsiveDataListField>
                    <ResponsiveDataListField label="Clases de peligro">{s.hazardClasses.length === 0 ? "—" : s.hazardClasses.map(hazardClassLabel).join("; ")}</ResponsiveDataListField>
                    <ResponsiveDataListField label="Puestos">{s.positionNames.length === 0 ? "Ninguno" : s.positionNames.join(", ")}</ResponsiveDataListField>
                    {s.sdsPath && <ResponsiveDataListField label="Hoja de datos"><a className="underline" href={substanceEvidenceUrl(s.sdsPath) ?? "#"} target="_blank" rel="noreferrer">Ver hoja</a></ResponsiveDataListField>}
                  </ResponsiveDataListCard>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {view === "entregas" && (
        <div className="space-y-4">
          <p className="text-sm text-[var(--color-text-muted)]">{SDS_DELIVERY_BASIS}</p>
          <form method="get" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="vista" value="entregas" />
            <div className="w-full max-w-xs">
              <FilterSelect name="sustancia" defaultValue={query.sustancia ?? ""} options={substanceOptions} placeholder="Todas las sustancias" ariaLabel="Filtrar por sustancia" />
            </div>
            <Button type="submit" variant="secondary" className="min-h-11 sm:min-h-0">Filtrar</Button>
            {query.sustancia && <Link href="/prevencion/sustancias?vista=entregas" className="text-sm underline">Quitar filtro</Link>}
          </form>
          {deliveries.length === 0 ? (
            <EmptyState
              title={query.sustancia ? "Sin entregas de esa sustancia" : "Aún no hay entregas registradas"}
              description="Cada vez que se transporta una sustancia, deja constancia de que se entregó la hoja de datos en la guía de despacho o la factura."
              action={canManage && substances.length > 0 ? (
                <SdsDeliveryDialog
                  substances={substanceOptions}
                  worksites={worksiteOptions}
                  documentTypes={Object.entries(SDS_DOCUMENT_TYPE_LABEL).map(([value, label]) => ({ value, label }))}
                  today={today}
                />
              ) : undefined}
            />
          ) : (
            <>
              <div className="hidden md:block">
                <TableRoot>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Fecha</TableHead>
                        <TableHead>Sustancia</TableHead>
                        <TableHead>Viaje o cliente</TableHead>
                        <TableHead>Documento</TableHead>
                        <TableHead>Faena</TableHead>
                        <TableHead>Registró</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {deliveries.map((d) => (
                        <TableRow key={d.id}>
                          <TableCell>{formatDate(d.deliveredOn)}</TableCell>
                          <TableCell className="font-medium">{d.substanceName}</TableCell>
                          <TableCell>{d.tripOrClient}</TableCell>
                          <TableCell>{SDS_DOCUMENT_TYPE_LABEL[d.documentType as keyof typeof SDS_DOCUMENT_TYPE_LABEL] ?? d.documentType} {d.documentNumber}</TableCell>
                          <TableCell>{d.worksiteName ?? "—"}</TableCell>
                          <TableCell>{d.recordedByName ?? "—"}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableRoot>
              </div>
              <div className="space-y-3 md:hidden">
                {deliveries.map((d) => (
                  <ResponsiveDataListCard key={d.id} title={d.substanceName} description={formatDate(d.deliveredOn)}>
                    <ResponsiveDataListField label="Viaje o cliente">{d.tripOrClient}</ResponsiveDataListField>
                    <ResponsiveDataListField label="Documento">{SDS_DOCUMENT_TYPE_LABEL[d.documentType as keyof typeof SDS_DOCUMENT_TYPE_LABEL] ?? d.documentType} {d.documentNumber}</ResponsiveDataListField>
                    <ResponsiveDataListField label="Faena">{d.worksiteName ?? "—"}</ResponsiveDataListField>
                    <ResponsiveDataListField label="Registró">{d.recordedByName ?? "—"}</ResponsiveDataListField>
                  </ResponsiveDataListCard>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {view === "lodos" && (
        <div className="space-y-4">
          {attention.expired.length > 0 && (
            <Callout tone="danger" role="alert" title={`${attention.expired.length} ${attention.expired.length === 1 ? "autorización vencida" : "autorizaciones vencidas"}`}>
              No cargues lodos de: {attention.expired.map((g) => g.name).join(", ")}. Pide al generador su autorización sanitaria vigente (art. 16 DS 4/2009).
            </Callout>
          )}
          {attention.missing.length > 0 && (
            <Callout tone="danger" role="alert" title={`${attention.missing.length} ${attention.missing.length === 1 ? "generador sin autorización" : "generadores sin autorización"}`}>
              Falta la autorización sanitaria de: {attention.missing.map((g) => g.name).join(", ")}.
            </Callout>
          )}
          {attention.expiring.length > 0 && (
            <Callout tone="warning" title={`${attention.expiring.length} ${attention.expiring.length === 1 ? "autorización vence" : "autorizaciones vencen"} en 30 días o menos`}>
              {attention.expiring.map((g) => `${g.name} (${g.authorizationExpiresOn ? formatDate(g.authorizationExpiresOn) : "sin fecha"})`).join(", ")}.
            </Callout>
          )}
          <p className="text-sm text-[var(--color-text-muted)]">{SLUDGE_BASIS}</p>
          <p className="text-xs text-[var(--color-text-subtle)]">{SLUDGE_VACCINATION_NOTICE}</p>
          {generators.length === 0 ? (
            <EmptyState
              title="Aún no hay generadores de lodos"
              description="Registra a quien genera el lodo con su clase y su autorización sanitaria antes de cargar."
              action={canManage ? <SludgeGeneratorDialog worksites={worksiteOptions} classes={sludgeClassOptions} /> : undefined}
            />
          ) : (
            <>
              <div className="hidden md:block">
                <TableRoot>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Generador</TableHead>
                        <TableHead>Clase</TableHead>
                        <TableHead>Autorización sanitaria</TableHead>
                        <TableHead>Estado</TableHead>
                        <TableHead>Faena</TableHead>
                        {canManage && <TableHead><span className="sr-only">Acciones</span></TableHead>}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {generators.map((g) => (
                        <TableRow key={g.id}>
                          <TableCell className="font-medium">{g.name}</TableCell>
                          <TableCell>{SLUDGE_CLASS_LABEL[g.sludgeClass as keyof typeof SLUDGE_CLASS_LABEL] ?? g.sludgeClass}</TableCell>
                          <TableCell>
                            {g.authorizationNumber ?? "Sin número"}
                            <span className="block text-xs text-[var(--color-text-subtle)]">
                              {g.authorizationExpiresOn ? `Vence el ${formatDate(g.authorizationExpiresOn)}` : "Sin vencimiento"}
                              {g.authorizationPath && <>{" · "}<a className="underline" href={substanceEvidenceUrl(g.authorizationPath) ?? "#"} target="_blank" rel="noreferrer">Ver archivo</a></>}
                            </span>
                          </TableCell>
                          <TableCell>{authorizationBadge(g)}</TableCell>
                          <TableCell>{g.worksiteName ?? "—"}</TableCell>
                          {canManage && (
                            <TableCell>
                              <div className="flex items-center justify-end gap-1">
                                <SludgeGeneratorDialog
                                  worksites={worksiteOptions}
                                  classes={sludgeClassOptions}
                                  generator={{ id: g.id, name: g.name, worksiteId: g.worksiteId, sludgeClass: g.sludgeClass, authorizationNumber: g.authorizationNumber, authorizationPath: g.authorizationPath, authorizationExpiresOn: g.authorizationExpiresOn }}
                                  trigger={<Button type="button" variant="ghost" size="sm" aria-label={`Editar ${g.name}`}>Editar</Button>}
                                />
                                <RetireDialog kind="generator" id={g.id} name={g.name} />
                              </div>
                            </TableCell>
                          )}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableRoot>
              </div>
              <div className="space-y-3 md:hidden">
                {generators.map((g) => (
                  <ResponsiveDataListCard
                    key={g.id}
                    title={g.name}
                    description={g.worksiteName ?? undefined}
                    status={authorizationBadge(g)}
                    actions={canManage ? (
                      <>
                        <SludgeGeneratorDialog
                          worksites={worksiteOptions}
                          classes={sludgeClassOptions}
                          generator={{ id: g.id, name: g.name, worksiteId: g.worksiteId, sludgeClass: g.sludgeClass, authorizationNumber: g.authorizationNumber, authorizationPath: g.authorizationPath, authorizationExpiresOn: g.authorizationExpiresOn }}
                          trigger={<Button type="button" variant="ghost" size="sm" className="min-h-11" aria-label={`Editar ${g.name}`}>Editar</Button>}
                        />
                        <RetireDialog kind="generator" id={g.id} name={g.name} />
                      </>
                    ) : undefined}
                  >
                    <ResponsiveDataListField label="Clase">{SLUDGE_CLASS_LABEL[g.sludgeClass as keyof typeof SLUDGE_CLASS_LABEL] ?? g.sludgeClass}</ResponsiveDataListField>
                    <ResponsiveDataListField label="Autorización">{g.authorizationNumber ?? "Sin número"}</ResponsiveDataListField>
                    <ResponsiveDataListField label="Vencimiento">{g.authorizationExpiresOn ? formatDate(g.authorizationExpiresOn) : "—"}</ResponsiveDataListField>
                  </ResponsiveDataListCard>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </PageContainer>
  )
}
