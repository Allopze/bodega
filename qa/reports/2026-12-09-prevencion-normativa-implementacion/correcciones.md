# Ronda de correcciones tras la revisión final (2026-12-09)

Revisiones de origen: `revision-T0.md`, `revision-T1.md`, `revision-T2.md`, `revision-T3.md` y `revision-opus-integridad.md`, en [`revisiones/`](revisiones/). Son de sólo lectura y anteriores a las correcciones: los hallazgos que citan ya pueden estar resueltos.

## Sesión principal

- **11989c4e7 — esquema 0420 y huella del PDTP.**
  - Firmas: `client_ip`, `user_agent` e índice único parcial de `image_path` activa.
  - Art. 15: `pdtp_accreditation_status` y `pdtp_accreditation_checked_at`.
  - Miembros de Ley Karin: retiro auditado (`removed_*`) e índice único parcial.
  - Datos: categoría de los tipos de permiso existentes deducida del nombre; «DS 54» devuelto a las sesiones del CPHS anteriores al 01-02-2025 (Opus B4).
  - Huella: `canonicalApprovalStepForDigest` mantiene la huella de los PDTP firmados pese al renombre del paso `legal` hecho en la 0417 (T1-1, Alta).
- **d510bcaea — guardas transversales de test:fast.**
  - Hex por tokens en 3 impresos.
  - 5 capturas dinámicas nuevas declaradas; el registro del art. 15 queda sembrado para capturas.
  - Exports de Documentación (RIOHS 1-E).
  - Excepción declarada del modal de EPP.
  - Deuda congelada de colores: 3 archivos ya limpios desde f7a53b23c. La falla ya estaba en main.
- **Mapa de riesgos (T3-16), ajustado al integrar C4.** Confirmar «al día» bloquea la fila y registra la cobertura, pero no se bloquea por riesgos críticos sin ubicar, porque hay riesgos sin lugar físico (ruta, psicosociales). Se avisa cuántos faltan.
- **Menú «Casos reservados».** Suma `reserved_case:investigate` y `privacy:manage_requests`, que la página ya acepta.

## C7 — salud ocupacional y calor (a82107403)

- **Opus M2:** datos nominativos de salud (solicitudes al organismo, traslados del art. 69, DIEP) sólo con `hygiene:assess` o `health:manage_surveillance`; el resto ve el estado.
- **Opus B2:** las evidencias de calor y salud se reclaman a la faena.
- **Opus B3:** `no-store`.
- **T3-14:** el traslado exige una solicitud de la misma persona y faena.

## C4 — izaje, permisos, sustancias, MIPER (28e337d73)

- **T3-2 / Opus M4:** alcance sobre la faena actual de los lodos. Los generadores corporativos sólo los toca quien tiene alcance `all`.
- **T3-17:** la ruta de evidencia filtra por faena.
- **T3-4:** `FOR UPDATE` y licencia releída en la transacción. Sin test de carrera, porque no es determinista en PGlite.
- **T3-5 / Opus M5:** categoría y controles mínimos editables con auditoría; aviso de tipos en «Otro»; la siembra no duplica por categoría y queda auditada (T3-18). `createPermitType` manual sigue sin auditoría (código previo).
- **T3-6:** plan de izaje editable con el permiso `suspended`.
- **T3-11:** la compuerta exige al menos un accesorio vigente y la grúa certificada cuando hay dato.
- **T3-12:** editar el plan de un permiso `approved` lo devuelve a `pending_approval`. Es una decisión; la alternativa era bloquear.
- **Opus B5:** no se borra una fila de la MIPER citada en un permiso emitido.

## C2 — Ley Karin, alcohol, EPP (c84ebf85b)

- **T2-A1:** la auditoría de la denuncia no identifica al denunciante.
- **T2-A2 / Opus A2:** «Asumir caso» y aviso a privacidad por casos huérfanos; sección «Casos sin investigador».
- **Opus M3:** «Retirar del caso» con motivo. Toda comprobación de pertenencia excluye a los retirados.
- **T2-M3 (parcial):** la difusión de canales queda auditada.
- **T2-B5:** abrir la investigación desde un control de alcohol es idempotente. Descifra los casos abiertos de la faena; conviene una columna en claro si crecen.
- **T2-A3:** la carga inicial de EPP no mueve stock ni solicitudes.
- **T2-B1:** el reporte lo atribuye a EPP y es falso ahí (la carga ya rechaza fechas futuras). El defecto real está en `recordMiperCommitteeDelivery` y se reasignó a C6.

## C3 — «No operar» e inspecciones (23f4c4e67)

- **T3-1:** sin OT correctiva cerrada nadie libera en el acto. Quien abrió el paro no lo libera; con OT abierta se exige override con nota.
- **T3-3:** la liberación queda auditada.
- **T3-7:** el vínculo del paro con su hallazgo sobrevive a reabrir y re-cerrar.
- **T3-8:** liberación firmada desde la ficha del equipo.
- **T3-9:** re-cerrar sólo anula las firmas de los roles que se vuelven a firmar.
- **T3-13:** declarar riesgo inminente rechaza un equipo de otra faena.
- **T3-19:** tests de la guarda de OT.
- **T3-10:** sin cambios; riesgo de la carga en lote.
- **Duda para Prevención:** con una sola persona con `review` en la faena, si ella abrió el paro sin OT cerrada necesita a otra persona.

## Decisiones que no se cambian

- **T2-M1:** un control de alcohol rechazado sí cuenta como ejecución del control del PDTP.

## Sesión principal, después de C2 y C3

- **c50bfc1ba — paridad menú-página.** Las puertas de `sustancias/page.tsx` y `departamento/page.tsx` pasan a literales para que el test de paridad las lea.
- **3efae779c — teléfono de Prevención (T0-H5).** No tenía fuente. Se agregó `preventionPhone` al perfil preventivo (`system_settings`, clave `prevention_phone`, sin migración), con validación y campo en Departamento. Llega a la `EmergencyCallCard` de la ficha y del reporte.
- **ARCHITECTURE.md:** 318 permisos (130 de Prevención). `architecture-doc-rbac` lo exige.

## C5 — art. 15, curso del art. 16 y firmas (d2bf65f4e)

- **T1-2:** la acreditación de la N°15 deja estado (`acreditada`, `sin_obligacion`, `error`); el cron `pdtp-daily-reconcile` reintenta las no acreditadas y la ficha muestra el estado.
- **T1-3:** al cerrar el acta v02 se liga el registro del art. 15 (completa el pendiente o lo crea). La persona no firma dos veces: se cuenta la firma del acta. El registro queda pendiente: no se fabrica el contenido ni la firma de quien informa.
- **T1-4:** «Entregada después del inicio» sólo para ingreso, traslado y reactivación.
- **T1-5:** auditoría de los pendientes automáticos y un resumen por «Informar a los puestos afectados».
- **T1-6:** el curso previo del OAL vale como completo sólo desde 2025-02-01 y con 480 min o más. La ventana de 3 meses no se aplica a ciclos iniciados antes del 01-11-2026; esos llevan «Verificar con Prevención».
- **T1-8:** «Marcar hecha» crea la sesión en borrador y la cierra cuando la ocurrencia queda acreditada; si falla, la anula. El cron regulariza las caídas a medias.
- **T1-11 / T1-12:** el lienzo se vacía al cambiar de ancho y descarta trazos tardíos; la firma se guarda sola a los 600 ms.
- **Opus M1 (T1-13):** una imagen de firma sólo la usa quien la subió, y una sola vez (índice único de la 0420).
- **Opus B1:** IP truncada (IPv4 /24, IPv6 /48) y agente de usuario a 200 caracteres, desde el helper confiable de auditoría.

## C1 — incidentes y RE-20 sin conexión (d89c8bfca)

- **T0-H1:** la pantalla pública del RE-20 sólo muestra los borradores de la sesión verificada. Sin red usa una marca de verificación de hasta 12 h; sin marca, sólo el conteo. El cierre de sesión borra la marca.
- **T0-H2:** el aviso que se declara al reportar nace pendiente con hora y medio precargados. Falta quién recibió y el folio, y bloquea el cierre y el reinicio hasta completarlo.
- **T0-H3:** el aviso al mandante no bloquea el cierre.
- **T0-H4:** los revisores de calidad respetan el alcance por faena.
- **T0-H5:** «No lo sé» avisa a Prevención de la faena una sola vez; el teléfono llega con 3efae779c.
- **T0-H6:** la hora del aviso telefónico no puede ser anterior al conocimiento.
- **T0-H8:** el impreso RE-20 distingue «No aplica» de «Sin información».
- **T0-H11:** «Plazo legal vencido» pasa a «Aviso atrasado».
- **T0-H12:** el trayecto no suspende la faena.
- **Opus B4:** `sexPendingLegacy` sólo se acepta desde la cola sin conexión.
- **T0-H10 (parcial):** el folio EV sale de una secuencia, y una carrera de envíos simultáneos todavía puede quemar folios. Sin huecos haría falta una tabla contador.

## C6 — PDTP, CPHS y documentos (commit siguiente)

- **T1-1:** la etiqueta nueva del paso legal se muestra en la ficha, el diálogo y el RE-36 (`displayApprovalStepLabel`). La huella de los programas firmados no cambia (prueba PGlite).
- **T1-7:** el curso del art. 16 ya no se da por incluido por la N°15 ni la N°51. Queda en «Verificar».
- **T1-9 (parcial):** los bloqueos de cobertura sólo nombran faenas visibles; las ajenas salen como conteo. Pendiente: los errores de envío y activación (`lifecycle.ts`, líneas 366 y 508).
- **T1-10:** la declaración de representante legal la recompone el servidor con la razón social del perfil.
- **H7:** el acuse sin distribución de versiones anteriores a `ACK_REQUIREMENT_EFFECTIVE_AT` (2026-12-10) baja a «alto». **Paso de deploy:** ajustar la fecha al día real de la 0416.
- **H9:** un requisito «Verificar» de la certificación del CPHS no abre CAPA.
- **H13:** página y capítulo del RIOHS con `Field`.
- **H14:** el test de PRG-10 fija la fecha y ya no se salta.
- **M2:** la entrega al CPHS del informe mensual se registra sólo con la firma del experto.
- **M3 (resto):** auditoría en la entrega de la MIPER al CPHS, el vínculo de difusión y la evaluación anual.
- **B1 de T2 (reasignado):** la entrega de la MIPER al CPHS rechaza fechas futuras y la repetición.
- **B2:** el feriado de los pueblos indígenas va por año en una tabla de 2022 a 2032, derivada del solsticio y marcada «Verificar contra el calendario oficial».
- **B3:** los días restantes de la elección del CPHS se cuentan desde mañana.

## Decisiones que no se cambian (cont.)

- **C5 T1-3:** el registro ligado al acta queda pendiente; no se fabrica la firma de quien informa.
- **C1 H6:** un aviso anterior al conocimiento se rechaza, no se descarta.
- **C3:** quien abre un paro no lo libera sin una OT cerrada.
- **Cierre de sesión:** purga todos los datos sin conexión del equipo (comportamiento previo, desde 2026-10-21).
