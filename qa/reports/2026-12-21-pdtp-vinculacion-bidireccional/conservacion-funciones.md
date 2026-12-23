# Conservación de funciones y pasos antes y después

El inventario inicial se tomó del código antes de editar (explorador de la UI, 2026-12-21). Cada función tiene su ubicación nueva y la prueba que la confirma. Funciones reubicadas: 3. Funciones eliminadas: 0. La única ubicación que cuesta un clic más es la acreditación general de una plantilla.

## Creador y editor de actividades (`components/prevention/pdtp-activity-creator*`, `/prevencion/pdtp/[programId]/editar`)

| Función | Antes | Ahora | Prueba |
|---|---|---|---|
| Programa (en el alta desde Administración), origen usar o crear, actividad de catálogo, actividad nueva (código, título, descripción, guía), responsable | Creador | Igual | `pdtp-activity-creator.test.tsx`, `guided-activity-form.test.tsx`, `pdtp-actions.test.tsx` |
| ¿Cuándo? (recurrencia o fecha única, evento disparador, plazo) y vista previa de la recurrencia | Creador | `schedule-section.tsx`; la vista previa queda junto a la de acreditación y medición | `pdtp-activity-creator.test.tsx` |
| Submódulo destino | «¿Dónde se ejecuta?» | Igual. Si falta el permiso del submódulo, la opción aparece deshabilitada antes de guardar | ídem |
| Criterio de cumplimiento, respaldo (casilla, tipos, evidencia mínima), recordatorios, audiencias, notas | Siempre visibles | Plegados en «Más opciones», con resumen de lo configurado | `guided-activity-form.test.tsx` |
| «Instrumento específico» (sólo si ya existía el vínculo) | Select con etiqueta cruda `sourceType · id · evento` | «¿Cómo se acredita?», con buscador en el servidor y tarjetas legibles (código, nombre, estado, faenas, vínculos) | `accreditation-preview.test.ts`, `instrument-picker.test.tsx` |
| Medición (`indicatorMode`, meta) | Fijada a mano por cliente y servidor; «Configurar» la pisaba | «¿Cómo se mide?»; al editar se conserva lo guardado | `pdtp-activity-actions-config.test.ts`, `pdtp-activity-accreditation-config.test.ts` |
| Borrador local | localStorage | Igual, con los campos nuevos; un borrador antiguo abre sin romper | `pdtp-activity-creator.test.tsx` |
| Tabla del editor: objetivo, subir/bajar, duplicar, adoptar revisión, Configurar/Editar, Retirar, lote | Editor | Igual. Agrega el estado de vinculación sólo en las filas que requieren atención (TB2), su acción y el filtro «Requiere tu atención» (TB5) | `actividades-tab.test.tsx` |
| Objetivos, planificación global, patrones, ajustes por faena, carpeta N°19, ejecutores, comparación con la base, datos del programa, vistas, importación Excel | Editor | Sin cambios | Tests existentes del editor (en verde) |

## Habilitación → Centro de vinculaciones (`/prevencion/pdtp/[programId]/habilitacion`)

| Función | Antes | Ahora | Prueba |
|---|---|---|---|
| Bandeja agrupada por causa, orden por gravedad, vistas rápidas, filtros de faena, tipo y orden, chips, búsqueda TopBar, `aria-live`, tarjetas móviles, vacíos con CTA | Página única | Pestaña «Problemas», con las mismas funciones y el grupo nuevo «Pendientes de vinculación» (no bloqueante) | `activity-readiness-workbench.test.tsx`, `readiness-copy.test.ts`, E2E `pdtp-habilitacion` |
| Remedios: abrir o aprobar plantilla, pedir aprobación, control anual, planes, roles, padrón, editor, crear v+1 | Sólo con el primer instrumento | Todas las alternativas, cada una con su acción. `config_required`/`link_required` llevan al centro (el ancla antes no existía); con programa activo, vincular ya no pide v+1 | `resolve-readiness.test.ts`, `pdtp-readiness-links.test.ts` |
| Entrada desde la ficha («Resolver lo que falta», «Habilitar actividades») | Ficha | Misma ruta. El menú dice «Centro de vinculaciones». La tarjeta cuenta los pendientes de vinculación | `coverage-summary-card.test.tsx` |
| Nuevo | — | Pestañas «Por actividad» (estado por faena, una acción principal, menú, lote con vista previa, «Ver cálculo») y «Por instrumento» (vinculados y disponibles sin actividad) | `link-center.test.tsx` (34) |

## Superficies de origen

| Función | Antes | Ahora | Prueba |
|---|---|---|---|
| Plantillas: «Acreditación PDTP» (diálogo general, ejes ejecutar y revisar, `expectedVersion`, historial) | Menú de la fila | Menú → «Programa preventivo» → «Editar acreditación general»: mismo diálogo, un clic más. El panel agrega los vínculos por programa | `program-sheet` en plantillas, E2E `prevencion-inspecciones-catalogo` (actualizado) |
| Plan de emergencia: «Acreditación PDTP» | Botón en la fila de acciones | Sección «Programa preventivo» del plan → «Editar acreditación general». El dato del encabezado dice «Acreditación general» | `plan-detail.test.tsx` |
| Taxonomía: selectores al publicar y por acuse | Formulario del tipo | Igual. El menú de la fila suma «Programa preventivo». La columna general, antes oculta, ahora es visible | tests de taxonomía |
| Capacitación: control anual (calendario, lista, filtros, exportar, personas sin curso, marcar hecha, completar con curso) | Página | Vista «Control anual» (por defecto), sin cambios | `page.test.tsx`, `training-occurrence-list.test.tsx`, E2E `capacitacion-paginada` |
| Capacitación: registrar sesión con nómina | Diálogo | Igual, con el campo «Curso» opcional y «Se imputará a…». Tipo nuevo «Capacitación específica» para cursos propios | `course-register-dialog.test.tsx`, `course-imputation.test.ts` |
| Nuevo | — | Vista «Cursos»: alta, ficha, sesiones y asistentes, anular asistencia o sesión, activar/desactivar, «Programa preventivo» | `courses-view`, `course-sheet`, `new-course-dialog` |
| Campañas | Selector por fila | Sin cambios. El selector sigue escribiendo una compatibilidad que nunca acredita (ver riesgos) | `campanas-client.test.tsx` |

## Pasos de las tareas frecuentes

| Tarea | Antes | Ahora |
|---|---|---|
| Crear una actividad con destino Capacitación sin curso | 7 clics, 1 pantalla; después no había forma de vincular | 5 clics, 1 pantalla. «Vincular más adelante» viene marcado; la fila queda «Pendiente de vinculación» con la acción «Vincular» |
| Asociar un curso existente a una actividad | 6 clics, sólo si el vínculo ya existía (para Capacitación no se podía) | Al crear: 8 clics. En una actividad existente: «Vincular» desde la tabla o el centro, 4–5 clics |
| Crear un curso y vincularlo a una actividad pendiente | Imposible: no había alta de cursos | ~7 clics y 1 campo de texto, en una sola pantalla (Capacitación → Cursos) |
| Resolver una actividad sin instrumento | `config_required` sin ruta guiada (ancla inexistente) | Centro → fila → «Vincular» → elegir → confirmar |

Los pasos de más se explican así: «Vincular ahora» suma la elección del instrumento (2–3 clics) a cambio de dejar la actividad lista en el mismo guardado. Pasar por «Más opciones» sólo es necesario para cambiar el criterio, la evidencia o los recordatorios.
