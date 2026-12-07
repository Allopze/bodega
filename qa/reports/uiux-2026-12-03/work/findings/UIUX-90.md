# UIUX-90 — «Vincular» una patente, equipo o faena en la ficha de un archivo importado: `Select` sin búsqueda ni identidad, sin confirmación y con efecto permanente

Severidad: Medium · Área: Combustibles (ajustes, fuentes, TAE)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4018-4039._

---

#### UIUX-90 — «Vincular» una patente, equipo o faena en la ficha de un archivo importado: `Select` sin búsqueda ni identidad, sin confirmación y con efecto permanente

**Severidad:** Medium

**Regla incumplida:** Checklist: «destructive-action confirmation» y «terminology consistency»; Prioridad: integridad de datos; TB1 (vehículos con `VehicleIdentity`); components/AGENTS.md (primitivos compartidos: `OptionSelect`/`Combobox` existen)

**Rutas afectadas:** `/combustibles/fuentes/archivos/[tipo]/[id]` (tipos `tarjeta` y `planilla`)

**Archivo y líneas:**
`app/(app)/combustibles/importar/batch-detail-actions.tsx:35-43` (`LinkPlateForm`), `app/(app)/combustibles/importar/operaciones/batch-detail-actions.tsx:35-43,70-78` (`LinkOperationVehicleForm`, `LinkOperationWorksiteForm`), `app/(app)/combustibles/actions-consumos.ts:526-560` (la acción actualiza todos los registros del lote **y** inserta un `fuelProviderMappings` activo para los reportes futuros)

**Evidencia:** [sólo estático] `SelectItem` = `{v.plate}` solamente (sin código interno ni tipo de equipo); lista completa de equipos del alcance en un `Select` de Radix sin búsqueda; `aria-label="Elegir vehículo…"` idéntico en todas las filas de «Patentes sin vincular» (el nombre no dice de qué patente es); el botón `Vincular` ejecuta directamente. El texto de la sección dice «quedan vinculadas para los próximos reportes» (`tarjeta-detail.tsx:83`).

**Impacto concreto:** vincular mal una patente a otro equipo reasigna litros y rendimiento de todo el lote y queda como mapeo vigente para los siguientes reportes de Copec; no hay confirmación y la única salida es revertir el archivo entero.

**Corrección:** reemplazar el `Select` por el `Combobox`/`OptionSelect` compartido con búsqueda y opción «código · patente · tipo» (`VehicleIdentity`), poner la patente en el `aria-label` («Equipo para la patente AB1234») y pasar «Vincular» por `ConfirmDialog` que diga «Todas las cargas de AB1234 de este archivo y los reportes futuros irán a EQ-012».

**Novedad:** Nuevo

**Origen:** CMB1-05
