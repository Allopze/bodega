"use client"

import * as React from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { cardSurface } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import {
  Sheet, SheetBody, SheetCloseButton, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle,
} from "@/components/ui/sheet"
import { SubmitButton } from "@/components/ui/submit-button"
import { TableCell, TableRow } from "@/components/ui/table"
import { normalizePortalBlocks, PORTAL_BLOCK_GROUPS, PORTAL_BLOCK_META, usesWorksiteFigures, type PortalBlock } from "@/lib/client-portal/blocks"
import { useOperation } from "@/lib/hooks/use-operation"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import type { PortalClientSettings } from "@/lib/services/client-portal/settings"
import { toast } from "@/lib/toast"
import { cn, formatDate } from "@/lib/utils"
import { savePortalBlocksAction } from "./actions"

const COLUMNS: ColumnDef<PortalClientSettings>[] = [
  { key: "name", label: "Mandante", sortable: true, width: "w-[26%]" },
  { key: "blocks", label: "Qué ve en su portal" },
  { key: "updatedAt", label: "Último cambio", sortable: true, width: "w-[18%]" },
  { key: "actions", label: "", toggleable: false, width: "w-36" },
]

/** Los bloques encendidos, por grupo: «Equipos: Documentos de los equipos, …». */
function Chosen({ blocks }: { blocks: readonly PortalBlock[] }) {
  const groups = PORTAL_BLOCK_GROUPS.map((group) => ({ ...group, blocks: group.blocks.filter((block) => blocks.includes(block)) })).filter((group) => group.blocks.length > 0)
  if (groups.length === 0) return <p className="text-sm text-[var(--color-warning-ink)]">Nada todavía</p>
  return (
    <ul className="space-y-0.5 text-sm text-[var(--color-text)]">
      {groups.map(({ label, blocks: chosen }) => (
        <li key={label}>{chosen.length === 1 && PORTAL_BLOCK_META[chosen[0]!].label === label ? label : <><span className="text-[var(--color-text-muted)]">{label}:</span> {chosen.map((block) => PORTAL_BLOCK_META[block].label).join(", ")}</>}</li>
      ))}
    </ul>
  )
}

const changeText = (client: PortalClientSettings) => (client.updatedAt
  ? `${formatDate(client.updatedAt)}${client.updatedByName ? `, ${client.updatedByName}` : ""}` : "Lo que viene por omisión")

/** `?mandante=` abre el formulario de ése: así llega el enlace desde Mandantes. */
export function SettingsTable({ clients, canPreview }: { clients: PortalClientSettings[]; canPreview: boolean }) {
  const { searchParams, setFilter } = useUrlFilters()
  const requested = searchParams.get("mandante")
  const editing = clients.find((client) => client.id === requested && client.canConfigure)
  // Mientras la hoja se cierra sigue mostrando al mismo mandante.
  const [last, setLast] = React.useState(editing)
  if (editing && editing !== last) setLast(editing)

  const action = (client: PortalClientSettings) => (client.canConfigure
    ? <Button variant="secondary" size="sm" aria-label={`Elegir qué ve: ${client.name}`} onClick={() => setFilter("mandante", client.id)}>Elegir qué ve</Button>
    : <p className="text-xs text-[var(--color-text-muted)]">Tiene contratos en otras faenas: lo define la jefatura</p>)
  const identity = (client: PortalClientSettings) => (
    <>
      {canPreview
        ? <Link href={`/mandantes/${client.id}`} className="text-sm font-medium text-[var(--color-primary-ink)] hover:underline">{client.name}</Link>
        : <p className="text-sm font-medium text-[var(--color-text)]">{client.name}</p>}
      <p className="text-xs text-[var(--color-text-muted)]">{client.worksites.join(", ") || "Contrato sin faena"}</p>
    </>
  )

  return (
    <>
      <DataTable
        caption="Qué ve cada mandante"
        columns={COLUMNS}
        rows={clients}
        searchKeys={["name"]}
        getRowKey={(client) => client.id}
        hideDensityToggle
        explainEmptySearch
        emptyTitle="Todavía no hay mandantes"
        emptyDescription="Aparecen cuando una faena tiene un contrato vigente con ellos."
        renderRow={(client) => (
          <TableRow key={client.id}>
            <TableCell className="align-top">{identity(client)}</TableCell>
            <TableCell className="align-top"><Chosen blocks={client.blocks} /></TableCell>
            <TableCell className="align-top text-sm text-[var(--color-text-muted)]">{changeText(client)}</TableCell>
            <TableCell className="align-top">{action(client)}</TableCell>
          </TableRow>
        )}
        renderMobileCard={(client) => (
          <div key={client.id} className={cn(cardSurface(), "space-y-3 p-4")}>
            <div>{identity(client)}</div>
            <Chosen blocks={client.blocks} />
            <p className="text-xs text-[var(--color-text-muted)]">{changeText(client)}</p>
            {action(client)}
          </div>
        )}
      />
      <Sheet open={editing !== undefined} onOpenChange={(open) => { if (!open) setFilter("mandante", null) }}>
        <SheetContent>{last && <BlocksForm key={last.id} client={last} onClose={() => setFilter("mandante", null)} />}</SheetContent>
      </Sheet>
    </>
  )
}

function BlocksForm({ client, onClose }: { client: PortalClientSettings; onClose: () => void }) {
  const [blocks, setBlocks] = React.useState<PortalBlock[]>(client.blocks)
  const { pending, message, run } = useOperation()

  function toggle(block: PortalBlock, on: boolean) {
    // Al apagar «Equipos» se apagan también los que se muestran dentro de él.
    setBlocks((current) => normalizePortalBlocks(on ? [...current, block] : current.filter((item) => item !== block)))
  }
  function submit(event: React.FormEvent) {
    event.preventDefault()
    run(() => savePortalBlocksAction({ clientId: client.id, blocks }), (result) => {
      toast.success(result.message ?? "Guardado")
      onClose()
    })
  }

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
      <SheetHeader>
        <div>
          <SheetTitle>Qué ve {client.name}</SheetTitle>
          <SheetDescription>Sale de la plataforma y está siempre al día. Vale para todos sus contratos y toda su gente, apenas guardes.</SheetDescription>
        </div>
        <SheetCloseButton />
      </SheetHeader>
      <SheetBody>
        <div className="space-y-6">
          {message && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{message}</p>}
          {client.shared.length > 0 && usesWorksiteFigures(blocks) && (
            <Callout tone="warning" title={`Sin cifras de ${new Intl.ListFormat("es-CL").format(client.shared)}`}>
              Ahí también hay contratos con otro mandante. Seguridad y Personal se llevan por faena, así que mezclarían a la gente de los dos y no se muestran.
            </Callout>
          )}
          {PORTAL_BLOCK_GROUPS.map((group) => (
            <fieldset key={group.label} className="space-y-3">
              <legend className="mb-3 text-sm font-semibold text-[var(--color-text)]">{group.label}</legend>
              {group.blocks.map((block) => {
                const { label, detail, needs } = PORTAL_BLOCK_META[block]
                const blocked = needs !== undefined && !blocks.includes(needs)
                return (
                  <div key={block} className={cn(needs && "pl-6")}>
                    <Checkbox
                      label={label} checked={blocks.includes(block)} disabled={blocked || pending} aria-describedby={`bloque-${block}`}
                      onChange={(event) => toggle(block, event.target.checked)}
                    />
                    <p id={`bloque-${block}`} className="pl-6 text-xs text-[var(--color-text-muted)]">{detail}{blocked && ` Necesita «${PORTAL_BLOCK_META[needs].label}».`}</p>
                  </div>
                )
              })}
            </fieldset>
          ))}
        </div>
      </SheetBody>
      <SheetFooter>
        <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
        <SubmitButton label="Guardar" loadingLabel="Guardando..." pending={pending} />
      </SheetFooter>
    </form>
  )
}
