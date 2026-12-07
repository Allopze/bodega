# UIUX-176 — Regularización documental muestra el código interno de cada hallazgo (`ACK_WITHOUT_DISTRIBUTION`) bajo el título del documento

Severidad: Low · Área: Medición de ejecución del agente principal

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6191-6217._

---

#### UIUX-176 — Regularización documental muestra el código interno de cada hallazgo (`ACK_WITHOUT_DISTRIBUTION`) bajo el título del documento

**Severidad:** Low

**Regla incumplida:** A6 («nunca muestres el valor crudo de enum; mapéalo a label en español»); DESIGN.md §Tipografía («mono sólo para datos, nunca rótulos»)

**Rutas afectadas:** `/prevencion/documentacion/regularizacion`

**Archivo y líneas:**
`app/(app)/prevencion/documentacion/regularizacion/document-integrity-workbench.tsx:201` (`<p className="mt-1 font-mono text-2xs …">{finding.code}</p>`); catálogo de códigos en `lib/services/prevention-documents/integrity.ts:22-30` (`ACK_WITHOUT_DISTRIBUTION`, `SENSITIVE_AUDIENCE_INCOMPATIBLE`, `LINK_TARGET_SCOPE_MISMATCH`…)

**Evidencia:** [ejecución] `crawl.ndjson`, admin escritorio, `rawEnums` de `/prevencion/documentacion/regularizacion`: 7 celdas `p.mt-1.font-mono` con el texto `ACK_WITHOUT_DISTRIBUTION`; captura `qa/reports/uiux-2026-12-03/shots/admin-desktop/prevencion__documentacion__regularizacion.jpg`.
```
integrity.ts:317  findings.push(finding(doc, "ACK_WITHOUT_DISTRIBUTION", "critico", current.id,
                    "El documento exige acuse, pero la versión vigente no tiene destinatarios nominados.", …
workbench.tsx:201 <p className="mt-1 font-mono text-2xs …">{finding.code}</p>
```

**Impacto concreto:** la columna del documento mezcla el título con un identificador en inglés y mayúsculas que el prevencionista no puede interpretar; la frase en español ya está en la columna «Detalle», de modo que el código sólo agrega ruido. Es la única pantalla de Prevención que muestra el código de una regla de integridad.

**Corrección:** quitar el `<p>` del código de la celda (dejarlo en el `title` de la fila o en el detalle expandido para soporte) o mapearlo a una etiqueta corta en español en `integrity.ts` (`{ code, label }`).

**Novedad:** Nuevo

**Origen:** PRC-01
