# UIUX-72 — Folios: la serie de guías GDI se muestra como «Año 0» y su «Próximo código» (`GDI-0-0063`) no es el que emite el sistema (`GDI-000063`)

Severidad: Medium · Área: Administración y shell

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3594-3615._

---

#### UIUX-72 — Folios: la serie de guías GDI se muestra como «Año 0» y su «Próximo código» (`GDI-0-0063`) no es el que emite el sistema (`GDI-000063`)

**Severidad:** Medium

**Regla incumplida:** Prioridad: correcto comportamiento de negocio (dato que no corresponde); `AGENTS.md` «Reuse Before Creating» (`generateCode` de `lib/id.ts` es la fuente única); A6

**Rutas afectadas:** /admin/folios

**Archivo y líneas:**
app/(app)/admin/folios/sequence-list.tsx:36-39 (`formatCode` local: sólo `prefix === "SOL"` omite el año), 94,119 (se usa en la tarjeta y en la tabla), 146,178 (el texto de confirmación `<prefijo>-<año>` también usa `year`); lib/id.ts:14-35 (`CONTINUOUS_CODE_PREFIXES = { SOL: 4, GDI: 6 }` y `generateCode` → `GDI-000001`); lib/code-sequences.ts:15,37 (las series continuas se guardan con año 0)

**Evidencia:** [ejecución] En la tabla de /admin/folios la fila `GDI | 0 | 63 | — | GDI-0-0063` (captura `qa/reports/uiux-2026-12-03/ADM-folios-modal-casero-desktop.png`, última fila visible): columna «Año» = 0 y código «GDI-0-0063». `generateCode("GDI", 63)` produce `GDI-000063` (`lib/dispatch-guides` usa `nextCodeTx(tx, "GDI")`). Quien abre «Corregir» para GDI debe escribir «GDI-0» para confirmar.

**Impacto concreto:** el administrador que verifica un desfase de folio compara contra un código que el sistema no va a emitir y, al corregir la serie GDI, se le pide teclear un «año 0»; un prefijo continuo nuevo repetiría el error.

**Corrección:** usar `generateCode(prefix, nextValue, year)` en vez de `formatCode`, ocultar la columna «Año» (o mostrar «Serie continua») cuando `isContinuousCodePrefix(prefix)` y pedir como confirmación el prefijo solo; test que compare `formatCode` con `generateCode` para todos los prefijos de `CONTINUOUS_CODE_PREFIXES`.

**Novedad:** Nuevo

**Origen:** ADM-38
