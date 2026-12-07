# UIUX-230 — La tarjeta «Telemetría Cat» muestra las descripciones de falla en inglés en una plataforma en español

Severidad: Low · Área: Mantención y PWA del mecánico

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7465-7489._

---

#### UIUX-230 — La tarjeta «Telemetría Cat» muestra las descripciones de falla en inglés en una plataforma en español

**Severidad:** Low

**Regla incumplida:** puntos 8 y 10 del encargo (lenguaje claro para quien lee) · app/AGENTS.md (terminología consistente)

**Rutas afectadas:** `/flota/[id]/mantencion` (hoja de vida del equipo; el componente vive en `components/mantencion/jefatura/equipos/`; fuera de la lista MAN pero verificado aquí por ser de Mantención); celda «Equipos Cat» del Panel → `/mantencion/equipos?telemetria=alerta`

**Archivo y líneas:**
`components/mantencion/jefatura/equipos/equipment-telematics-card.tsx:34`

**Evidencia:** [sólo estático] + datos: `select description,count(*) from visionlink_faults group by 1` → «Low Intake Manifold Pressure» (1251), «Injector Actuation Pressure: Other Failure Mode» (263), «Water In Fuel System Switch: Voltage Above Normal» (236), «Warning Lamp short to ground» (133)…
```
<span className="min-w-0 text-sm font-medium ...">{group.description || group.code}</span>      // :34 (el comentario de :33 lo reconoce: «Cat describe en inglés»)
```

**Impacto concreto:** la gravedad y el tipo ya salen en español (`severityLabel`, `faultTypeLabel`), pero lo que dice QUÉ falla va en inglés técnico; jefatura y supervisión de faena no pueden leer «Water In Fuel System Switch: Voltage Above Normal» sin traducirlo, y la tarjeta es justo la que debería decidir si abrir una OT.

**Corrección:** un diccionario `visionlink_fault_labels` (código → texto en español) mantenido en `lib/services/mantencion/equipment-telematics.ts`, con el texto de Cat como respaldo entre paréntesis o en `title`; los 12–20 códigos con más registros cubren la mayor parte.

**Novedad:** Nuevo

**Origen:** MAN-12
