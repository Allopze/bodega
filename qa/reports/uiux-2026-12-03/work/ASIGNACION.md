# Asignación de agentes — AUDITORIA_UI_UX_2026-12-03

Cada agente tiene **propiedad exclusiva** de las rutas listadas. Nadie más las edita.
Las rutas **compartidas** (`app/globals.css`, `components/ui/**`, `components/layout/**`,
`components/charts/**`, `lib/hooks/**`, `lib/auth/**`, `components/__tests__/**`,
`eslint.config.mjs`) pertenecen **sólo** a los agentes `S-*`. Los agentes `A-*` no las tocan:
dejan nota en su reporte.

## Ola 1 — fundación + áreas independientes

### S-HOOKS (capa de formularios)
Hallazgos: UIUX-01, UIUX-02, UIUX-53, UIUX-60
Rutas propias: `lib/hooks/**`, `lib/observability/**`, `lib/toast*`, `lib/network-error*`,
`lib/validation/**`, `components/ui/submit-button.tsx`
Fuera: cualquier `app/**` (los formularios de cada área los migra el agente de esa área;
S-HOOKS entrega el hook y una guía de migración).

### S-TOKENS (tokens del tema + guardas)
Hallazgos: UIUX-03 (parte `globals.css` + `global-error.tsx` no), UIUX-30, UIUX-36, UIUX-259
Rutas propias: `app/globals.css`, `eslint.config.mjs`, `components/__tests__/**`
Nota: los usos de tokens inexistentes en archivos de área los corrige cada `A-*`.
S-TOKENS define los alias que falten y la prueba que falla ante un `var(--color-*)` no definido.

### S-SHELL (shell, navegación, búsqueda de barra)
Hallazgos: UIUX-05, UIUX-16 (sólo `ROUTES_WITH_OWN_SEARCH` y la barra), UIUX-45, UIUX-49
(sólo cajón y `Select`), UIUX-50 (sólo `components/ui` y `components/layout`), UIUX-74
Rutas propias: `components/layout/**`, `components/ui/header-signals.tsx`,
`components/ui/mobile-nav*`, `app/(app)/layout.tsx`

### S-PRIM-A (tablas y diálogos)
Hallazgos: UIUX-15, UIUX-18, UIUX-21, UIUX-44, UIUX-47
Rutas propias: `components/ui/data-table*`, `components/ui/row-actions*`,
`components/ui/confirm-dialog*`, `components/ui/dialog*`, `components/ui/sheet*`,
`components/ui/dropdown-menu*`, `components/ui/page-header*`, `components/ui/empty-state*`

### S-PRIM-B (controles de formulario)
Hallazgos: UIUX-22, UIUX-46, UIUX-48, UIUX-51, UIUX-52, UIUX-54, UIUX-96, UIUX-117
Rutas propias: `components/ui/checkbox*`, `components/ui/select*`, `components/ui/combobox*`,
`components/ui/field*`, `components/ui/input*`, `components/ui/switch*`,
`components/ui/choice-card-group*`, `components/ui/kbd*`, `components/ui/command*`,
`components/ui/tooltip*`, `components/ui/file-dropzone*`

### S-CHARTS (gráficos)
Hallazgos: UIUX-37, UIUX-55, UIUX-56, UIUX-57, UIUX-58, UIUX-59, UIUX-258
Rutas propias: `components/charts/**`, `lib/chart-palette.ts`, `components/ui/chart*`,
`components/dashboard/**`

### S-AUTH (autorización de servidor)
Hallazgos: UIUX-04, UIUX-06, UIUX-38, UIUX-39, UIUX-40, UIUX-41, UIUX-42, UIUX-43, UIUX-257
Rutas propias: `lib/auth/**`, `lib/services/**`, `modules/**`,
`app/(app)/admin/usuarios/actions*`, `app/api/reportes/**`, `app/api/export/**`
Fuera: pantallas (`page.tsx`) de usuarios y roles: las ve `A-ADMIN` (sólo reflejo de UI).

### A-MANT (Mantención y PWA del mecánico)
Hallazgos: UIUX-105…110, UIUX-225…237, UIUX-260
Rutas propias: `app/(app)/mantencion/**`, `app/(mecanico)/**`, `components/mantencion/**`,
`lib/mantencion/**`

### A-COMB1 (Combustible: ajustes, fuentes, TAE)
Hallazgos: UIUX-10, UIUX-88…96, UIUX-209…213
Rutas propias: `app/(public)/tae/**`, `app/(app)/combustibles/ajustes/**`,
`app/(app)/combustibles/fuentes/**`, `app/(app)/combustibles/tae/**`,
`components/combustibles/field-load/**`, `components/combustibles/import-*`

### A-PREV2 (Prevención: formularios públicos y resto)
Hallazgos: UIUX-13, UIUX-14, UIUX-24, UIUX-26, UIUX-124…136, UIUX-249…256
Rutas propias: `app/(public)/ppa/**`, `app/(public)/reportar-incidente/**`,
`app/(public)/acuse/**`, `app/(app)/prevencion/{capa,cgrd,cphs,higiene,emergencias,documentacion,constancias,coordinacion,epp-preventivo,evaluaciones,privacidad,requisitos-legales,indicadores*,faenas,trabajador,nueva,incidentes,permisos}`
(salvo `permisos` que es de A-PREV1), `components/prevention/**`
