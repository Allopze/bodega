# UIUX-110 — En el inicio de la app, «Le toca mantención» pinta la etiqueta «Vencida» encima del texto que dice cuánto está vencido

Severidad: Medium · Área: Mantención y PWA del mecánico

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4507-4533._

---

#### UIUX-110 — En el inicio de la app, «Le toca mantención» pinta la etiqueta «Vencida» encima del texto que dice cuánto está vencido

**Severidad:** Medium

**Regla incumplida:** Checklist: «responsive overflow and clipping» · punto 8 del encargo (lenguaje claro: la cifra que decide qué hacer no puede quedar tapada) · UI-FIC-8 (que la cifra y su unidad no se partan: el arreglo creó este desborde)

**Rutas afectadas:** `/m/mantencion` (inicio, con equipos vencidos o próximos)

**Archivo y líneas:**
`components/mantencion/app/home-lists.tsx:19-27`; `app/(mecanico)/mant-screens.css:21-24`

**Evidencia:** [ejecución] mecánico, 5 equipos vencidos de la faena Cholguán. A 360 px: el borde derecho del texto («Toca la de 160.000 km · pasada por 2.831 km») queda en x = 312 y la etiqueta «Vencida» empieza en x = 228: 84 px de la frase quedan debajo de la etiqueta; las cinco filas se solapan (14, 22, 65, 65 y 84 px). A 390 px se solapan tres de las cinco (se lee «pasada por 2.8▮▮ km»). Capturas: `qa/reports/uiux-2026-12-03/MAN-pwa-vencidas-360-mobile.png`, `MAN-pwa-inicio-mobile.png`.
```
<div className="d nw">{dueText(row.status, row.eq.unit)}</div>        // home-lists.tsx:23 (white-space: nowrap)
.duerow .c { ... white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }   // mant-screens.css:22 (el código sí recorta)
.duerow .d { font-size: 15px; color: var(--gr); margin-top: 3px; }                  // :23 (la línea de «cuánto» no recorta ni parte)
```

**Impacto concreto:** «pasada por 2.831 km» es el dato que le dice al mecánico qué tan urgente es (y es lo que lo diferencia de «Próxima»); en un teléfono de 360 px queda tapado en las cinco filas (de 14 a 84 px) y en la de 160.000 km se lee «Toca la de 160.000 km · pasada por 2.» seguido de la etiqueta.

**Corrección:** en `DueSection`, la frase puede partir en dos líneas pero sin cortar cifra y unidad: quitar `nw` del contenedor y envolver sólo «pasada por 2.831 km» y «160.000 km» en `<span className="nw">`; o poner la etiqueta «Vencida»/«Próxima» en su propia línea bajo el código (`flex-wrap`). Añadir `overflow-wrap:anywhere` a `.duerow .d` como red. El resto de las filas con `nw` de la PWA (`ot-lists.tsx:29`, `home-lists.tsx:97`) usan `nw` sólo sobre spans cortos y no tienen el problema.

**Novedad:** Nuevo (introducido al arreglar `UI-FIC-8`)

**Origen:** MAN-19
