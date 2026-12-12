# Auditorías

Auditorías puntuales del sistema. Se guardan aquí —aunque el alcance sea un solo módulo—
para que la serie histórica quede en un solo lugar; el detalle de dominio vive en la carpeta
del dominio (`mantencion/`, `prevencion/`, `facturacion/`…).

## Convención

- Nombre: `AUDITORIA_<TEMA>_<AAAA-MM-DD>.md` (guiones bajos). Hay dos excepciones
  heredadas con guiones (`AUDITORIA-FUNCIONAL-PREVENCION-2026-11-30.md`) que se mantienen
  porque `qa/reports/uiux-2026-12-03/` las cita por nombre.
- Sin fecha en el nombre solo si es una serie viva: `AUDITORIA_UI_UX_INSPECCIONES.md`,
  `AUDITORIA_VISUALIZACIONES_CHOME.md`.
- Cada auditoría declara alcance, método, hallazgos con severidad y estado. Las correcciones
  se implementan en código; la auditoría no se reescribe: si hay seguimiento, va en un
  documento nuevo con su fecha.
- Los hallazgos derivados de `AUDITORIA_UI_UX_2026-12-03.md` se extrajeron a
  `qa/reports/uiux-2026-12-03/work/findings/` (un archivo por hallazgo). Ese directorio de
  QA cita el nombre del informe, no su ruta.

## Series

| Serie | Archivos |
|---|---|
| Control operacional | `2026-08-20`, `2026-11-28` |
| UI/UX | `2026-12-03`, `UI_UX_INSPECCIONES`, `VISUALIZACIONES_CHOME` |
| Mantención | `UI_MANTENCION_2026-11-28`, `SIMPLIFICACION_UI_MANTENCION_2026-11-30` |
| Prevención / PDTP | `PDTP_ACREDITACION_2026-09-01`, `PDTP_EJECUCION_2026-09-03`, `PREVENCION_RESPONSABLES_2026-09-05`, `PREVENCION_EJECUCION_SUBMODULOS_2026-09-06`, `FUNCIONAL_PREVENCION_2026-11-30` |
| EPP | `CATALOGO_EPP_2026-09-07`, `TALLAS_EPP_2026-09-03`, `TALLAS_EPP_2026-09-08`, `TALLAS_VARIANTES_ITEMS_2026-09-06` |
| Trazabilidad | `TRAZABILIDAD_2026-09-05`, `TRAZABILIDAD_PANTALLA_2026-09-05` |
| TI / frontend | `MODULO_TI_2026-09-07`, `MODULO_TI_2026-11-08`, `REACT_DOCTOR_2026-08-30` |
| Transversales | `INTEGRAL_CHOME_2026-09-12`, `AJUSTES_2026-12-10`, `COMPARATIVA_ODOO_ERPNEXT_BODEGA_2026-09-07`, `DTE_CHIPAX_2026-08-20`, `VERIFICACION_AUDITORIA_2026-09-12` |
