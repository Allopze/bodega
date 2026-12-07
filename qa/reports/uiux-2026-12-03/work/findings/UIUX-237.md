# UIUX-237 — «Respuestas de formularios»: la columna «Contrato» dice «—» en todas las filas y «Faena» repite «Cholguan» en el 96 %

Severidad: Low · Área: Mantención y PWA del mecánico

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7657-7682._

---

#### UIUX-237 — «Respuestas de formularios»: la columna «Contrato» dice «—» en todas las filas y «Faena» repite «Cholguan» en el 96 %

**Severidad:** Low

**Regla incumplida:** TB2 (valor repetido ≥ 80 % no es columna)

**Rutas afectadas:** `/mantencion/registros/historicos?vista=formularios`

**Archivo y líneas:**
`app/(app)/mantencion/registros/historicos/forms-responses-view.tsx:93,124-129`

**Evidencia:** [ejecución] admin, 1440: 25 de 25 filas con «Contrato» = «—» y 24 de 25 con «Faena» = «Cholguan» (la base de auditoría es un clon de producción). Captura: `qa/reports/uiux-2026-12-03/MAN-historico-formularios-desktop.png`.
```
<TableHead>Faena</TableHead> ... <TableHead>Contrato</TableHead> <TableHead>Orden</TableHead>      // forms-responses-view.tsx:124-129
<ResponsiveDataListField label="Contrato">{row.contractText || "—"}</ResponsiveDataListField>      // :93 (móvil: un campo vacío por tarjeta)
```

**Impacto concreto:** dos de las ocho columnas de una tabla de trabajo (la que más se usa para conciliar equipo y faena) no informan nada; la identidad que sí cambia («Equipo sin identificar», «Faena sin identificar») queda como nota bajo el trabajo.

**Corrección:** mostrar «Contrato» sólo en las filas que lo traen y «Faena» sólo cuando difiere de la faena filtrada (o bajo el equipo, como en la lista del Historial, `history-table.tsx:107-110`); en la tarjeta móvil, omitir los campos vacíos (la tarjeta de OT ya lo hace).

**Novedad:** Nuevo

**Origen:** MAN-26
