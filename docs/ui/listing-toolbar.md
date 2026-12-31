# `ListingToolbar`: la barra de los listados

Toda lista que se consulta (tabla, tarjetas, tablero) pone sus vistas, filtros y controles en `ListingToolbar`
(`components/ui/listing-toolbar.tsx`). La barra sólo ordena las piezas: los criterios, los conteos, los permisos, los parámetros y
qué borra «Limpiar» son de cada módulo.

| Zona | Prop | Qué va | Qué no va |
|---|---|---|---|
| Vistas | `views` | `StageTabs` (un parámetro) o `ListingViews` (varios, o estado local): recortes excluyentes de los mismos datos, con su total | Pestañas que llevan a otra página o cambian los datos (`Tabs`, `SectionNav`); lista/calendario, unidad o granularidad (`SegmentedControl`, en `children`) |
| Búsqueda | `search` | `FilterSearchInput`, sólo si la ruta está en `ROUTES_WITH_OWN_SEARCH` | Un buscador donde ya filtra el TopBar |
| Criterios a la vista | `children` | Los de uso diario: período, faena | Más de seis (A2); uno que ya está en las vistas (A5) |
| Criterios secundarios | `overflowFilters`, `activeCount` | La hoja «Filtros», o «Más filtros» si ya hay criterios a la vista. Cada control con `Field` y su rótulo | Acciones |
| Condiciones | `activeChips`, `onRemoveChip`, `onClearAll` | Un chip por condición; `inBar` si ya se lee en un control visible | |
| Acciones de la lista | `actions` | `SavedViews`, exportar esta lista | Crear, importar, invitar: `PageHeader.actions` |
| Presentación | (sola) | Densidad y «Columnas», que entrega la `DataTable` | Copias de esos controles |

## Una tabla, una barra

La `DataTable` recibe la barra en `toolbar`, la pinta encima y le pasa su densidad y su menú «Columnas» por contexto. Son los controles
de esa misma instancia, así que no hay estado que sincronizar, y la barra no se desmonta cuando la lista queda vacía.

```tsx
const { getFilter, setFilter, setFilters } = useUrlFilters()

<DataTable
  toolbar={
    <ListingToolbar
      views={<StageTabs tabs={tabs} ariaLabel="Etapa de la solicitud" />}
      activeChips={chips}
      activeCount={chips.length}
      onRemoveChip={(key) => setFilter(key, null)}
      onClearAll={() => setFilters({ faena: null, contrato: null })}
      overflowFilters={
        <Field label="Faena" htmlFor="lista-faena">
          <OptionSelect id="lista-faena" value={getFilter("faena")} onValueChange={(value) => setFilter("faena", value)} emptyLabel="Todas las faenas" options={worksites} />
        </Field>
      }
    />
  }
  …
/>
```

El componente de filtros puede venir hecho del servidor: `toolbar={<FleetFilters … />}` o una prop `toolbar` en la tabla del módulo.

- **Barra que alimenta varias tablas** (Compras): va fuera, sobre las secciones, y cada tabla conserva sus controles. Las etapas que sólo
  recortan una van en la barra de ésa.
- **Vista con más de un parámetro** (Personas): `ListingViews` con `params: { ver: "por-completar", vacaciones: null }`. `null` quita la
  clave: dos vistas incompatibles no quedan puestas a la vez, y lo que no se nombra se conserva.
- **Vista en estado local**: `ListingViews` con `onSelect`; son botones con `aria-pressed`.
- **Hoja con borrador**: `overflowFilters={({ close }) => …}` con su propio «Aplicar», y `overflowFooter={false}`.
- **Historial**: `historyMode` es `push` por defecto (Atrás vuelve a la vista anterior) y `replace` donde Atrás debe salir de la lista.

- **Espacio:** la barra trae su margen inferior. `className="mb-0"` sólo dentro de un contenedor con `gap-*`; en uno con `space-y-*` la deja pegada a la tabla.
- **Alcance de toda la página** (período, o faena y período en un tablero): va en `PageHeader.actions` con `PeriodControl` o `BoardScope`, donde
  no ocupa una fila. La barra es para lo que recorta una lista.
- **Clic en un gráfico o en una cifra que filtra**: la condición se lee y se quita con un chip de la barra de la página, o con `UrlFilterChips`
  si no hay otra.

## Agregar un criterio

1. Léelo y valídalo en el servidor (o en el filtro del cliente) y súmalo al exportador si la lista exporta.
2. Pon su control en `children` o en la hoja, y escribe con `useUrlFilters` (`app/AGENTS.md`, «Navigation and scroll preservation»).
3. Agrega su chip, su clave a `onClearAll` y, si va en la hoja, a `activeCount`.
4. Si es la faena de la vista, `useWorksiteFilterPresence()` en el componente que renderiza la barra, no dentro de la hoja: cerrada, no
   está montada.

## Cuántas filas

Lo ideal es una en 1366 px con el menú abierto (~1050 px útiles). Si no cabe, los controles bajan solos a una segunda; pasa criterios a
la hoja cuando con eso quede en una, o cuando los controles por sí solos ocupen más de una. Ningún criterio se esconde sin chip.

## Revertir

La migración no cambió parámetros, consultas ni datos. Cada área tiene su commit (`git log --grep ListingToolbar`), y su versión anterior importa
`@/components/ui/filter-toolbar`, un puente que el último borró. Para devolver una sola área:

```bash
git revert --no-commit <commit del área>
git show "<commit «ListingToolbar une vistas…»>:components/ui/filter-toolbar.tsx" > components/ui/filter-toolbar.tsx
```

Probado con TI: tipos y pruebas del área en verde. `lib/__tests__/listing-toolbar-usage.test.ts` puede nombrar pantallas que volvieron atrás: es lo
esperado mientras dure la reversión.
