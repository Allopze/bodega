# Reportes de turno: carga del Reporte de Equipos en papel (2026-12-09)

Rama `feat/reporte-equipos-carga-lote`. Pantalla nueva `/mantencion/reportes-turno`: se sube el PDF
de CamScanner (o fotos) del día, cada página queda pendiente con una lectura local y una persona la
revisa con la foto al lado y la registra como la ejecución del equipo y día.

## Lectura local (sin servicios externos)

Medida contra 56 páginas reales de `reports/` (nov–dic 2026, fuera del repo), transcritas a mano
fila por fila. Las transcripciones y las imágenes no se versionan: traen nombres y firmas.

| Qué | Resultado |
| --- | --- |
| Tabla ubicada | 56/56, incluida una foto de celular con perspectiva y hoja ondulada |
| Filas 1–19 del camión marcadas «Normal» | 1002/1027 propuestas como Normal; el resto queda sin responder |
| Filas 1–19 del camión marcadas «Falla» | 13/20 propuestas como Falla; ninguna propuesta como Normal |
| Propuestas equivocadas | 36 de ~1100, casi todas en el acoplado o en las filas 20–25 con un garabato de «no aplica» (la pantalla no propone el acoplado salvo que la columna venga llena) |
| N° impreso (folio) | 50/55 exactos, 4 sin leer, 1 con un dígito errado (se muestra para confirmar) |
| Firmas | firma vacía < 0,002 de tinta, la más tenue ~0,01: separación limpia en las 56 |

Sólo se propone una celda con lectura limpia (una casilla marcada y la otra vacía). Lo tenue o
marcado en las dos queda sin responder. Lo manuscrito del encabezado no se lee: se teclea.

## Verificación

- `npm run typecheck`, `eslint` de lo tocado y `npm run db:verify-migrations` (417 hasta 0416).
- Vitest: lector (grilla sintética, decisión, propuesta), separación de páginas, servicio puro,
  revisión y cola (UI), RBAC, navegación, Panel.
- PGlite: `prevention-paper-intake-pglite` 13/13 (subida y duplicado, alcance, revisión, registro
  contra la programada, idempotencia, rechazo y reintento, cancelación de la ejecución sobrante,
  descarte, folio duplicado) y `module-toggles` 33/33.
- Navegador (Chromium, base E2E desechable `bodega_e2e_intake`, ya borrada, `next dev` :3024):
  subida de `Report maquinas 01-12-2026.pdf` (4 páginas, folio leído en las 4), revisión con
  propuestas, registro (INSP con 20 filas Normal, 2 firmas, la página como documento fuente),
  salto a la siguiente pendiente, descarte con motivo, enlace del Panel y vista móvil 390 px sin
  desborde. Sin errores de consola ni respuestas fallidas.

## Defecto encontrado y corregido en la verificación

La revisión importaba la propuesta desde el lector completo (`sharp`, OCR, `child_process`): el
bundle del navegador no compilaba y la página daba 500 (Turbopack en dev; el build de producción
también habría fallado). Lo puro quedó en `lib/services/inspection-forms/paper-read.ts`.

## Pendiente / riesgos

- Producción corre la plantilla v02, que exige las tres firmas y el horómetro de término; la v03
  está por aprobarse en Prevención. Con v02, una página sin firma de saliente no se registra.
- Tope de 25 MB por archivo (el proxy corta a 27 MB). Los PDF de ejemplo pesan hasta 24,3 MB.
- Deploy: migración 0416 y `db:sync-rbac` (permiso `ingest` para supervisor de terreno).
