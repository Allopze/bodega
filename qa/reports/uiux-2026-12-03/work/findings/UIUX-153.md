# UIUX-153 — En el teléfono «Columnas» sigue visible y no cambia nada: las tarjetas móviles ignoran la visibilidad de columnas

Severidad: Low · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5627-5652._

---

#### UIUX-153 — En el teléfono «Columnas» sigue visible y no cambia nada: las tarjetas móviles ignoran la visibilidad de columnas

**Severidad:** Low

**Regla incumplida:** app/(app)/AGENTS.md TB6 (la tarjeta móvil es la unidad principal); Checklist: responsive overflow and clipping / control que no hace nada

**Rutas afectadas:** `/solicitudes` (verificada a 390 px) y las otras 10 listas que combinan `enableColumnToggle` con `renderMobileCard`: `/compras`, `/control-operacional` (activos), `/ti/bajas`, `/ti/tickets`, `/ti/asignaciones`, `/ti/mantenciones`, `/ti/activos`, `/prevencion/pdtp/acciones`, `/admin/taxonomia-sst`, `/admin/desviaciones`

**Archivo y líneas:**
components/ui/data-table.tsx:285-301 (la barra con «Columnas» sólo se oculta bajo `sm` cuando `!enableColumnToggle`, línea 300), 340-375 (el menú actúa sobre `visibleKeys`), 382 (`TableRoot … className="hidden md:block"` cuando hay `renderMobileCard`), 456-482 (las tarjetas las emite `renderMobileCard` sin `visibleKeys`)

**Evidencia:** [ejecución] captura `qa/reports/uiux-2026-12-03/PRI-audit-solicitudes-mobile.png`: a 390 px el botón «Columnas» (con engranaje) aparece sobre la lista de tarjetas; la tabla está oculta, así que marcar o desmarcar columnas no modifica ninguna tarjeta.
```
onlyTableControls && !enableColumnToggle && "max-sm:hidden",     // con enableColumnToggle la fila se queda en móvil
<TableRoot ... className={renderMobileCard ? "hidden md:block" : undefined}>
```

**Impacto concreto:** en el teléfono hay un control con aspecto de configuración que no tiene efecto; se suma a la fila de filtros (más alto que el resto) y confunde a quien espera ocultar datos de la tarjeta.

**Corrección:** en `data-table.tsx` ocultar el selector de columnas y la densidad bajo `md` cuando hay `renderMobileCard` (`max-md:hidden` sobre el contenedor de «Columnas»); el resto de la fila (buscador, acciones) sigue.

**Novedad:** Nuevo

**Origen:** PRI-27
