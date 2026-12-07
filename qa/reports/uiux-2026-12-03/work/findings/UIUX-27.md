# UIUX-27 — A4: estados vacíos escritos a mano (≈ 90) sin CTA real en vez de `EmptyState`, y tiles con «0» pelado

Severidad: Medium · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2157-2217._

---

#### UIUX-27 — A4: estados vacíos escritos a mano (≈ 90) sin CTA real en vez de `EmptyState`, y tiles con «0» pelado

**Severidad:** Medium

**Regla incumplida:** A4 (qué significa + qué hacer + CTA real; `EmptyState`)

· A4 (EmptyState con qué significa + qué hacer + CTA real), Checklist: empty state + real CTA

· A4 (qué significa + qué hacer + CTA real), A1 (un tile vacío muestra la acción para dejar de estarlo, nunca «0» pelado), Checklist «empty state + real CTA»

· A4, 5-second test, TB5, Método 6

**Rutas afectadas:** transversal; los que son la pantalla entera: `/admin/flota-catalogos/estanques-combustible`, `/admin/flota-catalogos/tipos-equipo`, `/admin/flota-catalogos/productos-combustible`, `/combustibles/pagos/estados`, `/prevencion/pdtp`, `/combustibles/consumo/motor-en-vacio`

Además (PV1-06): /prevencion/pdtp, /prevencion/pdtp/programas, /prevencion/pdtp/actividades, /prevencion/pdtp/[programId]/editar (pestaña Actividades), /prevencion/pdtp/acciones (ver PV1-02)

Además (PV2-36): /prevencion/requisitos-legales, /prevencion/capa

Además (PV1-26): /prevencion/pdtp/aprobaciones

**Archivo y líneas:**
`app/(app)/admin/flota-catalogos/estanques-combustible/storage-catalog.tsx:67`; `app/(app)/admin/flota-catalogos/tipos-equipo/equipment-type-catalog.tsx:35`; `app/(app)/admin/flota-catalogos/productos-combustible/product-catalog.tsx:22`; `app/(app)/combustibles/pagos/estados/page.tsx:126`; `app/(app)/prevencion/pdtp/page.tsx:333`, `:359`; `app/(app)/combustibles/consumo/motor-en-vacio/page.tsx:122`, `…/top-equipment-table.tsx:16`, `…/equipment-month-table.tsx:30`; `app/(app)/prevencion/cgrd/cgrd-workbench.tsx:244`, `:338`, `:370`, `:411`; `app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:331`, `:385`, `:423`; `app/(app)/facturacion/sincronizacion/page.tsx:219`, `:322`; `app/(app)/ti/accesos/checklists-panel.tsx:193` (lista de 91 con el comando de abajo)

Además (PV1-06): app/(app)/prevencion/pdtp/page.tsx:311-365 (tres `<div className="rounded-xl border … text-center">`); app/(app)/prevencion/pdtp/programas/page.tsx:87-98; app/(app)/prevencion/pdtp/pdtp-sheet-table.tsx:447-460 y :614-620 («Sin resultados para este filtro / Prueba seleccionando “Todas”», sin botón); app/(app)/prevencion/pdtp/[programId]/editar/tabs/actividades-tab.tsx:271-274 («Sin actividades. Agrega una actividad…», sin botón)

Además (PV2-36): app/(app)/prevencion/requisitos-legales/legal-requirements-workbench.tsx:59-61 (tres `EmptyState` sin `action`: «Sin requisitos registrados», «Sin decisiones de aplicabilidad», «Sin brechas…») y :57 (tiles `0`, `0`, `0/0`, `0`); app/(app)/prevencion/capa/capa-list.tsx:194-200 (`action` sólo `hayFiltroActivo ? <Button>Ver todas</Button> : undefined`)

Además (PV1-26): app/(app)/prevencion/pdtp/aprobaciones/page.tsx:165-216; app/(app)/prevencion/pdtp/aprobaciones/review-requests-section.tsx; not-applicable-review-section.tsx; weekly-scheduled-section.tsx

**Evidencia:** [sólo estático] `rg -n '<(p|div|td|li|span|TableCell)\b[^>]*>\s*(No hay|No se …|Sin resultados|Aún no|Todavía no|Sin …)'` → 91 coincidencias; `EmptyState` se usa 318 veces. Muchas son microcopias dentro de una ficha («Sin mediciones registradas»), pero 6 son la pantalla principal sin CTA.
```
storage-catalog.tsx:67  {rows.length === 0 && <p className="border border-dashed … p-8 text-sm …">Aún no hay estanques. Crea el primero para habilitar recepciones y entregas desde estanque.</p>}
```

Evidencia adicional (PV1-06): [sólo estático] el resto de las pantallas del módulo usa `EmptyState` (pdtp/actividades/page.tsx:74, aplicabilidad, cobertura). Ejemplo: `pdtp-sheet-table.tsx:456: <p className="font-medium …">Sin resultados para este filtro</p>` + `Prueba seleccionando “Todas”` como texto pegado, no botón.

Evidencia adicional (PV2-36): [ejecución] `/prevencion/requisitos-legales` (base mock sin requisitos): cuatro tiles «0 / 0 / 0/0 / 0» y «Sin requisitos registrados · Crea requisitos por artículo o cláusula, no sólo por nombre de norma.» sin botón (`qa/reports/uiux-2026-12-03/PV2-reqlegales-desktop.png`); el único camino es «Nuevo requisito» en la cabecera, que la captura aún no mostraba. [código] CAPA sin datos: «Aún no hay acciones CAPA» sin botón aunque el usuario con `prevention:capa:manage` tiene «Nueva acción» en la cabecera.

Evidencia adicional (PV1-26): [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__aprobaciones.jpg: la primera sección es una caja con «Sin pendientes» y sin título; las otras tres usan `EmptyState` compacto centrado con su cabecera; ninguna ofrece CTA («Ir a Actividades»).

**Impacto concreto:** en las 6 pantallas sin lista el texto es un párrafo con borde discontinuo sin botón (el CTA «Crear el primero» está en otra parte de la página).

También (PV1-06): mensajes inconsistentes (con y sin borde, con y sin botón); «Prueba seleccionando Todas» obliga a buscar el chip de arriba en vez de ofrecer «Ver todas».

También (PV2-36): el registro legal es justo el módulo que parte vacío (LEG-03 de la auditoría funcional): la primera persona que entra lee el texto de ayuda, no encuentra qué pulsar y las cuatro cifras en cero no le dicen qué falta.

También (PV1-26): con la bandeja al día la pantalla es un muro de cuatro «Sin…»; el patrón de la primera difiere del resto.

**Corrección:** `EmptyState compact` con `action` en las pantallas-lista; mantener la microcopia de ficha como texto `text-subtle`.

Variante (PV1-06): reemplazar por `EmptyState` (con `action` = «Ver todas las actividades» que limpia `estado`, «Agregar actividad», «Crear programa para {año}» según permiso). El panel del PDTP y el de programas deberían compartir el componente de PV1-02.

Variante (PV2-36): `EmptyState action={canAssess ? <CreateRequirementDialog …/> : undefined}` en la primera pestaña (y «Importar» si existe); en CAPA, `action={canManage ? <ManualCapaDialog …/> : undefined}`; cuando `requirementsInForce === 0` ocultar la tira de tiles o mostrar «Sin requisitos: crea el primero».

Variante (PV1-26): una sola cabecera «Para aprobar (N)» con secciones colapsadas cuando están en 0 y un único estado vacío con enlace a Actividades.

**Novedad:** Nuevo

**Origen:** SCN-21, PV1-06, PV2-36, PV1-26
