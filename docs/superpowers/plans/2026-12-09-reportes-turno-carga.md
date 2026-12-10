# Carga de «Reportes de turno» en papel (Reporte de Equipos) — 2026-12-09

## Por qué

En producción hay 130 ejecuciones programadas del Reporte de Equipos (Santa Fe, desde el 14-11:
H-14, H-15, H-4, KPL-133, KPL-134) y **ninguna transcrita**. Transcribir hoy es: buscar la
inspección de ese equipo y día, subir la foto y marcar unos 40 campos a mano, uno por uno. El
supervisor escanea los papeles del día con CamScanner (un PDF de 1 a 7 páginas, una página por
reporte; ejemplos reales en `reports/`, sin versionar: traen nombres y firmas).

Decisión del usuario: **lectura sólo local** (nada sale del servidor). Se lee lo que es
geometría —la tabla NORMAL/FALLA, la presencia de tinta, el N° impreso— y lo manuscrito del
encabezado lo teclea la persona con la foto al lado.

## Flujo

1. **Subir** (Control operacional › Mantención › «Reportes de turno», `/mantencion/reportes-turno`):
   uno o varios PDF/fotos + faena. Se separa en páginas, cada página se guarda como pendiente con
   su lectura.
2. **Revisar** (`/mantencion/reportes-turno/[pageId]`): foto a la izquierda (zoom, saltos a
   encabezado/tabla/observaciones/firmas), formulario a la derecha con lo leído propuesto. La
   persona elige el equipo (primero los que tienen reporte programado ese día) y la fecha, teclea
   horómetros y operador (con sugerencias del historial del equipo), revisa las filas marcadas
   «Revisar» y confirma.
3. **Registrar y siguiente**: completa la ejecución programada de ese equipo y día —o crea una si
   no hay— con `completeInspectionRun`, adjunta la página como documento fuente y pasa a la
   siguiente página pendiente.

## Contratos (ya escritos, no cambiar sin avisar)

- `lib/services/inspection-forms/read-reporte-equipos.ts` — `readReporteEquiposPage(image)`,
  `proposedResult(cell)`, tipos `PaperReadResult` y compañía. **Dueño: sesión principal.**
- `lib/services/prevention-inspections/paper-intake-types.ts` — tipos del servicio y de la UI.

## Línea 1 — datos y servicio (subagente)

Archivos exclusivos:
- `db/schema/prevention/inspections.ts` (sólo agregar la tabla nueva al final de la sección de
  documentos) + migración generada con `npm run db:generate`.
- `lib/services/inspection-forms/split-pages.ts` (+ test).
- `lib/services/prevention-inspections/paper-intake.ts` (+ export desde el índice del servicio si
  el patrón lo usa) + tests (unitarios de lo puro, PGlite del registro).
- `app/api/prevencion/inspecciones/intake/route.ts` (POST subida) y
  `app/api/prevencion/inspecciones/intake/[pageId]/imagen/route.ts` (GET imagen).
- `lib/services/pdtp/evidence-gc.ts`: el recolector de `storage/inspection-evidence/` sólo cuenta
  `prevention_inspection_answer_evidence`; debe contar también los documentos del run, la
  evidencia de hallazgos y las páginas nuevas (hoy no está programado, pero borraría las planillas).

Tabla `prevention_inspection_intake_pages`:
`id` (`inspg-…`), `worksite_id` → worksites, `template_code` (default `reporte_equipos`),
`batch_id`, `source_file_name`, `page_number`, `path` (bajo `storage/inspection-evidence/`),
`mime_type`, `file_size`, `checksum_sha256`, `extraction` jsonb (`PaperReadResult`),
`suggested_date` (yyyy-mm-dd), `status` (`pending|registered|discarded`, CHECK), `run_id` →
runs (set null), `discarded_reason`, `uploaded_by_user_id`, `registered_by_user_id`,
`registered_at`, `created_at`. Índice único parcial `(worksite_id, checksum_sha256)` donde
`status <> 'discarded'`; índice `(worksite_id, status, created_at)`.

Servicio (`paper-intake.ts`), firmas:
- `ingestPaperUpload({ worksiteId, fileName, mimeType, buffer, paperDate? }, access): Promise<IngestUploadResult>`
  — `prevention:inspections:ingest` + alcance de faena + `assertInspectionOperationEnabled()`.
  Separa con `splitUploadIntoPages`, guarda cada página JPEG, lee con `readReporteEquiposPage`
  (un fallo de lectura no tumba la subida: `EMPTY_READ`), deduplica por checksum. Fecha sugerida:
  `paperDate` o la del nombre del archivo (`dd-mm-yyyy`, `dd-mm-yy`) o `todayInChile()`.
  Máximo 30 páginas por archivo.
- `listIntakePages(access, { worksiteId?, status? }): Promise<IntakePageSummary[]>`
- `getIntakePageForReview(pageId, access, { date? }): Promise<IntakePageReview>` — vehículos de
  la faena de la página con su ejecución programada (`planned`/`in_progress`) para la fecha;
  requisitos desde la plantilla `reporte_equipos` aprobada; sugerencias por equipo desde sus
  reportes registrados (operador_entrante, area_trabajo, último horómetro); duplicado por folio.
- `registerIntakePage(input: RegisterIntakePageInput, access): Promise<RegisterIntakePageResult>`
  — exige `execute` + `ingest`. Toma la ejecución programada del equipo y día o crea una con
  `createInspectionRun` (`clientSubmissionId = intake-<pageId>`, idempotente); adjunta la página
  con `addRunDocument` (mismo `path`, `kind: source_form`, `extraction` en la forma vieja
  `{layoutVersion, cells}` para seguir midiendo el lector en sombra; no duplicar si ya está);
  arma respuestas y firmas como `buildAnswers`/`buildSignatures` de
  `scripts/import-reporte-equipos-papel-2026-11.ts` (supervisor sin nombre = «Firma sin nombre en
  el papel»); `completeInspectionRun`; marca la página `registered`. Errores de validación de la
  plantilla (p. ej. la v02 exige las tres firmas) se devuelven como mensaje y la página queda
  pendiente.
- `discardIntakePage({ pageId, reason }, access)`.

Subida: `POST /api/prevencion/inspecciones/intake` multipart (`files` 1–10, ≤ 25 MB c/u,
`worksiteId`, `paperDate?`) — mismo patrón que `documento/route.ts` (`guardPermission`,
`validateFileBuffer`). Imagen: `GET …/intake/[pageId]/imagen` con `ingest` + alcance.

## Línea 2 — pantalla (subagente)

Archivos exclusivos: `app/(app)/mantencion/reportes-turno/**`, el ítem de menú en
`modules/prevention/manifest.ts` (área `control-operacional`, grupo «Mantención», href
`/mantencion/reportes-turno`, permiso `prevention:inspections:ingest`, junto a «Registros
firmados» vía `PLACED_NEXT_TO` en `components/layout/nav-items.ts`), sus tests de navegación, y
el enlace «Cargar reportes de turno» en `app/(app)/mantencion/panel/reporte-equipos-section.tsx`.

## Línea 0 — lector (sesión principal)

Grilla por líneas impresas, tinta por celda, presencia de tinta por zona, folio con OCR local.
Medido contra las 56 páginas de `reports/` con verdad de terreno transcrita aparte (fuera del
repo). `proposedResult` propone sólo con la confianza que respalde la medición.

## Verificación (al final, una sola vez)

typecheck, lint, vitest de lo tocado (unit + PGlite del registro), `db:verify-migrations`,
recorrido en navegador con datos sembrados en el dev (plantilla aprobada, programas, una carga
real de `reports/`). Lo demás lo cubre el CI.

## Despliegue

Migración nueva + `sync-rbac` (el permiso `ingest` del supervisor de terreno). Lo corre el
usuario. Pendiente aparte, de Prevención: aprobar la v03 (la v02 exige las tres firmas y el
horómetro de término, que el papel a veces trae en blanco).
