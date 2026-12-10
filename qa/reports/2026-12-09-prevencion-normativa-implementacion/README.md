# Prevención conforme a la normativa: informe de implementación (2026-12-09)

Rama `feat/prevencion-normativa` (worktree `bodega-wt/prevencion-normativa`), sin fusionar a `main`. Parte de la auditoría UI/UX normativa del mismo día ([`../2026-12-09-prevencion-uiux-normativa/`](../2026-12-09-prevencion-uiux-normativa/)), que dejó a Prevención **NO APTO** con 165 hallazgos. Implementa su hoja de ruta (fases 0 a 3) según el plan aprobado: cuatro tandas, cada una con un paso 0 en la sesión principal (esquema, migración, permisos y contratos) y líneas en paralelo dueñas de sus archivos.

## 1. Resultado

| Estado | Hallazgos |
|---|---|
| Resuelto | 136 |
| Parcial | 24 |
| Pendiente | 0 |
| No se implementa (decisión del plan) | 3 |
| Fuera del código | 2 |
| **Total** | **165** |

La tabla se cortó en fb1ad0436. Los commits posteriores (CI, specs E2E, Departamento y fecha del curso) no cambian ningún estado.

Los 11 críticos quedan resueltos en el código. Tres dependen además de un paso operativo (sección 6). El detalle por hallazgo, con su commit y archivo, está en [`estado-hallazgos.md`](estado-hallazgos.md). Los 24 parciales dicen qué falta.

«Resuelto» significa que el cambio está en el código y pasó la revisión. No significa que cada hallazgo se haya visto en pantalla: lo verificado en el navegador se detalla en la sección 4.

## 2. Qué cambió

| Tanda | Contenido | Commits |
|---|---|---|
| T0 · textos y reglas | Aviso inmediato ante accidente grave (tarjeta de emergencia, criterios de grave sin lesión, pantalla sin conexión), carriles de aviso con hora declarada, medio y receptor, suspensión con hora y responsable; DS 40, DS 54 y ODI reemplazados por el DS 44 con un test guardián; acuse del PTS; MIPER exige programa a Importantes e Intolerables; contenido mínimo del RIOHS (art. 58 N°2 i y j) y paridad del CPHS; etiquetas en español y glosario; «Pueden aprobar» en las colas | 62aae0e91 … f84c85d38 |
| T1 · lo más sancionado | Firma genérica (pantalla, papel escaneado o «No pudo firmar»); registro de información de riesgos del art. 15 por persona con contenido congelado de la MIPER y firma; curso de 8 h del art. 16 por persona; cobertura de la MIPER por puesto, factores del art. 7, actividades y accidentes; PDTP con compuerta de cobertura y firma de Legal y RRHH como representante legal; tramitación del RIOHS | 82602b077 … 77c0dec73 |
| T2 · estructura y registros | Casos reservados de Ley Karin con plazos y control de alcohol; CPHS completo (elección, curso de orientación, extraordinarias, acta imprimible, entregas) y Delegado; Departamento de Prevención, experto y perfil de empresa; informe mensual del experto y evaluación anual del PDTP; difusión del programa, MIPER y PTS; personas del incidente con sexo y registro del art. 73; EPP con firma y certificación y ficha preventiva; carpeta de fiscalización; riesgo residual y grupos sensibles en la MIPER | 60f9fc51d … ac0441bad |
| T3 · riesgos de Chome | Plan de izaje y accesorios; permisos con peligros de la MIPER, PTS, tipos de Chome e impreso; chequeo preuso con «No operar»; calor (art. 98 bis), nivel de acción, vigilancia de la salud y DIEP; sustancias, HDS y lodos; riesgo grave e inminente y plan de emergencia; mapa de riesgos con leyenda y versión | a46dcbe79 … 6ceb4b1cb |
| Revisión y correcciones | Cuatro revisiones Sonnet (una por tanda) y una de integridad con Opus (migraciones, RBAC y privacidad), en [`revisiones/`](revisiones/); correcciones C1 a C7, migración 0420 y ajustes de verificación | 11989c4e7 … (ver [`correcciones.md`](correcciones.md)) |

Cinco migraciones: `0416_prevencion_normativa_t0` a `0420_prevencion_normativa_correcciones`. Permisos: 318 en total, 130 de Prevención.

Notas de cada integración y pedidos cruzados entre líneas: [`notas-integracion.md`](notas-integracion.md).

## 3. Verificación automática

| Puerta | Resultado |
|---|---|
| `npm run typecheck` (heap 8192 MB) | Verde |
| `npm run lint` | Verde |
| `npm run db:verify-migrations` | Verde (421 entradas) |
| `npm run test:fast` | Verde tras dos ajustes reales: descripción de «Cierres» de más de 90 caracteres y el contrato de firma en entregas de EPP (4dbe3e015) |
| PGlite (`vitest.pglite.config.ts`) | 195 archivos, 2622 tests en verde |
| Suites Postgres (:55432, de a una) | 16 de 16 en verde. La de incidentes se ajustó a la compuerta RIE-03 y a los carriles inmediatos (6581d4a8f) |
| E2E en worktree desechable | Corrida grande de 427 tests (specs nuevos, afectados, `densidad-kpi*` y `accessibility`): 350 passed, 37 failed, 40 did not run. Tras los arreglos, los 16 archivos con fallas o tests sin correr se volvieron a correr juntos: **100 passed, 0 failed** (7efa6daaf) |

**Qué había detrás de las 37 fallas E2E** (los 40 «did not run» quedaron detrás de ellas en archivos seriales). Casi todas eran specs desactualizados frente a la implementación:
- RIE-04 exige el riesgo residual a los Importantes. Se agregó el helper `registrarResidual` y la siembra correspondiente.
- La DIAT ahora muestra «Folio o referencia».
- Cambiaron los nombres reales de los formularios nuevos (casos reservados, art. 15, curso).
- Había locators ambiguos: «Faena» también calzaba con la casilla «Afectó a varias personas…», y el enlace oculto de la tarjeta móvil quedaba primero.
- Hubo clics que se perdían porque llegaban antes de la hidratación.

Ninguna aserción se debilitó. Un solo defecto era de la app: el `DatePicker` de «Fecha en que se realizó» en el curso no tenía nombre accesible (65f736a3d).

**Locks de Postgres.** El esquema de la rama necesita más entradas en la tabla de locks: `DROP SCHEMA public CASCADE` toma unos 13.760 locks (main 12.840) y la migración desde cero, unos 12.918. Con el valor por defecto (`max_locks_per_transaction = 64`) dos migraciones simultáneas no caben y fallan con «out of shared memory». El contenedor local quedó en 256 y el CI lo sube a 256 en los jobs db, build y e2e (6581d4a8f). Producción migra una sola vez y con una conexión, así que no debería afectarle. Igual conviene vigilarlo si el servidor de prod tiene un valor menor.

## 4. Verificación en navegador

Build de producción de la rama (standalone, puerto 3131) contra `bodega_capture_e2e` migrada a la 0420 y sembrada con los servicios nuevos.

- **Recorrido de las 111 rutas de Prevención a 1440 y 390 px**, más las pestañas de cada una: 288 capturas en total. Todas devuelven 200, ninguna desborda en horizontal a 390 px y la consola no registró errores, salvo un caso:
  - **«Departamento de Prevención» caía con «Algo salió mal»** en los dos anchos. La opción «Sin declarar» del organismo administrador iba con valor vacío, y el `Select` de Radix no lo admite. Se corrigió en 7025c5939 con un test que reproduce el error. Después se reconstruyó sobre 7efa6daaf y se volvió a verificar: la página carga a 1440 y 390 px, el selector ofrece «Sin declarar» y los cuatro organismos, y la consola queda sin errores. Las capturas `desktop-departamento.png` y `mobile-departamento.png` ya son de esa build.
  - En el servidor quedan dos avisos «Ruta fuera del espacio de documentos SST». Vienen de un archivo ficticio de la siembra de capturas que ya está en `main` (`scripts/capture-all-routes.ts`), no de la rama.

  Capturas en `audit/screenshots/prevencion-2026-12-09-implementacion/`, con su `index.json`.
- **Lista de casos reservados:** en la E2E, el clic en el folio parecía no navegar. Con un clic real sobre el enlace visible navega bien a 1440 y a 390 px. La falla era del locator del spec, que tomaba primero el enlace oculto de la tarjeta móvil.
- **Firma en pantalla con puntero táctil emulado** (390 px, `hasTouch`), en «Registrar información de riesgos» de `/prevencion/trabajador/qa-wk-007`: el trazo cambia el lienzo de «sin firmar» a «firmado», `touch-action: none` evita el desplazamiento y la firma se autoguarda («Firma guardada»). Sin errores de consola. Capturas `firma-tactil-antes.png` y `firma-tactil-despues.png`.

**Observaciones cosméticas de la pasada (corregidas el 2026-12-10 en 474fc0eff):**
- En el diálogo del art. 15, «La firma en pantalla deja constancia de que la persona estuvo presente…» salía arriba del formulario y otra vez bajo cada firma. Ahora acompaña sólo a la firma en pantalla, y los diálogos con dos firmas («Registrar información» y «Completar firma») lo muestran una vez.
- En la ficha del permiso de izaje, la fila «Peligro MIPER de origen» dejaba tres celdas vacías en gris en la grilla de datos. Ahora la última celda ocupa lo que falta de su fila.
- En «Casos reservados» a 390 px, el folio del caso se cortaba («RES-2026-Z3C…») cuando la etapa era larga («Derivada a la Inspección del Trabajo»). La etapa pasó a ser un campo de la tarjeta y el folio queda entero.

Verificado con la build de 474fc0eff sobre `bodega_capture_e2e`, a 1440 y 390 px y sin errores de consola:
- el aviso sale 1 vez en cada diálogo;
- la última fila de la grilla cubre todo el ancho (1128 de 1128 px y 358 de 358 px);
- ninguno de los 3 folios se recorta.

Tests: `signature-capture.test.tsx`, `risk-information-form.test.tsx` y el nuevo `permit-detail-grid.test.ts`, 15 de 15. Capturas en `audit/screenshots/prevencion-2026-12-10-cosmeticos/`.

## 5. Decisiones

- **Representante legal (PRG-02):** se mantienen los pasos JDPR → Legal y RRHH. Quien firma por Legal y RRHH marca «Firmo como representante legal de … según poder vigente», y eso sale en la ficha, el RE-36 y el Excel. No hay paso ni permiso nuevo. La huella de los PDTP ya firmados se conserva pese al renombre del paso (0420).
- **Firma de la persona trabajadora:** en pantalla por defecto; impreso firmado y escaneado como respaldo con mayor valor probatorio; «No pudo firmar» con motivo queda pendiente a la vista. La firma en pantalla se rotula como constancia de presencia, no como firma electrónica avanzada.
- **Entregas de EPP:** cambia una decisión de agosto de 2026 (88923f24e, entregas sin firma). Ahora una entrega con EPP pide firma o «No pudo firmar», salvo la carga inicial (PER-09).
- **Compuertas nuevas** (RIE-03, PRG-01, RIOHS i y j, firmas al cerrar actas): se aplican a envíos y versiones posteriores al deploy y siempre dicen qué falta y cómo resolverlo. Lo vigente no se toca.
- **No se implementan:** GOB-17 (protección de datos, queda como pregunta para Legal), PER-25 y PER-26 (no son defectos).
- **Lo no respaldado por norma verificada** se rotula «Verificar» o «No verificado» en pantalla: temas de la Res. Ex. 1.117/2026, alcance del art. 29 y texto del art. 47, días de la Ley Karin, nivel de acción de PREXOR, símbolos de la Res. Ex. 129/2025 y dedicación del art. 55. La excepción es el feriado de los Pueblos Indígenas: su «Verificar» está sólo en el comentario del código (`lib/prevention/miper/business-days.ts`).

## 6. Pasos de deploy (los corre el usuario)

1. **Choque de la 0416.** `feat/reporte-equipos-carga-lote` también tiene una 0416. La rama que se fusione segunda regenera su migración (`db:generate` sobre `main` actualizado) y vuelve a correr `node scripts/verify-migration-chain.mjs --update-checksums`.
2. **`ACK_REQUIREMENT_EFFECTIVE_AT`** (`lib/services/prevention-documents/integrity.ts:363`) dice hoy 2026-12-10. Hay que fijarla al día real en que se aplique la 0416. Es el corte desde el que el PTS exige acuse: una versión anterior sin distribución se marca como «alto», y no como crítico, en la integridad documental. Con una fecha más temprana que el deploy, los PTS ya publicados aparecerían como críticos.
3. **Migraciones 0416 a 0420** con el servicio `migrate` de docker-compose. El SQL de datos va dentro y es idempotente (textos DS 54, acuse del PTS, etiqueta del paso legal, factores del art. 7, escenarios y tipos de permiso).
4. **`db:sync-rbac`**, que el deploy ya corre. `prevention:reserved_case:view` e `investigate` no tienen grant por defecto: hay que asignarlos a mano (por ejemplo, a Legal y RRHH), o las denuncias de Ley Karin quedan sin quien las vea.
5. **Perfil preventivo** en «Departamento de Prevención»: organismo administrador, cotización, representante legal, dotación y teléfono de Prevención. Sin el teléfono, la tarjeta de emergencia no muestra «Llamar a Prevención».
6. **Plantillas de inspección:** importar y aprobar `chequeo_rapido_preuso` y las cuatro `preuso_*`. Para las plantillas ya aprobadas que citan el DS 40:
   `APPROVE_DRY_RUN=true APPROVE_ACTOR_USER_ID=<id> npx tsx --env-file=.env.local scripts/republish-normative-inspection-templates.ts`
   y, si la vista previa está bien, el mismo comando sin `APPROVE_DRY_RUN`.
7. **Tipos de permiso de Chome** («Cargar tipos de Chome») y distribución de los PTS vigentes a la dotación afectada.
8. **PDTP 2026 (FR-09):** en prod sigue en borrador. Prevención asigna ejecutores a las 53 actividades y lo activa **antes** del deploy, o la compuerta de cobertura (PRG-01) lo frenará.
9. `bodega_dev` y `plataforma-dev` se migran para probar.

## 7. Riesgos y deuda conocida

- **Carga en lote de reportes de turno (T3-10).** Al fusionar con `feat/reporte-equipos-carga-lote`, todo ítem `fatal` de una inspección con equipo abre un paro «No operar» y avisa. Una carga en lote de reportes antiguos puede abrir paros masivos. No está mitigado: hay que decidir si la carga en lote los omite.
- **T1-9:** los mensajes de error al enviar o activar el PDTP (`lib/services/pdtp/lifecycle.ts`, ~371 y ~515) pueden nombrar faenas ajenas al usuario.
- **Folio EV (INC-25):** sale de una secuencia; envíos simultáneos aún pueden quemar folios.
- **T3-4:** carrera de milisegundos al habilitar un permiso de izaje, sin test.
- **`createPermitType` manual** sin auditoría (código previo).
- **Locks de Postgres** (sección 3).

## 8. Vacíos de verificación

- E2E: no se corrió la suite completa, sólo los specs nuevos y los afectados; el resto lo corre el CI. Con la máquina cargada, varias interacciones de cliente pierden el clic o el texto si ocurren antes de hidratar (el expediente RE-20, los conmutadores por `pushState`, los textareas controlados). Los specs reintentan. No se trató como defecto, pero en un teléfono lento puede verse igual.
- En la siembra E2E, el investigador designado de Ley Karin es «Comprador E2E», no el administrador. El spec del propósito entra con ese usuario.
- El recorrido en navegador se hizo con un solo usuario (admin de QA), no con cada rol. La paridad de permisos la cubren `prevention-rbac` y los tests de navegación.
- No se probó contra producción ni con datos reales.
- La revisión del recorrido se basó en el `index.json` (estado HTTP, desborde horizontal, errores) y en capturas de las pantallas nuevas. No se miraron una por una las 288 capturas.
