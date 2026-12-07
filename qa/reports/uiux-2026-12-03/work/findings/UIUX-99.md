# UIUX-99 — Panel de combustible al iniciar cada mes: la tira de cifras de «Consumo» se vuelve cuatro frases largas apiladas, y el paso 2 repite su cifra

Severidad: Medium · Área: Combustibles (resto)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4225-4246._

---

#### UIUX-99 — Panel de combustible al iniciar cada mes: la tira de cifras de «Consumo» se vuelve cuatro frases largas apiladas, y el paso 2 repite su cifra

**Severidad:** Medium

**Regla incumplida:** A1 («un tile en estado vacío muestra la acción para dejar de estarlo, nunca “0”/“—” pelados»; cada cifra de la tira, accionable y corta), A5 (la misma cifra dos veces en un tile), test de los 5 segundos. La excepción declarada (5 pasos, tope de 5 tiles) NO se discute.

**Rutas afectadas:** `/combustibles` (jefatura/consulta)

**Archivo y líneas:**
`app/(app)/combustibles/_indicadores/consumo-section.tsx:64`, `:200` (`value: figure.emptyHint, valueKind: "text"` y `value: "Sin datos del proveedor en este período"`); `lib/combustibles/panel/figures.ts:204`, `:215`, `:226` (`emptyHint` de 40-65 caracteres); `lib/combustibles/panel/steps.ts:218-235` (cifra `123` + `figureNote` «por decidir» y frase «123 cargas por decidir…»)

**Evidencia:** [ejecución] Captura `qa/reports/uiux-2026-12-03/CMB2-panel-desktop.png` (periodo por defecto = diciembre, día 3): bajo «Consumo» la `SummaryBar board` muestra «Litros cargados Todavía no hay cargas en este período. · Costo del libro de Copec Sin datos del proveedor en este período · Camiones · km/L Aparece cuando hay cargas de camiones con lectura de medidor. · Maquinaria · L/h Aparece cuando hay cargas de maquinaria con lectura de horómetro.», en tres líneas de texto corrido, sin cifra ni acción visible (cada celda es un enlace, pero se lee como párrafo). En el paso 2: «123 por decidir» (cifra) y debajo «123 cargas por decidir. Lo más antiguo espera hace 30 días. 330 casos en seguimiento.» (misma cifra dos veces en la misma tarjeta). Además la cabecera a 1440 px (faena + periodo + Agregar datos + Exportar Excel + ?) comprime título y migas a 170 px: «Control operaci… / Combus…» y la descripción en dos líneas.

**Impacto concreto:** el Panel se abre con el mes en curso por defecto, así que los primeros días de cada mes jefatura ve esa estampa en lugar de la tira «litros · costo · km/L · L/h»; no se entiende qué falta ni qué hacer (las celdas llevan a Cargas/Consumo pero parecen texto). Las migas truncadas no sirven para navegar.

**Corrección:** en `figureStat` con `figure.value === null`, omitir la celda vacía (ni «—» ni la frase de ayuda) (la tira queda con las que tienen dato y el mensaje único «Todavía no hay cargas en diciembre» + enlace «Ver cargas» en la descripción de la sección), y en el paso 2 no repetir la cifra en la frase («Lo más antiguo espera hace 30 días. 330 casos en seguimiento.»). Para la cabecera, mover «Exportar Excel» a un menú o dejar la faena en la fila de filtros del tablero (capa `FuelHeaderActions`/`BoardScope`).

**Novedad:** Nuevo

**Origen:** CMB2-15
