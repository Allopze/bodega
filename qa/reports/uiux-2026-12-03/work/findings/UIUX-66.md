# UIUX-66 — Los editores de roles y de usuarios muestran claves de módulo en bruto (10 de 21 en roles, 14 de 21 en usuarios) con dos mapas distintos

Severidad: Medium · Área: Administración y shell

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3456-3477._

---

#### UIUX-66 — Los editores de roles y de usuarios muestran claves de módulo en bruto (10 de 21 en roles, 14 de 21 en usuarios) con dos mapas distintos

**Severidad:** Medium

**Regla incumplida:** A6 (nunca mostrar el valor crudo de un enum/clave); `components/AGENTS.md` (arreglar en la capa compartida; no mantener dos copias)

**Rutas afectadas:** /admin/roles (hoja «Editar/Nuevo rol»), /admin/usuarios (hoja «Nuevo/Editar usuario» → «Excepciones de permisos»)

**Archivo y líneas:**
app/(app)/admin/roles/role-form.tsx:48-65 (`MODULE_LABELS` con 12 claves, `moduleLabel` devuelve la clave si falta); app/(app)/admin/usuarios/user-form.helpers.ts:123-135 (`MODULE_LABELS` con 7 claves); consumidores app/(app)/admin/usuarios/permission-section.tsx:36,68

**Evidencia:** [ejecución] `select module, count(*) from permissions group by 1` → 21 módulos (admin, analytics, approvals, billing, combustibles, deliveries, feedback, flota, mantencion_equipos, operations, ppa, prevention, purchasing, receiving, reports, repuestos, requests, servicios, sst, ti, warehouse). Al abrir «Editar rol» las cabeceras de grupo sin etiqueta son: `analytics, billing, deliveries, feedback, mantencion_equipos, operations, ppa, repuestos, servicios, ti` (lista leída del DOM). En el editor de usuarios sólo 7 módulos tienen etiqueta, el resto aparece como `combustibles`, `flota`, `prevention`, `sst`, `ti`, `billing`… Captura: `qa/reports/uiux-2026-12-03/ADM-roles-modulos-crudos-desktop.png`.

**Impacto concreto:** quien asigna permisos (la tarea de mayor riesgo del panel) lee `mantencion_equipos` o `ppa` en vez de «Mantención de equipos» o «PPA» y, en el editor de usuarios, los 129 permisos de Prevención (de 310) aparecen bajo la clave `prevention`; con dos mapas distintos, el mismo módulo se llama distinto según la pantalla.

**Corrección:** un solo mapa derivado del registry (`modules/registry.ts`/manifest: etiqueta por módulo de permiso) importado por ambos formularios, con un test que falle si un `permissions.module` de la BD/seed no tiene etiqueta. Eliminar las dos copias locales.

**Novedad:** Nuevo

**Origen:** ADM-03
