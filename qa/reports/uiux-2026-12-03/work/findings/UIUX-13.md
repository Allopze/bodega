# UIUX-13 — /reportar-incidente: si la red falla, el botón queda bloqueado para siempre y no se avisa nada

Severidad: High · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 1047-1074._

---

#### UIUX-13 — /reportar-incidente: si la red falla, el botón queda bloqueado para siempre y no se avisa nada

**Severidad:** High

**Regla incumplida:** UI Audit Checklist «mutation success/error feedback»; interfaces de faena (mala conectividad y reintento: nada se pierde, el usuario sabe qué pasó)

**Rutas afectadas:** /reportar-incidente (pública, la usa el trabajador de faena desde el teléfono)

**Archivo y líneas:**
app/(public)/reportar-incidente/report-form.tsx:30-46 y :99

**Evidencia:** [ejecución] En móvil 390 px, con el formulario completo y `context.setOffline(true)`, al pulsar «Enviar reporte» la consola da `PAGEERROR Failed to fetch`, el botón queda `disabled=true` indefinidamente, no hay ningún `role="alert"` ni texto de error (el texto tecleado sí se conserva). Captura `qa/reports/uiux-2026-12-03/PV2-publico-reportar-offline-mobile.png`.
```
setPending(true)
const response = await submitPublicIncidentReportAction({...})   // lanza TypeError si no hay red
setPending(false)            // nunca se ejecuta
setResult(response)
```

**Impacto concreto:** quien reporta un casi-accidente en un patio con mala señal (el caso de uso del canal) ve un botón muerto sin explicación; no hay reintento ni cola (a diferencia de `/prevencion/incidentes/reportar` y `/ppa`, que sí encolan), así que lo más probable es que abandone o recargue y pierda el relato. El canal anónimo es justamente el que no puede apoyarse en un mando que lo repita.

**Corrección:** envolver el envío en `try/catch/finally`, devolver `setResult({ok:false, message:"Sin conexión: tu reporte no se envió. Revisa la señal y vuelve a intentarlo."})` y re-habilitar el botón; mejor aún, usar `useOperation` (ya traduce la falla de red a `offline`) y ofrecer guardar el borrador en `localStorage` hasta que vuelva la señal. Exigir un texto de ayuda cuando el botón está deshabilitado por no elegir faena (hoy no dice por qué).

**Novedad:** Nuevo

**Origen:** PV2-01
