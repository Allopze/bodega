# UIUX-198 — Cabecera de la ficha del equipo: 3–4 botones para editar la misma entidad y «Dar de baja» en una franja aparte (sólo en Resumen)

Severidad: Low · Área: Bodega, TI, Flota y Control operacional

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6702-6723._

---

#### UIUX-198 — Cabecera de la ficha del equipo: 3–4 botones para editar la misma entidad y «Dar de baja» en una franja aparte (sólo en Resumen)

**Severidad:** Low

**Regla incumplida:** app/AGENTS.md regla 5 (acciones de página en `PageHeader.actions`, nunca barra intermedia); test de los 5 segundos

**Rutas afectadas:** `/flota/[id]` (Resumen), `/flota/[id]/flota`, `/flota/[id]/mantencion`, `/flota/[id]/combustible`

**Archivo y líneas:**
`app/(app)/flota/[id]/_estado/vehicle-estado-control.tsx:35-46` (franja `<div className="mb-3 flex …">` con «Dar de baja»/«Reactivar equipo» fuera del `PageHeader`); `app/(app)/flota/[id]/page.tsx:78-80` (la franja sólo se monta aquí); `app/(app)/flota/[id]/_ficha/ficha-chrome.tsx:73-75` («Propietario y ubicación» + «Editar vehículo»); `app/(app)/flota/[id]/flota/page.tsx:98` (+ «Cambiar faena» + insignia)

**Evidencia:** [estático] (no se pudo ver en ejecución: la BD de auditoría no tiene las filas `flota:decommission` ni `flota:reactivate` en `permissions`, y en `OPE-ficha-resumen-desktop.png` el administrador ve sólo «Propietario y ubicación» y «Editar vehículo»). `grep VehicleFichaEstado` → una sola página lo renderiza (`flota/[id]/page.tsx`); `openVehicleFicha` redirige a la pestaña única cuando `ctx.areas.length === 1` (`page.tsx:62`), así que un usuario con `flota:decommission` y una sola área nunca ve «Dar de baja»; en las otras tres pestañas tampoco está aunque «Historial de estado operacional» (`flota/page.tsx:243`) vive en la pestaña Flota.

**Impacto concreto:** acciones de la misma entidad repartidas entre tres diálogos y una franja; la baja (la más grave) es la menos descubrible y depende de la pestaña por la que se entró.

**Corrección:** llevar «Dar de baja»/«Reactivar» al menú de acciones del `PageHeader` de todas las pestañas (un solo `RowActions`-like «Más acciones» con Propietario, Editar, Cambiar faena, Dar de baja) y dejar la línea de estado sólo como texto.

**Novedad:** Nuevo

**Origen:** OPE-13
