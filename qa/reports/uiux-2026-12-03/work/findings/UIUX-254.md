# UIUX-254 — /reportar-incidente: el folio (única referencia anónima) no se destaca ni se puede copiar; trato mixto tú/usted y fecha nativa sin tope

Severidad: Low · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 8053-8074._

---

#### UIUX-254 — /reportar-incidente: el folio (única referencia anónima) no se destaca ni se puede copiar; trato mixto tú/usted y fecha nativa sin tope

**Severidad:** Low

**Regla incumplida:** interfaces de faena (lenguaje claro, pocos pasos); A6 (`DatePicker`); DESIGN.md § Tipografía (códigos en mono)

**Rutas afectadas:** /reportar-incidente

**Archivo y líneas:**
app/(public)/reportar-incidente/actions.ts:43 («Reporte recibido. Su folio es ${code}.») y report-form.tsx:48-56 («Guarda el folio…», `text-sm font-medium`, sin `role="status"` ni acción); report-form.tsx:73 (`<Input name="occurredAt" type="date" required />` sin `max`)

**Evidencia:** [código + ejecución] la pantalla de éxito mezcla «Su folio» (usted) y «Guarda el folio» / «tu nombre» (tú); el folio va dentro de una frase de 14 px, no en mono ni con botón «Copiar»; no hay «Reportar otro». El selector de fecha nativo permite fechas futuras (y su formato depende del navegador).

**Impacto concreto:** quien reportó de forma anónima y necesita referirse luego al caso depende de memorizar una frase; en un teléfono compartido de faena se pierde al cerrar la pestaña.

**Corrección:** destacar el folio en una caja (`font-mono text-lg`) con «Copiar» y «Reportar otro»; usar un solo trato (tú, como el resto del formulario); `DatePicker` con `max={todayInChile()}` (o la restricción `max` en el input).

**Novedad:** Nuevo

**Origen:** PV2-30
