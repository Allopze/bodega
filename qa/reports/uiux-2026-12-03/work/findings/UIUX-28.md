# UIUX-28 — Botones primarios, pestañas y chips de selección armados a mano en vez de `Button`, `Tabs`/`StageTabs` y `SegmentedControl`

Severidad: Medium · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2219-2280._

---

#### UIUX-28 — Botones primarios, pestañas y chips de selección armados a mano en vez de `Button`, `Tabs`/`StageTabs` y `SegmentedControl`

**Severidad:** Medium

**Regla incumplida:** DESIGN.md §Button; app/AGENTS.md regla 8 («Botones primarios: usa `<Button variant="primary">`»); components/AGENTS.md

· AGENTS.md «Reuse Before Creating»; `components/AGENTS.md` (arreglar en la capa compartida); DESIGN.md «Período: tres patrones» (enlace que sólo cambia la consulta usa `replace` + `scroll={false}`)

· components/AGENTS.md («inconsistencias → inspeccionar el primitivo»; no reimplementar); A5; WCAG 2.2 4.1.2 y 2.5.8; DESIGN.md § Accesibilidad (44 px en móvil)

· Método 6 (primitivos compartidos), DESIGN.md A2 («nunca un eyebrow encima»), components/AGENTS.md (arreglar en la capa compartida)

**Rutas afectadas:** `/bodega`, `/admin/plantillas`, `/admin/backups`, `/admin/folios`, `/prevencion/privacidad/auditoria`, `/ti/tickets`, `/ti/garantias`

Además (OPE-15): `/ti/tickets`, `/bodega`, `/bodega/documentos`

Además (PV2-12): /prevencion/cphs, /prevencion/higiene, /prevencion/emergencias

Además (PV1-05): /prevencion/pdtp, /prevencion/pdtp/actividades, /prevencion/pdtp/programas, /prevencion/pdtp/[programId]

**Archivo y líneas:**
`app/(app)/bodega/bodega-sections.tsx:83`, `:96` (`<Link>` con `bg-[var(--color-primary)] … text-[13px] … text-white`); `app/(app)/admin/plantillas/template-list.tsx:200`; `app/(app)/admin/backups/backup-settings-form.tsx:156`; `app/(app)/admin/folios/sequence-list.tsx:213`; `app/(app)/prevencion/privacidad/auditoria/page.tsx:40`; pills: `app/(app)/ti/tickets/status-pills.tsx:63`, `app/(app)/ti/garantias/warranty-filters.tsx:55`

Además (OPE-15): `app/(app)/ti/tickets/status-pills.tsx:36-72` (pastillas con contador = `StageTabs`, pero con `<Link scroll={false}>` sin `replace`: cada pastilla agrega una entrada al historial); `app/(app)/bodega/bodega-view-tabs.tsx:56-96` (tira de pestañas hecha a mano); `app/(app)/bodega/stock-table.tsx:392-410` («Agrupar stock» = `SegmentedControl` hecho a mano, `min-h-11 … sm:min-h-7`)

Además (PV2-12): app/(app)/prevencion/cphs/committee-list.tsx:106-120 (tres `<button aria-pressed>` dentro de un `div`, sin `role="tablist"`, sin `max-w-full overflow-x-auto`); app/(app)/prevencion/higiene/hygiene-dashboard.tsx:145-151 (`role="tablist"` + `role="tab"` sin `tabpanel`, sin flechas ni `aria-controls`); app/(app)/prevencion/emergencias/emergency-list.tsx:181-188 (igual). Los primitivos existen y los usan CAPA e Incidentes: `components/ui/stage-tabs.tsx`, `components/ui/tabs.tsx`, `components/ui/segmented-control.tsx`.

Además (PV1-05): app/(app)/prevencion/pdtp/pdtp-sheet-table-ui.tsx:138-209 (`PdtpActivitySummary`, botones `aria-pressed` propios), :283-319 (`PdtpPlanViewToggle`, mismo patrón), :456-459 (`eyebrow="Vista"`), :365-424/:633-683 (pickers con `<span className="text-eyebrow">` al costado); app/(app)/prevencion/pdtp/pdtp-sheet-table.tsx:428-434 (botón «Colapsar meses» propio); app/(app)/prevencion/pdtp/actividades/pdtp-activities-filters.tsx:186-195 (`eyebrow="Vista"`) y :266-294 (`LabelledSelect`, copia de los pickers)

**Evidencia:** [sólo estático] 
```
status-pills.tsx:63  className={`inline-flex min-h-11 items-center rounded-full px-3 py-1 text-xs font-semibold … ${active ? "bg-[var(--color-primary)] text-white" : "bg-[var(--color-surface-2)] …"}`}
```
`SegmentedControl` ya acepta ítems con `href`/`scroll={false}` (`components/ui/segmented-control.tsx`).

Evidencia adicional (OPE-15): [estático] `components/ui/stage-tabs.tsx` (contadores, `historyMode="replace"`, borde de scroll en móvil), `components/ui/segmented-control.tsx` y `components/ui/section-nav.tsx` ya existen y se usan en Solicitudes, Compras, Licencias y Turnos.

Evidencia adicional (PV2-12): [código] clases `rounded px-3 py-1 text-sm` ≈ 28 px de alto (< 44 px móvil); el comentario de higiene-dashboard.tsx:143 ya documenta que «las cuatro pestañas no caben en 320 px y se salían 30 px del pozo», pero la tira de CPHS —con «Revisión por la dirección (n)»— no recibió el arreglo. [sólo estático] no se pudo reproducir el desborde en móvil: el servidor de pruebas se saturó (ERR_EMPTY_RESPONSE) al intentar `/prevencion/cphs` a 390 px.

Evidencia adicional (PV1-05): [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__actividades.jpg: «Vista» flota arriba del segmentado mientras «Faena», «Período» y «Hoja» van en línea a la izquierda; la fila de chips de estado, el conmutador «Cifras» y «Ver todos los meses» usan tres estilos de botón distintos. El propio comentario del archivo reconoce la duplicación (pdtp-activities-filters.tsx:12-37: «Existe en vez de reusar los `Pdtp*Picker`…»).

**Impacto concreto:** cinco botones con alto, radio y estados propios (`template-list.tsx:200` además usa el hover inexistente `--color-primary-shade`, SCN-08); los dos filtros de TI duplican el patrón de pestañas por estado de la plataforma.

También (OPE-15): «Atrás» en Mesa de ayuda recorre cada filtro de estado que se probó en vez de salir de la lista; tres estilos de pestañas en el mismo módulo.

También (PV2-12): un `role="tab"` sin tabpanel/flechas rompe el patrón ARIA para lector de pantalla y teclado (las flechas no mueven entre pestañas); el blanco de 28 px y el desborde en teléfono afectan a quien consulta desde terreno.

También (PV1-05): tres sub-sistemas de controles en una pantalla; cada cambio de estilo hay que repetirlo en dos copias; los chips propios miden unos 24 px de alto en móvil (estimado por sus clases `px-2.5 py-1 text-2xs`; no medido).

**Corrección:** `<Button asChild variant="primary" size="sm"><Link …/></Button>` y `SegmentedControl items={[{label,count,href}]}`.

Variante (OPE-15): `StageTabs historyMode="replace"` para las pastillas de estado (con `countTone` para los vencidos), `SectionNav`/`StageTabs` para las vistas de Bodega y `SegmentedControl` para «Agrupar»; borrar los tres componentes locales.

Variante (PV2-12): `StageTabs param="tab"` (o `SegmentedControl`) con contadores sobre la pestaña, igual que `capa-list.tsx`/`incident-list.tsx`.

Variante (PV1-05): `SegmentedControl` tiene modo `onClick` (segmented-control.tsx:9-35): usarlo para estado, «Cifras» y meses; quitar `eyebrow` de los controles de barra (rótulo adentro o `aria-label`); unificar `Pdtp*Picker` y `LabelledSelect` en un único `LabelledSelect` compartido que mute la URL con `useUrlFilters`.

**Novedad:** Nuevo

**Origen:** SCN-18, OPE-15, PV2-12, PV1-05
