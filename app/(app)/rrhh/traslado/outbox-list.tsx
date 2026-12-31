"use client"

/** Lo que se resolvió en Chome y hay que pasar a Talana a mano. */
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { ListingViews } from "@/components/ui/listing-views"
import { TableCell, TableRow } from "@/components/ui/table"
import { useOperation } from "@/lib/hooks/use-operation"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { rutSearchText } from "@/lib/rut"
import type { OutboxItemView } from "@/lib/services/hr/talana-outbox"
import { markOutboxHandledAction } from "./actions"
import { isToNote } from "./labels"
import { LINE_LINK, PersonCell } from "./person-cell"

type Row = OutboxItemView & { rutSearch: string }

const COLUMNS: ColumnDef<Row>[] = [
  { key: "workerName", label: "Persona", sortable: true },
  { key: "worksiteName", label: "Faena", sortable: true },
  { key: "startsOn", label: "Ausencia", sortable: true },
  { key: "operation", label: "Qué hacer en Talana" },
  { key: "actions", label: "" },
]

export function OutboxList({ items }: { items: OutboxItemView[] }) {
  const { searchParams } = useUrlFilters()
  const toNote = items.filter(isToNote)
  const noted = items.filter((item) => !isToNote(item))
  const showNoted = searchParams.get("ver") === "anotadas" && noted.length > 0
  const rows: Row[] = (showNoted ? noted : toNote).map((item) => ({ ...item, rutSearch: rutSearchText(item.rut) }))

  return (
    <>
      <DataTable
        toolbar={
          <ListingToolbar
            views={noted.length > 0 && (
              <ListingViews
                ariaLabel="Ver ausencias"
                historyMode="replace"
                views={[
                  { key: "por-anotar", label: "Por anotar", count: toNote.length, active: !showNoted, params: { ver: null } },
                  { key: "anotadas", label: "Ya anotadas, sin confirmar", count: noted.length, active: showNoted, params: { ver: "anotadas" } },
                ]}
              />
            )}
          />
        }
        caption="Falta anotar en Talana"
        columns={COLUMNS}
        rows={rows}
        searchKeys={["workerName", "rutSearch", "worksiteName", "label"]}
        pageSize={25}
        explainEmptySearch
        emptyTitle="No falta anotar nada"
        emptyDescription="Aquí aparece lo que se aprueba o se anula en Chome y hay que dejar igual en Talana."
        renderRow={(item) => (
          <TableRow key={item.id}>
            <TableCell className="align-top"><PersonCell name={item.workerName} rut={item.rut} workerId={item.workerId} /></TableCell>
            <TableCell className="align-top text-sm text-[var(--color-text-muted)]">{item.worksiteName}</TableCell>
            <TableCell className="align-top"><Absence item={item} /></TableCell>
            <TableCell className="align-top"><Task item={item} /></TableCell>
            <TableCell className="align-top text-right">{isToNote(item) && <NotedButton item={item} />}</TableCell>
          </TableRow>
        )}
        renderMobileCard={(item) => (
          <div className="space-y-2 rounded-[var(--radius-2xl)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-card)]">
            <div><PersonCell name={item.workerName} rut={item.rut} workerId={item.workerId} /></div>
            <Absence item={item} />
            <Task item={item} />
            {isToNote(item) && <NotedButton item={item} />}
          </div>
        )}
      />
    </>
  )
}

function Absence({ item }: { item: OutboxItemView }) {
  return (
    <div className="text-sm">
      <Link href={`/rrhh/ausencias/${item.absenceId}`} className={LINE_LINK}>{item.label}</Link>
      <p className="text-[var(--color-text-muted)]">{item.period}, {item.length.toLowerCase()}</p>
    </div>
  )
}

function Task({ item }: { item: OutboxItemView }) {
  const creates = item.operation === "crear"
  return (
    <div className="text-sm text-[var(--color-text)]">
      {isToNote(item) ? <p>{creates ? "Anotarla" : "Anularla"}</p> : (
        <p className="text-[var(--color-text-muted)]">
          {creates ? "Se confirma cuando el traslado la vea allá." : "Se confirma cuando el traslado ya no la vea allá."}
        </p>
      )}
      {item.lastError && <p className="text-xs text-[var(--color-warning-ink)]">{item.lastError}</p>}
    </div>
  )
}

function NotedButton({ item }: { item: OutboxItemView }) {
  const op = useOperation({ feedback: "toast" })
  const label = item.operation === "crear" ? "Ya la anoté" : "Ya la anulé"
  return (
    <Button
      type="button" variant="secondary" size="sm" loading={op.pending} disabled={op.pending}
      aria-label={`${label}: ${item.label.toLowerCase()} de ${item.workerName}, ${item.period}`}
      onClick={() => op.run(() => markOutboxHandledAction(item.id))}
    >
      {label}
    </Button>
  )
}
