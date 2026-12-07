# UIUX-104 — Cuadratura de estanques: la misma cantidad se escribe con 0 y con 1 decimal, el signo aparece sólo en un lado y la cifra de la diferencia se parte en dos líneas

Severidad: Medium · Área: Combustibles (resto)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4340-4361._

---

#### UIUX-104 — Cuadratura de estanques: la misma cantidad se escribe con 0 y con 1 decimal, el signo aparece sólo en un lado y la cifra de la diferencia se parte en dos líneas

**Severidad:** Medium

**Regla incumplida:** Prioridad: correcto comportamiento de negocio (cifras que no cuadran a la vista) / DESIGN.md «una cifra con su unidad no se parte en dos líneas» (`TableCell nowrap`); cuadratura: consistencia de cifras

**Rutas afectadas:** `/combustibles/cuadratura/estanques`

**Archivo y líneas:**
`app/(app)/combustibles/cuadratura/estanques/estanques-sections.tsx:28` (`stageAmount`, `maximumFractionDigits: 0`) frente a `app/(app)/combustibles/cuadratura/_components/format.ts:6-7` (`litersText`, 1 decimal) y `estanques-sections.tsx:48-52` (`cycleAnswer` usa `Math.abs`); `app/(app)/combustibles/cuadratura/estanques/page.tsx:132-148` (los tres tiles con `stageAmount`, la diferencia con `litersText` sin valor absoluto); `components/ui/kpi-card.tsx` (el valor no lleva `whitespace-nowrap`)

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/CMB2-cuad-estanques-mobile.png` (octubre, 390 px): frase «se entregaron 64.154,4 L a equipos… la diferencia es 32.020,4 L (49,9 %)»; tiles «Recibido 32.134 L», «Entregado 64.154 L» y «Diferencia −32.020,4 L», es decir 32.134 − 64.154 = −32.020, no −32.020,4. La frase da la diferencia sin signo y el tile con signo; en el tile el «L» cae a una segunda línea («−32.020,4» / «L»).

**Impacto concreto:** en la pantalla cuyo propósito es cuadrar litros, las tres cifras no se leen como una resta y el signo (faltante o sobrante) sólo está en un lugar; quien concilia con calculadora ve 0,4 L de diferencia que no existe en pantalla.

**Corrección:** una sola regla de formato para litros del ciclo (1 decimal en tiles, frase y tabla, o 0 en todos) en `lib/combustibles` y la diferencia siempre con signo y la etiqueta «faltan / sobran N L» en la frase; `KpiCard` con `value` `whitespace-nowrap` (o `text-xl` en móvil) para que cifra y unidad no se separen.

**Novedad:** Nuevo

**Origen:** CMB2-27
