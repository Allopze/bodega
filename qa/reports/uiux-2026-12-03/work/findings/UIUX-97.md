# UIUX-97 — Las frases de periodo salen sin preposición: «Aún no hay cargas diciembre»

Severidad: Medium · Área: Combustibles (resto)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4179-4200._

---

#### UIUX-97 — Las frases de periodo salen sin preposición: «Aún no hay cargas diciembre»

**Severidad:** Medium

**Regla incumplida:** A4 (estados vacíos en lenguaje de usuario) / terminología consistente (Checklist: «terminology consistency»)

**Rutas afectadas:** `/combustibles/cargas`, `/combustibles/cargas/tarjetas`, `/combustibles/pagos`, `/combustibles/revisar?vista=decididas` (verificadas en ejecución Cargas y Facturas; Tarjetas Copec y «Decididas» sólo en código)

**Archivo y líneas:**
`app/(app)/combustibles/cargas/cargas-workbench.tsx:113`, `:116`, `:138`; `app/(app)/combustibles/cargas/tarjetas/page.tsx:207`; `app/(app)/combustibles/pagos/page.tsx:106`, `:130`; `app/(app)/combustibles/revisar/page.tsx:239`

**Evidencia:** `title={`Aún no hay cargas ${period.inLabel}`}` (cargas-workbench.tsx:138). `ResolvedFuelPeriod.inLabel` es «sin preposición» (así lo documenta `lib/combustibles/cargas-attention.ts:45-49`, que ya corrigió este mismo defecto en la tira de atención poniendo `en ${inLabel}`). [ejecución] Captura `qa/reports/uiux-2026-12-03/CMB2-cargas-desktop.png`: «Aún no hay cargas diciembre»; `CMB2-pagos-desktop.png`: «No hay facturas diciembre». En la lista con datos el contador dice «340 cargas octubre · mostrando 1 a 50» (línea 116; `CMB2-cargas-nov-desktop.png`) y el resumen de Facturas «Se facturaron 34 facturas por $9.668.510 octubre, a $1.540 por litro» (línea 106; `CMB2-pagos-nov-desktop.png`); en «Decididas» (sólo código) saldría «Lo que se decidió octubre.».

**Impacto concreto:** es el texto de la lista principal del módulo (cada carga/factura/decisión, todos los meses) y del estado vacío que explica por qué no hay filas. Se lee como error de tipeo y resta confianza en cifras monetarias.

**Corrección:** un solo helper en `lib/combustibles/period` (p. ej. `inPeriod(period)` → `en ${inLabel}`) y usarlo en estos 7 sitios; o exponer `ResolvedFuelPeriod.inPhrase` con la preposición incluida. Añadir un test que renderice «Aún no hay cargas en diciembre» y «N cargas en octubre».

**Novedad:** Nuevo

**Origen:** CMB2-01
