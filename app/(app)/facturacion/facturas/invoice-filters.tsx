"use client"

import { formatPeriodOption, recentPeriods } from "@/components/ui/period-picker"
import { OptionSelect } from "@/components/ui/option-select"
import { Checkbox } from "@/components/ui/checkbox"
import { Field } from "@/components/ui/field"
import { FilterSearchInput } from "@/components/ui/filter-search-input"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"

/**
 * Filtros del listado de facturas.
 *
 * Van en la URL porque definen QUÉ conjunto se está mirando: eso hace el
 * resultado compartible, enlazable desde el resumen y sobreviviente a un
 * refresco. Usa la barra compartida (`ListingToolbar`): período, cliente, estado
 * de pago y búsqueda a la vista; estado documental, fuente y las dos casillas en
 * «Más filtros». Lo que ya se lee en un control de la barra no se repite como
 * chip (`inBar`); lo de «Más filtros» sí, para que nadie lea una tabla filtrada
 * creyendo que la ve completa (2026-11-30: antes pintaba su propia fila «Filtros
 * aplicados» que repetía cada select).
 */
export function InvoiceFiltersBar({ clients }: { clients: { id: string; name: string; rut: string }[] }) {
  const { getFilter: get, setFilter, clearFilters } = useUrlFilters({ pageKey: "pagina" })
  const periods = recentPeriods(24)
  const periodo = get("periodo")
  const cliente = get("cliente")
  const pago = get("pago")
  const q = get("q")
  const clientName = clients.find((client) => client.id === cliente)?.name

  const activeChips = [
    // Un período fuera de los 24 meses del select o un cliente que no está en la lista no se leen en el control: su chip se queda.
    chip("periodo", "Período", periodo ? formatPeriodOption(periodo) : null, periods.includes(periodo)),
    chip("cliente", "Cliente", cliente ? clientName ?? cliente : null, Boolean(clientName)),
    chip("pago", "Estado de pago", PAYMENT_LABELS[pago] ?? null, true),
    chip("q", "Búsqueda", q || null, true),
    chip("documento", "Estado documental", DOCUMENT_LABELS[get("documento")] ?? null, false),
    chip("fuente", "Fuente", SOURCE_LABELS[get("fuente")] ?? null, false),
    chip("vencidas", "Solo vencidas", get("vencidas") === "1" ? "Sí" : null, false),
    chip("sinVinculo", "Sin vínculo", get("sinVinculo") === "1" ? "Sí" : null, false),
  ].filter((entry): entry is ActiveFilterChip => entry !== null)
  const overflowCount = activeChips.filter((entry) => !entry.inBar).length

  return (
    <ListingToolbar
      search={
        <FilterSearchInput param="q" pageKeys={["pagina"]} debounceMs={null} placeholder="Folio o RUT" ariaLabel="Buscar por folio o RUT" className="w-full pl-8 sm:w-52" />
      }
      activeChips={activeChips}
      onRemoveChip={(key) => setFilter(key, null)}
      onClearAll={() => clearFilters()}
      activeCount={overflowCount}
      overflowTitle="Más filtros de facturas"
      overflowDescription="Estado ante el SII, origen de la factura, vencidas y facturas sin vínculo operacional."
      overflowFilters={(
        <>
          <Field label="Estado documental" htmlFor="factura-documento">
            <OptionSelect
              id="factura-documento"
              value={get("documento")}
              onValueChange={(value) => setFilter("documento", value)}
              emptyLabel="Vigentes (excluye anuladas)"
              options={Object.entries(DOCUMENT_LABELS).map(([value, label]) => ({ value, label }))}
            />
          </Field>
          <Field label="Fuente" htmlFor="factura-fuente">
            <OptionSelect
              id="factura-fuente"
              value={get("fuente")}
              onValueChange={(value) => setFilter("fuente", value)}
              emptyLabel="Todas las fuentes"
              options={Object.entries(SOURCE_LABELS).map(([value, label]) => ({ value, label }))}
            />
          </Field>
          <Checkbox
            label="Solo vencidas"
            checked={get("vencidas") === "1"}
            onChange={(event) => setFilter("vencidas", event.target.checked ? "1" : null)}
          />
          <Checkbox
            label="Sin vínculo operacional"
            checked={get("sinVinculo") === "1"}
            onChange={(event) => setFilter("sinVinculo", event.target.checked ? "1" : null)}
          />
        </>
      )}
    >
      {/* Select propio en vez de <input type="month">: el nativo muestra
          "August 2026" o "-------- ----" según el locale del navegador
          (UI/UX 2026-08-05, M8). */}
      <OptionSelect
        value={periodo}
        onValueChange={(value) => setFilter("periodo", value)}
        emptyLabel="Todos los períodos"
        options={periods.map((value) => ({ value, label: formatPeriodOption(value) }))}
        className={selectClass}
        aria-label="Período de emisión"
      />
      <OptionSelect
        value={cliente}
        onValueChange={(value) => setFilter("cliente", value)}
        emptyLabel="Todos los clientes"
        options={clients.map((client) => ({ value: client.id, label: client.name }))}
        className={selectClass}
        aria-label="Cliente"
      />
      <OptionSelect
        value={pago}
        onValueChange={(value) => setFilter("pago", value)}
        emptyLabel="Cualquier estado de pago"
        options={Object.entries(PAYMENT_LABELS).map(([value, label]) => ({ value, label }))}
        className={selectClass}
        aria-label="Estado de pago"
      />
    </ListingToolbar>
  )
}

// Ancho fijo: el trigger se dimensiona por su contenido y la barra de filtros
// saltaría de layout cada vez que cambia la opción elegida.
const selectClass = "w-full sm:w-48"

const PAYMENT_LABELS: Record<string, string> = {
  unpaid:   "Pendiente de pago",
  partial:  "Pago parcial",
  paid:     "Pagada",
  overpaid: "Pagada de más",
}

const DOCUMENT_LABELS: Record<string, string> = {
  accepted: "Aceptada por el SII",
  issued:   "Emitida",
  rejected: "Rechazada por el SII",
  draft:    "Pendiente de envío",
  void:     "Anulada",
  unknown:  "Sin estado",
}

const SOURCE_LABELS: Record<string, string> = {
  factura_en_linea: "FacturaEnLínea",
  chipax:           "Chipax",
  manual:           "Carga manual",
}

function chip(key: string, label: string, displayValue: string | null, inBar: boolean): ActiveFilterChip | null {
  return displayValue ? { key, label, value: displayValue, displayValue, inBar } : null
}
