# UIUX-224 — Panel: la nota de la cifra del paso 3 («mandantes fuera de tolerancia») se parte en dos líneas y desalinea la tira de cinco pasos

Severidad: Low · Área: Combustibles (resto)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7306-7327._

---

#### UIUX-224 — Panel: la nota de la cifra del paso 3 («mandantes fuera de tolerancia») se parte en dos líneas y desalinea la tira de cinco pasos

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Reglas de tablero (la tira es una sola fila legible); test de los 5 segundos. La excepción de los 5 pasos NO se discute: aquí se mide la alineación dentro de ella.

**Rutas afectadas:** `/combustibles?periodo=2026-10` (jefatura, 1440 px)

**Archivo y líneas:**
`components/combustibles/panel/panel-steps.tsx:76-94` (`StepFigure`: la nota va en un `<span>` dentro del `<p>` de la cifra, sin `whitespace-nowrap` ni tope); `lib/combustibles/panel/steps.ts:292` (`figureNote: "mandantes fuera de tolerancia"`)

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/CMB2-panel-oct-desktop.png`: el paso 3 dice «3 mandantes fuera de» y baja «tolerancia» a una segunda línea; su encabezado «¿Cuadra lo entregado?» queda a ~34 px más abajo que los de los pasos 1, 2, 4 y 5 (que están en la misma línea), y sus cuatro celdas vecinas mantienen la cifra a una línea. Además el paso 1 dice «Copec: El mes de octubre no está completo en Copec.» (el sujeto «Copec» dos veces).

**Impacto concreto:** la tira que debe leerse como secuencia de cinco pasos iguales pierde el ritmo justo en el paso rojo («No cuadra»); la nota larga compite con la cifra.

**Corrección:** nota corta al lado de la cifra («3 fuera de tolerancia» → `figureNote: "fuera"` con el nombre completo en `title`/`sr-only`), o dejar la nota en una línea propia en todas las celdas (alto fijo), y quitar el prefijo repetido de la frase de la fuente.

**Novedad:** Nuevo

**Origen:** CMB2-24
