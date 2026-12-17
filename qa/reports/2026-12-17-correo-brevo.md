# QA: Brevo como proveedor principal de correo, con Resend de respaldo (2026-12-17)

Rama `feat/correo-brevo`, en el worktree `bodega-wt/correo-brevo`. Plan: `~/.claude/plans/hay-que-a-adir-a-quirky-scott.md`.

## Qué cambia

- Todo el correo sale por el **principal** (Brevo, por defecto). Si falla (red, timeout, 429, 5xx, clave inválida, cuenta sin créditos o rechazo), el mismo correo se reintenta en el acto por el **respaldo** (Resend, por defecto).
- Los proveedores sin clave se saltan. Sin clave de Brevo, el envío es idéntico al de antes: todo sale por Resend.
- En `/admin/correo-smtp` (permiso `admin:smtp`, sin cambios) se configuran:
  - las claves de Brevo y Resend, cifradas con el llavero;
  - el orden principal/respaldo (el respaldo se puede apagar con «Ninguno»);
  - una prueba de envío por proveedor, que no pasa por el respaldo.
- Lo guardado gana sobre el `.env`. Variables nuevas: `BREVO_API_KEY`, `EMAIL_PROVIDER_PRIMARY` y `EMAIL_PROVIDER_SECONDARY`. Si el secundario falta o no es válido, se usa el otro proveedor.
- Brevo se llama por `fetch` a `POST https://api.brevo.com/v3/smtp/email`, sin SDK. Los lotes van con `messageVersions`, en trozos de 100, y el respaldo se aplica trozo por trozo.
- La API de Brevo no admite `cid:`. Cuando el informe diario de flota sale por Brevo, su logo se carga desde `/email/chome-logo.png`, un PNG público nuevo.
- Las alertas de prevención y la salud de Administración consideran configurado el correo si cualquiera de los dos proveedores de la ruta tiene clave. Antes miraban sólo Resend.
- Sin migraciones. `system_settings` gana las keys `email.brevo.api_key` (cifrada), `email.delivery.primary` y `email.delivery.secondary`.

## Puertas deterministas

| Puerta | Resultado |
|---|---|
| `npm run typecheck` | OK |
| `eslint` sobre los 30 archivos TS/TSX tocados | OK |
| `vitest` focalizado: proveedores, fachada, ajustes, acciones, UI, salud, auditoría, respaldo del entorno, llavero, env y telemetría (17 archivos) | OK, 435 pruebas |
| `vitest` PGlite: `prevention-ops-alerts` y `fleet-daily-report-pglite` | OK, 11 y 18 pruebas |

No se corrieron `npm run lint` global, `test:fast` ni `test:e2e` completos, porque la verificación es proporcional a lo tocado.

## Revisión

Un revisor independiente (Opus) revisó el diff completo y no encontró nada crítico ni alto. Lo que sí encontró:

- **Medio, corregido.** Sin ningún proveedor, el motivo nuevo («No hay proveedor…») ya no contenía «no configurado». Con eso el informe diario de flota quedaba como fallido (503) en vez de desactivado. Ahora el motivo dice «Correo no configurado: …» y un test deja fijada esa dependencia.
- **Bajo, corregido.** En el lote de Brevo, una versión sin texto heredaba el `textContent` global, que era el del primer destinatario. Se quitó el texto global y se agregó un test de regresión.
- **Bajo, corregido.** Quedaba código muerto que decidía «configurado» mirando sólo Resend: `getResendStatus`, `testResendConnection` y la acción `testResendAction`. Se eliminó.
- **Bajo, corregido.** El aviso general podía quedar en verde por una prueba correcta del respaldo mientras el principal fallaba. Ahora usa la prueba del proveedor que efectivamente envía.

## Recorrido de navegador

El recorrido usó Playwright (Chromium de la caché) contra un `next dev --webpack` propio en `:3022`, levantado desde el worktree. La base fue la E2E desechable `bodega_e2e_correo` (`.pg-e2e` en :55432), con un llavero desechable que sólo vivió en el proceso. Sin `.env` del repo.

| Paso | Resultado |
|---|---|
| Estado inicial sin claves | «Suspendido: ningún proveedor configurado», ruta «Brevo (sin clave, se salta) → Resend (sin clave, se salta)» |
| Guardar una clave de Brevo inválida | «Clave de Brevo guardada». El origen pasa a «Guardado en la plataforma». La clave no aparece en el DOM |
| «Enviar prueba por Brevo» | Llamada real a Brevo: «Brevo no aceptó la clave de API (401): Key not found». Queda auditada y el aviso general la muestra |
| Ruta «Resend, sin respaldo» | «Ruta de envío guardada: sólo Resend». Brevo pasa a «Fuera de la ruta» |
| Restaurar el orden del servidor | Vuelve a «Brevo → Resend» |
| Restaurar la clave de Brevo | Se borra lo guardado. La clave no aparece en el DOM |
| Consola y red | Sin errores de consola ni respuestas 5xx |
| 1440 px, 1920 px y 390 px | Sin cortes ni desbordes |

## Prueba real con Brevo (2026-12-17, 16:02)

Con la clave de Brevo del usuario (desde su `.env.local`, sin pasar por el agente) y el dev de :3022, «Enviar prueba por Brevo» devolvió «Correo de prueba enviado por Brevo a allopze@gmail.com». La pantalla quedó en «Entrega confirmada».

- Confirma que Brevo acepta `htmlContent` y `textContent` juntos.
- Antes de eso hubo dos rechazos, y la pantalla mostró el motivo exacto en los dos:
  - «401: Key not found», con la primera clave;
  - «401: unrecognised IP address», porque la cuenta tiene lista de IP autorizadas. El usuario autorizó la IP del Mac.
- Falta que el usuario confirme que el correo llegó a la bandeja, porque «aceptado» no garantiza entrega.

## Huecos de verificación

- El respaldo automático (Brevo falla → sale por Resend) está cubierto por pruebas unitarias, no en el navegador: el `.env.local` del Mac no tiene clave de Resend.
- No se corrió la E2E completa.

## Antes de guardar la clave de Brevo en producción

1. Verificar `portalchome.cl` en Brevo: DKIM, SPF con `include:spf.brevo.com` y DMARC. Dar de alta `plataforma@portalchome.cl` como remitente.
2. En la cuenta de Brevo, revisar dos cosas:
   - **La cuenta SÍ tiene lista de IP autorizadas:** hay que agregar la IP pública de SERVIDOR-CHOME. Si no, Brevo responde 401 y todo cae a Resend, sin avisar más que en el log.
   - El rastreo de clics en transaccional, porque reescribe los enlaces de invitación y de recuperación de contraseña.
3. Guardar la clave en Administración › Correo y usar «Enviar prueba por Brevo».
