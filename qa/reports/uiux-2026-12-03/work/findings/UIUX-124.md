# UIUX-124 — PPA público: sin red, «Verificar RUT» falla con un mensaje genérico y nada guía a la identificación manual

Severidad: Medium · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4836-4857._

---

#### UIUX-124 — PPA público: sin red, «Verificar RUT» falla con un mensaje genérico y nada guía a la identificación manual

**Severidad:** Medium

**Regla incumplida:** interfaces de faena (mala conectividad: estados de error con salida); UI Audit Checklist «mutation success/error feedback»

**Rutas afectadas:** /ppa (paso 1)

**Archivo y líneas:**
app/(public)/ppa/ppa-form-steps.tsx:81-102 y :148-154; lib/hooks/use-rut-identity.ts:77-80; components/pwa/offline-banner.tsx:43

**Evidencia:** [ejecución] Móvil, `setOffline(true)`, RUT `12345678-5` + «Verificar» → único aviso: toast «Error al buscar el trabajador.». El banner dice «Sin conexión: tu PPA se guardará y enviará automáticamente», pero `nextStep()` exige trabajador verificado o nombre manual, así que el trabajador queda atascado en el paso 1 sin saber que debe pulsar «No estoy en la lista (identificación manual)». Captura `qa/reports/uiux-2026-12-03/PV2-ppa-offline-rut-mobile.png`.

**Impacto concreto:** la promesa «Funciona sin conexión a internet» del encabezado se rompe en el primer paso justo en el escenario offline; el trabajador sin señal cree que el formulario está roto. Además el RUT pide «sin puntos, con guion» y no formatea por el usuario.

**Corrección:** en `useRutIdentity`/`PpaIdentityStep`, si `!online` mostrar bajo el campo «Sin conexión: no podemos verificar tu RUT. Usa «Identificación manual»; tu PPA quedará pendiente de validación», o conmutar solo a modo manual; normalizar el RUT al escribir (puntos y guion automáticos, `inputMode="text"`, `autoComplete="off"`).

**Novedad:** Nuevo

**Origen:** PV2-03
