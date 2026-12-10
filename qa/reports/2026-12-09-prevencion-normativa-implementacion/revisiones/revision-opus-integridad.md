# Revisión de integridad: migraciones, RBAC y privacidad (main..HEAD, feat/prevencion-normativa)

Revisé sólo leyendo el código. No corrí tests, tsc, lint ni el script de la cadena de migraciones, como pide el brief. Todas las rutas son relativas a `/home/ubuntu/dev/chome/bodega-wt/prevencion-normativa`.

## Alta

**A1. La migración 0416 choca con la de `feat/reporte-equipos-carga-lote`: la que se despliegue segunda se salta en silencio.**
- `db/migrations/meta/_journal.json`: `0416_prevencion_normativa_t0` tiene `when` 1796836136729 y `0419` tiene 1796853636451. La otra rama trae `0416_optimal_malice` con `when` 1796836638651 y el mismo `prevId` (a16dbdba, el de 0415).
- **Escenario:** se fusiona y despliega Prevención, y el máximo `created_at` queda en …3636451. Después entra la rama de reportes. Su 0416 (…6638651 < máximo) no se aplica y drizzle informa «applied successfully». Es el incidente descrito en `db/AGENTS.md`. Al revés pasa lo mismo: si reportes ya corrió en `bodega_dev`, la 0416 de Prevención se salta allí.
- **Corrección:** la rama que se fusione segunda borra su migración y la regenera con `db:generate` sobre el main ya fusionado, para que quede 0420 con un `when` nuevo. No se toca el `when` a mano.

**A2. Una denuncia de Ley Karin sin investigadores queda huérfana para siempre.**
- `lib/services/prevention-reserved-cases.ts:378-386`: los miembros se fijan una sola vez al crear el caso, con quienes tienen hoy `investigate` en esa faena.
- No hay ninguna función que agregue miembros después: el único insert en `prevention_reserved_case_members` está en este servicio y sólo corre al crear.
- `listReservedCasesForMember` (`:479-492`) y `getReservedCaseSummary` (`:529`) exigen membresía.
- Las notas dicen que `investigate` no tiene grant por defecto y que «en prod hay que asignarlo a mano». No dicen que lo denunciado antes de esa asignación no se recupera.
- **Escenario:** se despliega y un conductor denuncia el mismo día. Sale `noRecipients`. Cuando RRHH recibe `investigate` al día siguiente, el caso no aparece en ninguna lista y nadie lo puede abrir. El plazo de derivación de 3 días vence sin aviso.
- **Corrección:** al conceder `investigate` en una faena, o con una acción «asumir caso» auditada, agregar como miembro en los casos sin miembros. Además, avisar a `privacy:manage_requests` cuando un caso nace sin miembros.

## Media

**M1. La imagen de una firma se puede reusar para firmar otro documento de la misma faena.**
- `lib/services/prevention-evidence-upload.ts:193-197`: si el archivo ya está ligado a la misma faena, `claimPreventionEvidenceUpload` retorna sin verificar quién lo subió ni si ya se usó.
- `lib/services/prevention-signatures.ts:56-68`: sólo compara dominio, MIME y sha256, y la huella se calcula descargando la imagen.
- `db/migrations/0417_prevencion_normativa_t1.sql:169-170`: no hay índice único sobre `image_path`.
- **Escenario:** un supervisor con `prevention:alcotest:register` y `prevention:alcotest:view` descarga desde `/api/prevencion/firmas/<nombre>` la firma de un trabajador de su faena. La usa como `imagePath` del consentimiento en un control de alcohol que nunca se hizo (`prevention-alcotest.ts:259-268`). Queda una firma «en pantalla» válida.
- **Corrección:** para `method = 'pantalla'`, exigir `uploadedByUserId === capturedByUserId` y que la ruta no esté ya en otra firma. Se puede hacer con un índice único parcial `image_path WHERE voided_at IS NULL`. El escaneo en papel puede seguir compartido, porque una nómina en papel lleva varias firmas.

**M2. Roles amplios ven datos de salud nominativos de salud ocupacional.**
- `lib/prevention/occupational-health.ts:49` (`view` incluye `prevention:hygiene:view`) y `:53` (`diepView` incluye `prevention:incidents:view`). Por manifest, `hygiene:view` lo tienen `cphs` y `jefe_terreno`, e `incidents:view` también `supervisor_terreno`.
- Lo que ven:
  - en la página del programa de vigilancia (`app/(app)/prevencion/higiene/programas/[programId]/page.tsx:46-47`): las solicitudes al organismo administrador de toda la faena, con nombre de la persona, tipo «Calificación de una enfermedad» y el texto libre `response`. También los traslados por enfermedad profesional (art. 69) con nombre y `reason` libre (`lib/services/prevention-occupational-health.ts:197`, `:322`);
  - en el incidente: el bundle de la DIEP, con inicio de síntomas y las respuestas del organismo (`:454`).
- Sólo una ayuda en pantalla pide no escribir el diagnóstico.
- **Escenario:** un integrante del CPHS abre el programa de vigilancia y lee «Pérez, Juan · Calificación de una enfermedad · Respuesta: se califica de origen laboral; reubicar sin exposición a ruido», más su traslado de puesto.
- **Corrección:** las listas con persona y `response`/`reason` las ve sólo `health:manage_surveillance` o `hygiene:assess`. A `hygiene:view` y a `incidents:view` se les muestran conteos o el estado del trámite, sin nombre ni texto.

**M3. Ley Karin: todos los investigadores de la faena entran al caso, sin poder excluir al denunciado.**
- `lib/services/prevention-reserved-cases.ts:378-387`: todo usuario con `investigate` en la faena queda como miembro y recibe el aviso. Sólo se excluye a quien denuncia. No hay forma de quitar un miembro.
- **Escenario:** el jefe de faena tiene `investigate` y es la persona denunciada. Recibe la notificación y abre el relato cifrado, porque es miembro.
- **Corrección:** que el formulario permita marcar investigadores en conflicto y excluirlos, o derivar a un receptor designado en vez de a todos. Dar además una acción auditada para quitar miembros.

**M4. Generadores de lodos: se editan y retiran fuera de la faena propia.**
- `lib/services/prevention-substances.ts:436-446`: al editar sólo valida que la faena nueva esté en el alcance. No mira `current.worksiteId`.
- `:471-484`: `retireSludgeGenerator` no valida alcance.
- `app/api/prevencion/sustancias/evidence/[name]/route.ts:44`: sirve la autorización sanitaria sin filtrar por faena.
- **Escenario:** un `prevencionista_faena` de la faena A manda a `retireSludgeGeneratorAction` el id de un generador de la faena B y lo retira. O lo edita y lo mueve a su faena.
- **Corrección:** cargar el registro actual y exigir `worksiteVisible(scope, current.worksiteId)` en editar y retirar, y filtrar la descarga por faena.

**M5. Los tipos de permiso que ya existen quedan con `category = 'otro'` y no hay forma de cambiarlo.**
- `db/migrations/0419_prevencion_normativa_t3.sql:264`: la columna nace con default `'otro'`, sin backfill.
- No existe ningún `update(preventionPermitTypes)` en el código. `seedChomePermitTypes` (`lib/services/prevention-permits.ts:276`) omite un código que ya existe.
- Con eso no se activan las reglas de la T3 que dependen de la categoría:
  - exigir peligro de la MIPER (`:317`);
  - plan de izaje (`:624`, `:732`);
  - licencia del operador.
- **Escenario:** producción tiene un tipo «Izaje» con otro código. Queda como `otro`, así que el permiso se aprueba sin plan de izaje. Al sembrar aparece un segundo tipo «IZA» duplicado.
- **Corrección:** UPDATE de datos en la migración que mapee los tipos existentes por código o nombre, o permitir editar la categoría y los controles mínimos con auditoría.

## Baja

**B1. Las firmas no guardan IP ni user-agent.**
- `db/migrations/0417_prevencion_normativa_t1.sql:103-127`: la tabla `prevention_signatures` no tiene esas columnas, y el plan las pide truncadas (plan, Tanda 1, `prevention_signatures`).
- **Escenario:** se impugna una firma en pantalla y sólo queda quién operó el equipo, sin rastro del dispositivo.
- **Corrección:** columnas `ip_prefix` (/24) y `user_agent` (máximo 200 caracteres), llenadas desde la ruta o la acción.

**B2. Evidencias de calor y de salud ocupacional se referencian sin reclamar el archivo.**
- `lib/services/prevention-heat.ts:57-61` y `lib/services/prevention-occupational-health.ts:66-70`: sólo validan el formato de la ruta. No llaman a `claimPreventionEvidenceUpload`, así que no verifican que el archivo exista, de quién es ni de qué faena.
- `recordPositionTransfer` (`:289-293`) liga `adminOrgRequestId` sin comprobar que sea de la misma persona o faena.
- **Escenario:** un plan de calor de la faena A apunta a un archivo de la faena B. Desde ese momento, quien sólo ve A descarga el archivo de B por `/api/prevencion/higiene/calor/evidence`. Hay que conocer el nombre (nanoid de 20), así que el riesgo es bajo.
- **Corrección:** reclamar la evidencia con la faena del registro, igual que en izaje y firmas, y validar que la solicitud ligada al traslado sea de la misma persona.

**B3. La evidencia de salud ocupacional queda en caché.**
- `app/api/prevencion/salud/evidence/[name]/route.ts:50` responde con `private, max-age=300`. Karin usa `no-store`.
- **Escenario:** un PC compartido de faena conserva 5 minutos en caché la respuesta de calificación.
- **Corrección:** `private, no-store`.

**B4. La migración 0416 reescribe la historia de sesiones anteriores a 2025.**
- `db/migrations/0416_prevencion_normativa_t0.sql:23-25`: el UPDATE no filtra por fecha.
- **Escenario:** las sesiones del programa CPHS 2024, regidas por el DS 54, pasan a citar «art. 39 del DS 44».
- **Corrección:** acotar con `due_on >= '2025-02-01'` o por el año del programa. Como la migración aún no está en producción, conviene corregirla antes de desplegar.

**B5. Borrar una fila de la MIPER borra en cascada los vínculos de permisos ya emitidos.**
- `db/migrations/0419_prevencion_normativa_t3.sql:280`: `permit_risk_links` tiene `ON DELETE cascade`.
- `lib/services/miper/entries.ts:200-215`: `deleteMiperEntry` sólo bloquea si hay marcador en el mapa o vínculo con el PDTP. `assertEditable` (`lib/services/miper/shared.ts:93`) admite matrices `published`.
- **Escenario:** se borra una fila publicada y el permiso impreso pierde sus peligros vinculados. Los pasos del AST sobreviven porque son una copia.
- **Corrección:** bloquear el borrado si hay un `prevention_permit_risk_links`, o usar `restrict`.

## Revisado sin hallazgos
- **CHECK nuevos:** ninguno rompe filas existentes. Los de dominio de `prevention_evidence_uploads` y de tipo de notificación son superconjuntos de los anteriores. Los demás caen sobre columnas nuevas y nulas, o tienen rama `IS NULL`.
- **`NOT NULL` en tablas con filas:** todas las columnas nuevas tienen default (`category`, `minimum_controls`, `initial_load`, `simulates_real_emergency`, `sensitive_groups`).
- **SQL de datos:** es idempotente y con `WHERE` acotado: POL-SST, factores de riesgo, escenarios, `authority_source`, `signed_backup_path`, etiqueta legal, catálogo RE-20 y PTS.
- **Cadena `prevId`** de 0415 a 0419: coherente.
- **Acciones nuevas:** todas exigen permiso en el servidor y la mayoría también alcance de faena (salvo M4).
- **Rutas `.../[name]`:** cotejan contra la base con igualdad exacta y nombres nanoid, salvo M4 y B2.
- **Alias en `module-toggles-routes.ts`:** cubren todas las APIs nuevas.
- **IDs de permisos:** sin duplicados.
- **Alcohol:** la lista lleva iniciales, y el nombre y el valor medido van sólo a quien tiene `register`. La firma de consentimiento se ve sólo con `alcotest:view`.
- **Licencias en permisos:** sólo se muestra el estado.
- **Exportaciones Excel nuevas:** filtran por permiso y alcance.
