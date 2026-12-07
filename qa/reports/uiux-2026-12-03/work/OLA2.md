# Ola 2 — barridos transversales y primitivos restantes

Estos barridos tocan **muchos archivos de todas las áreas**. Para no chocar con la Ola 1,
cada uno tiene un dueño global y se ejecuta cuando la Ola 1 terminó. Regla: **el dueño del
barrido edita; nadie más toca esos archivos durante la Ola 2.**

## W2-SWEEP (barridos mecánicos sobre el repo)
Hallazgos: UIUX-17, 19, 20, 27, 28, 31, 35, 137, 139, 140, 141, 142, 165, 166, 167, 168,
169, 170, 171, 172, 173, 174, 175, 29
Dueño de: todo el repo para estas transformaciones mecánicas.
Restricción: no cambia lógica de negocio; sólo deltas mecánicos y verificables.

## W2-PRIM (primitivos compartidos restantes)
Hallazgos: UIUX-144, 145, 146, 147, 148, 149, 150, 151, 152, 153
Dueño de: components/ui/**.

## W2-CHARTS (gráficos restantes)
Hallazgos: UIUX-154, 155, 156, 157, 158, 159, 160, 161, 162, 163, 164
Dueño de: components/charts/**, components/ui/chart*, lib/chart-palette.ts.

## W2-MEASURE (defectos medidos)
Hallazgos: UIUX-62, 63, 64, 65, 176, 177, 178
Dueño de: los archivos citados en cada hallazgo (son pocos y quirúrgicos).

## W2-ADQ-LEFT / W2-PREV2-LEFT / W2-AUTH-LEFT
Restos de área que la Ola 1 no cubrió: UIUX-09, UIUX-25, UIUX-61, UIUX-143.
