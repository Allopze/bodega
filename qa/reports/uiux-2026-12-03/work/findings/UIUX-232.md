# UIUX-232 — «Le toca mantención»: cada fila es un botón con flecha que, sin OT asignada, sólo responde con un aviso

Severidad: Low · Área: Mantención y PWA del mecánico

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7520-7545._

---

#### UIUX-232 — «Le toca mantención»: cada fila es un botón con flecha que, sin OT asignada, sólo responde con un aviso

**Severidad:** Low

**Regla incumplida:** punto 8 del encargo (interfaces de faena: pocos pasos, sin callejones) · A4 (qué hacer para dejar el estado) · TB3 (la señal de una fila es la acción que la resuelve)

**Rutas afectadas:** `/m/mantencion` (inicio)

**Archivo y líneas:**
`components/mantencion/app/home-screen.tsx:130-134`; `components/mantencion/app/home-lists.tsx:13-31`

**Evidencia:** [ejecución] mecánico sin OT asignada (el caso de la cuenta de prueba): 5 filas «Vencida» con ícono de flecha; al tocar la primera aparece el aviso «Para registrar un trabajo necesitas una OT asignada. Pídela a tu jefatura.» y no se abre nada (captura `qa/reports/uiux-2026-12-03/MAN-pwa-vencida-toque-mobile.png`). Esa misma frase ya está arriba, bajo «Nuevo registro».
```
const pickDue = (row) => { const view = otViews.mine.find(...); if (view) setOpenOt(view.ot.id); else toast(MANT_SIN_OT_MESSAGE) }   // home-screen.tsx:130-134
<button key={row.eq.id} type="button" className="duerow" onClick={() => onPick(row)}> ... <IconChevronRight /></button>        // home-lists.tsx:19
```

**Impacto concreto:** la lista pide tocar cinco veces para descubrir lo que la pantalla ya dijo; la flecha promete un destino. Al mecánico que sí tiene OT para ese equipo la fila lo lleva a la OT (bien); al que no, le da un toast de 7 s y ningún siguiente paso («Pídela a tu jefatura» no ofrece cómo).

**Corrección:** cuando el equipo no tiene OT del mecánico, la fila no es botón ni lleva flecha (es información: «Vencida · sin OT asignada»); cuando sí la tiene, el texto de la fila dice la acción («Abrir la OT-0003»). El aviso sale de `pickDue`.

**Novedad:** Nuevo

**Origen:** MAN-20
