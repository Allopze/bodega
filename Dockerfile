# syntax=docker/dockerfile:1

# La imagen se compila en una máquina y corre en otra: desde 2026-12 el
# desarrollo vive en una Ampere A1 de Oracle (arm64) y producción sigue en
# x86_64. Las etapas que ejecutan Node (npm ci, next build, esbuild) corren
# SIEMPRE en la plataforma que compila (`$BUILDPLATFORM`): Node emulado con
# QEMU se cuelga o se cae (medido el 2026-12-07 con QEMU 8.2 y 10.2). En la
# plataforma de destino sólo corren apk y comandos de shell, que la emulación
# sí aguanta. Ver docs/deploy/COMPILAR_DESDE_ORACLE_A1.md.
#
# Desde 2026-12-14 el deploy compila en un Mac SIN Docker:
# scripts/build-image-artifacts.mjs corre los RUN de `bundles`, `build` y
# `deps-target` fuera de Docker (con `/tmp/` y `/out/` en carpetas de trabajo), y
# el servidor arma `prod` (o `dev`) reemplazando esas etapas con
# `--build-context build=… --build-context bundles=…`. Por eso esas etapas no
# pueden depender de nada que no sea su contexto y sus propios RUN.

# ── Dependencias de la plataforma de DESTINO, resueltas sin emular ──
# npm elige los binarios opcionales (sharp, canvas, esbuild, swc) según --cpu y
# --libc, no según la máquina. Va sin scripts de instalación: ninguno compila
# nada (todos los paquetes nativos traen binarios hechos), y los que verifican
# su binario ejecutarían uno de otra arquitectura. esbuild encuentra el suyo en
# tiempo de ejecución.
FROM --platform=$BUILDPLATFORM node:22.24-alpine AS deps-target
ARG TARGETARCH
WORKDIR /app
COPY package*.json ./
RUN --mount=type=cache,id=chome-npm,target=/root/.npm,sharing=locked \
    case "$TARGETARCH" in amd64) cpu=x64 ;; arm64) cpu=arm64 ;; *) echo "TARGETARCH no soportada: $TARGETARCH" >&2; exit 1 ;; esac && \
    npm ci --include=dev --ignore-scripts --os=linux --libc=musl --cpu="$cpu"


# ── Development stage: provides a full dev environment with hot reload ──
# Corre en la plataforma de destino: es la imagen `seed-dev` de deploy:dev. Sus
# dependencias llegan ya resueltas para ella desde `deps-target`.
FROM node:22.24-alpine AS dev

WORKDIR /app

# Install system deps for Playwright (E2E) and native modules
RUN apk add --no-cache python3 make g++ bash

COPY package*.json ./
COPY --from=deps-target /app/node_modules ./node_modules

COPY . .

# The invoice OCR must never download language data during a user request.
# Keep the small fast models installed as direct npm dependencies and place both
# languages in one directory, which is what Tesseract expects for "spa+eng".
RUN mkdir -p /app/tessdata && \
    cp node_modules/@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz /app/tessdata/spa.traineddata.gz && \
    cp node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz /app/tessdata/eng.traineddata.gz

# Expose dev server port
EXPOSE 3001

CMD ["npm", "run", "dev"]


# ── Base de las etapas que ejecutan Node para producción ──
# Nativo: corre en la máquina que compila, sea cual sea el destino. Al final,
# scripts/retarget-native-modules.mjs deja los paquetes nativos del standalone
# en la arquitectura de destino.
#
# De aquí salen dos etapas hermanas, `bundles` y `build`, que BuildKit corre en
# paralelo: los ~30 bundles de esbuild y el armado de los archivos sueltos de
# la imagen ya no esperan a `next build` (medido el 2026-12-10: ~2 min de
# esbuild y ~3,5 min de COPY sueltos, todos en serie detrás del build).
FROM --platform=$BUILDPLATFORM node:22.24-alpine AS build-base

WORKDIR /app

RUN apk add --no-cache python3 make g++ bash

COPY package*.json ./
# Keep the build stage complete even when the Docker daemon inherits
# NODE_ENV=production. Next.js compilation and one-shot script bundling depend
# on development tools such as TypeScript and esbuild.
RUN --mount=type=cache,id=chome-npm,target=/root/.npm,sharing=locked \
    npm ci --include=dev

COPY . .


# ── One-shots y archivos sueltos de la imagen prod ──
# Cada bundle sigue siendo su propio RUN (las pruebas reconstruyen cada uno con
# su comando exacto). Al final, todo lo que `prod` trae además del standalone
# queda en /out con su ruta definitiva y `prod` lo copia con un solo COPY: cada
# COPY suelto costaba ~3,5 s de capa aunque copiara 50 KB.
FROM build-base AS bundles

# Bundle the RBAC synchronizer while its TypeScript sources, path aliases and
# build tools are still available. The slim runtime image receives only this
# portable JavaScript artifact.
RUN ./node_modules/.bin/esbuild scripts/sync-rbac.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --packages=external \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/sync-rbac.mjs

# La regularización de las entregas EPP históricas forma parte del deploy, no
# de una operación manual. Se bundlea porque la imagen slim no incluye `tsx`
# ni las fuentes TypeScript; deja externos sólo los drivers que sí se copian.
RUN ./node_modules/.bin/esbuild scripts/reconcile-epp-delivery-scale.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/reconcile-epp-delivery-scale.mjs

# Mismo motivo que sync-rbac: el catálogo de instrumentos del motor de
# inspecciones se instala cableado a la actividad del PDTP que acredita cada
# uno, y sin ese paso en el deploy las plantillas quedan sin acreditar y la
# inspección se ejecuta sin que el programa anual se entere.
RUN ./node_modules/.bin/esbuild scripts/seed-pdtp-inspection-templates-2026.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/seed-pdtp-inspection-templates.mjs

# El sembrador deja el catálogo en borrador a propósito: habilitar un
# instrumento es un acto de una persona. Este cierra lo que queda —aprobar las
# que faltan, retirar las vigentes que no declaran actividad— por la misma
# puerta que la UI, firmado por quien lo corre. No va en el deploy: se invoca a
# mano con un actor explícito.
# El banner da los globals CJS (`require`, `__dirname`, `__filename`) que espera
# cualquier dependencia CJS que caiga dentro de un bundle ESM: sin ellos el
# script revienta al cargar, antes de ejecutar una línea propia. Se conserva
# como red de seguridad —cuesta una línea— aunque la cadena que lo hizo
# obligatorio (logger -> lib/sentry.ts -> @sentry/nextjs, que arrastraba Next
# entero) ya no existe desde que se removió Sentry.
RUN ./node_modules/.bin/esbuild scripts/approve-pdtp-2026-inspection-templates.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/approve-pdtp-inspection-templates.mjs

# Retira las plantillas habilitadas por quien no correspondía, para que las
# vuelva a firmar el responsable de Prevención. Entra por la capa de servicios y
# arrastra Next, así que el banner acá NO es opcional.
RUN ./node_modules/.bin/esbuild scripts/resign-pdtp-2026-inspection-templates.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/resign-pdtp-inspection-templates.mjs

# El catálogo de Documentación SST (categorías y tipos). Estaba sólo detrás de
# un botón del panel de administración, así que en producción llegó vacío — y
# con él vacío la N°36 y la N°43 no tienen dónde declarar su número.
RUN ./node_modules/.bin/esbuild scripts/apply-sst-document-taxonomy.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/apply-sst-document-taxonomy.mjs

# El plan de emergencia por faena. Sin él la N°84 no tiene dónde declararse y el
# programa anual no se puede activar. ExcelJS usa `require("crypto")` dinámico,
# así que este artefacto debe conservar el formato CommonJS para ejecutarse con
# Node en la imagen slim.
RUN ./node_modules/.bin/esbuild scripts/seed-prevention-emergency-plans.ts \
    --bundle \
    --platform=node \
    --format=cjs \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --outfile=/tmp/seed-emergency-plans.cjs

# Diagnóstico del cableado entre el programa anual y los módulos que lo
# acreditan. Sólo lectura y nunca aborta: corre DESPUÉS de sembrar el catálogo
# para dejar en el log del deploy qué quedó pendiente de aprobar. La compuerta
# real es `assertPdtpFulfillmentCoverage`, al enviar el programa a revisión.
RUN ./node_modules/.bin/esbuild scripts/preflight-pdtp-accreditation-wiring.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/preflight-pdtp-accreditation-wiring.mjs

# Las decisiones de catálogo del programa 2026 (retiros, corresponsables, textos
# y modo de indicador) son datos del programa, no del código: si no corren en el
# deploy quedan esperando que alguien las aplique a mano, que es exactamente lo
# que pasó entre agosto y septiembre de 2026.
RUN ./node_modules/.bin/esbuild scripts/apply-pdtp-2026-catalog-decisions.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/apply-pdtp-catalog-decisions.mjs

# Qué faenas operan el programa 2026 y qué actividades no les aplican dentro de
# las que sí lo operan. Sin este paso `pdtp_program_worksites` llega vacío a
# producción y la regla del motor ("sin membresía declarada, todas las faenas
# activas") deja las 81 actividades exigibles también en Oficina Central.
RUN ./node_modules/.bin/esbuild scripts/apply-pdtp-2026-worksite-scope.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/apply-pdtp-worksite-scope.mjs

# Los cursos, los planes y las campañas declaran qué actividad del PDTP acredita
# cada uno. Sin ese dato el conector existe y no hace nada: la sesión se cierra y
# el programa anual no se entera.
RUN ./node_modules/.bin/esbuild scripts/apply-pdtp-2026-program-data.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/apply-pdtp-program-data.mjs

# La clasificación por mecanismo (enganche / constancia / compuesta) dice qué
# actividad espera un evento de otro módulo y qué actividad se marca a mano. El
# submódulo Constancias filtra por esa columna, así que sin este paso llegaría
# vacío a producción. Se aplicó a mano en dev en septiembre de 2026 y nunca en
# producción: acá deja de depender de que alguien se acuerde.
RUN ./node_modules/.bin/esbuild scripts/apply-pdtp-2026-mechanisms.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/apply-pdtp-mechanisms.mjs

# Los 8 objetivos del programa 2026 (RE-36) y su asignación a las actividades
# por número de catálogo legado. Corre antes de firmar el programa, para que
# los objetivos entren en la huella firmada desde la primera versión.
RUN ./node_modules/.bin/esbuild scripts/apply-pdtp-2026-objectives.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/apply-pdtp-objectives.mjs

# El SLA y la evidencia mínima de las actividades a demanda del programa: sin
# esto no se puede ni enviar el programa a revisión
# (`pdtpSubmitReviewBlockers`). Va después de las decisiones de catálogo (que
# deciden qué actividades siguen vivas) y de la clasificación por mecanismo.
RUN ./node_modules/.bin/esbuild scripts/apply-pdtp-2026-demand-slas.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/apply-pdtp-demand-slas.mjs

# La carpeta de requisitos legales de la N°19: qué documentos debe tener
# vigentes cada faena. Va después de la taxonomía documental, que siembra los
# tipos que la carpeta exige.
RUN ./node_modules/.bin/esbuild scripts/apply-pdtp-2026-legal-folder.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/apply-pdtp-legal-folder.mjs

# Reprocesa los eventos de cumplimiento que quedaron `pending`/`error` en
# `pdtp_fulfillment_events` — un hecho ocurrido con el programa todavía en
# borrador, o un mapeo que se acaba de corregir. Idempotente: no duplica lo ya
# acreditado. Va al final de los pasos del PDTP, cuando el resto del dato ya
# quedó declarado.
RUN ./node_modules/.bin/esbuild scripts/reconcile-pdtp-fulfillment-events.ts \
    --bundle \
    --platform=node \
    --format=cjs \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --outfile=/tmp/reconcile-pdtp-fulfillment-events.cjs

# PRV-01/PRV-03 (auditoría de production readiness 2026-09-28): devuelve a
# revisión las aprobaciones automáticas cuya evidencia no se puede verificar y
# las de semanas futuras. A diferencia de B01, sí corre en cada deploy
# (PDTP_UNVERIFIED_DEPLOY_MODE): es idempotente y no toca meses cerrados.
RUN ./node_modules/.bin/esbuild scripts/report-pdtp-unverified-auto-approvals.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/apply-pdtp-unverified-approvals.mjs

# PREV-B01-BACKFILL: corrige las aprobaciones que la revocación anterior al fix
# de B01 dejó vivas. Por defecto sólo reporta; aplicar exige `--apply --actor`
# por override explícito y el deploy nunca lo corre.
RUN ./node_modules/.bin/esbuild scripts/revert-pdtp-revoked-approvals.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/revert-pdtp-revoked-approvals.mjs

# Mismo motivo que sync-rbac: los one-shots de conciliación OC-factura viven en
# TypeScript con alias `@/`, y la imagen de producción no lleva ni `tsx` ni el
# source. Se bundlean acá y se corren con `node` desde `docker-compose.yml`.
# Externos sólo los drivers que la imagen copia, no `--packages=external`: desde
# que la conciliación reparte las líneas con el parser de DTE, el backfill
# necesita `fast-xml-parser`, que la imagen standalone no trae (el deploy del
# 2026-10-29 cayó acá; lo vigila `dockerfile-script-bundles.test.ts`).
RUN ./node_modules/.bin/esbuild \
    scripts/preflight-purchase-invoice-reconciliation.ts \
    scripts/backfill-purchase-invoice-reconciliation.ts \
    scripts/rollback-purchase-invoice-reconciliation-statuses.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outdir=/tmp/invoice-reconciliation \
    --out-extension:.js=.mjs

# Mismo motivo: el backfill de `referenced_order_codes` relee el XML cacheado de
# los DTE sincronizados antes de que existiera la columna. Sin este paso en el
# deploy, la señal "el proveedor cita esta OC" sólo existiría para los
# documentos que lleguen después, o sea para ninguno de los que ya están.
#
# Acá NO se usa `--packages=external` como en los one-shot de arriba: la imagen
# de producción es un build standalone de Next y su `node_modules` sólo trae lo
# que el tracer vio más lo que se copia explícitamente abajo — `drizzle-orm` y
# `postgres`. `fast-xml-parser`, que este script necesita para leer el XML, NO
# está: Next lo inlinea en sus chunks de servidor y nunca queda como paquete
# resoluble. Dejarlo externo produce un ERR_MODULE_NOT_FOUND al arrancar, así
# que se externalizan sólo los dos paquetes que sí existen en la imagen y todo
# lo demás se empaqueta.
RUN ./node_modules/.bin/esbuild scripts/backfill-dte-order-refs.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/backfill-dte-order-refs.mjs

# Relectura de `referenced_order_codes` para las filas que ya se examinaron con
# el normalizador anterior (el que descartaba los correlativos de 2 dígitos).
# Complementa al backfill de arriba, que sólo mira filas en NULL.
RUN ./node_modules/.bin/esbuild scripts/reparse-dte-order-refs.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/reparse-dte-order-refs.mjs

# Migración de documentos SST del filesystem local a Cloudreve (WebDAV).
# Corre a demanda (nunca en el deploy): el operador la ejecuta explícitamente
# después de verificar la instancia Cloudreve. Externaliza sólo lo que la
# imagen standalone resuelve (drizzle-orm + postgres); el resto se empaqueta.
RUN ./node_modules/.bin/esbuild scripts/migrate-sst-to-cloudreve.ts \
    --bundle \
    --platform=node \
    --format=cjs \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --outfile=/tmp/migrate-sst-to-cloudreve.cjs

# Descarga del espacio SST desde el backend activo para el backup. No toca la
# BD: externaliza sólo postgres por consistencia con el resto (aunque no lo use)
# y empaqueta el resto para que la imagen standalone lo resuelva.
RUN ./node_modules/.bin/esbuild scripts/download-sst-documents.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/download-sst-documents.mjs

# Subida/descarga del snapshot de respaldo a Cloudreve (WebDAV). Leen las
# credenciales con `readCloudreveConfig()` —que consulta `system_settings`
# (drizzle) y descifra con el keyring DTE—, así que externalizan lo que la
# imagen standalone ya resuelve (drizzle-orm + postgres) y empaquetan el resto.
RUN ./node_modules/.bin/esbuild scripts/upload-backup-cloudreve.ts \
    --bundle \
    --platform=node \
    --format=cjs \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --outfile=/tmp/upload-backup-cloudreve.cjs
RUN ./node_modules/.bin/esbuild scripts/download-backup-cloudreve.ts \
    --bundle \
    --platform=node \
    --format=cjs \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --outfile=/tmp/download-backup-cloudreve.cjs

# Mismo motivo, para los one-shot de combustible. El backfill de lecturas de
# medidor reconstruye la serie de odómetro desde el detalle que ya está guardado
# en `raw_row`, y el sync del catálogo de reglas deja disponibles las reglas
# nuevas sin esperar la ventana del cron. Se externalizan sólo `drizzle-orm` y
# `postgres` —los dos paquetes que la imagen standalone sí resuelve— y todo lo
# demás (incluido `exceljs`, del que cuelgan los helpers de parseo) se empaqueta.
#
# `backfill-fuel-equipment-loads` proyecta a la serie canónica del control de
# combustible las cargas que aún no la tienen. Corre en el servicio `migrate`:
# en `npm run db:migrate` solo cubría el camino local.
#
# `backfill-mant-milestones` fija el hito de las preventivas de Mantención que
# ya existen (UI-PAN-6: la pendiente se hace siempre). También corre en el
# servicio `migrate`, con `--apply`, justo después de la migración 0407; sin esa
# bandera sólo ensaya (no escribe). ExcelJS es CommonJS y necesita `require`,
# `__filename` y `__dirname` disponibles incluso dentro del bundle ESM.
RUN ./node_modules/.bin/esbuild \
    scripts/backfill-fuel-meter-readings.ts \
    scripts/seed-fuel-anomaly-rules.ts \
    scripts/backfill-fuel-equipment-loads.ts \
    scripts/backfill-mant-milestones.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outdir=/tmp/fuel \
    --out-extension:.js=.mjs

# El preflight de integraciones de combustible sólo habla `postgres` y es de
# sólo lectura (`sql.begin("read only", ...)`): corre ANTES de migrar para dejar
# en el log del deploy cuánto detalle hay por rescatar y cuántas lecturas
# regresivas trae el histórico.
RUN ./node_modules/.bin/esbuild scripts/preflight-fuel-integrations.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/preflight-fuel-integrations.mjs

# Normalización de SKUs activos de EPP y servicios a formato secuencial
# (EPP-NNN, SRV-NNN), preservando los SKU de productos fuera del conjunto.
# Corre en deploy una sola vez: es idempotente (si ya está normalizado, no cambia nada).
RUN ./node_modules/.bin/esbuild scripts/normalize-epp-skus.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/normalize-epp-skus.mjs

# Recalcula el estado derivado de las solicitudes cuya regla de cierre cambió
# después de que sus ítems llegaran a estado terminal. El rollup solo corre en
# cada transición de ítem, así que sin esto una solicitud recibida bajo la regla
# vieja se queda con el estado viejo para siempre.
RUN ./node_modules/.bin/esbuild scripts/reconcile-request-status.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/reconcile-request-status.mjs

# Deja `size_catalog` al día con la semilla del código. Es prerrequisito de los
# dos pasos que siguen: el backfill de ropa exige `size_family = 'ropa'`, y esa
# familia sale de esta tabla. Estaba cableado sólo en `npm run db:migrate`, que
# es el camino local — producción migra por el servicio `migrate`, así que la
# tabla nunca se sincronizaba en el servidor.
RUN ./node_modules/.bin/esbuild scripts/seed-size-catalog.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/seed-size-catalog.mjs

# Carga inicial del módulo de mantención de equipos. NO corre en el deploy:
# escribe sobre la flota compartida (`fuel_vehicles`) y debe ejecutarse a mano,
# con respaldo previo y revisión de jefatura. Se bundlea porque la imagen slim
# no lleva `tsx` ni las fuentes TypeScript.
RUN ./node_modules/.bin/esbuild scripts/seed-mantencion.ts \
    --bundle \
    --platform=node \
    --format=cjs \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --outfile=/tmp/seed-mantencion.cjs
# One-shot de correcciones de datos de mantención (2026-10-31): descripción de
# las pautas sembradas y, cuando jefatura las apruebe, las correcciones P3 de
# equipos. Dry-run por defecto; `--apply` explícito.
RUN ./node_modules/.bin/esbuild scripts/apply-mantencion-correcciones-2026-10-31.ts \
    --bundle \
    --platform=node \
    --format=cjs \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --outfile=/tmp/apply-mantencion-correcciones.cjs

# Materializa las casillas del programa preventivo de las faenas ya existentes.
# Las migraciones 0314/0316 crearon esas tablas vacías y sólo el alta de faena
# las llena, así que sin este paso el servidor arranca con las pantallas de
# emergencias, CGRD y alcotest en blanco. Idempotente: reejecutar crea cero.
RUN ./node_modules/.bin/esbuild scripts/ensure-prevention-program-slots.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/ensure-prevention-program-slots.mjs

# Backfillea las 12 sesiones ordinarias mensuales del CPHS (Task 10) en los
# programas del comité que ya estaban `active` antes de la migración 0322.
# Mismo incidente que el paso anterior, con otra tabla: `activateProgram` no
# puede volver a correr sobre un programa que ya salió de `draft`, así que sin
# esto un comité con programa aprobado antes de este deploy se queda sin sus
# 12 filas de sesión para siempre. Idempotente: reejecutar crea cero.
RUN ./node_modules/.bin/esbuild scripts/backfill-cphs-mandatory-sessions.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/backfill-cphs-mandatory-sessions.mjs

# Cifra las declaraciones RE-20 que quedaron en claro antes de la migración
# 0352. Mientras quede una, el acceso reservado del RE-20 se mantiene cerrado
# en ese incidente. Con cero pendientes termina sin exigir la clave.
RUN ./node_modules/.bin/esbuild scripts/backfill-re20-statements.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/backfill-re20-statements.mjs

# Da de baja las variantes que son la misma talla física escrita de dos formas
# (`N41` junto a `T41`, `L` junto a `T/L`) o duplicadas de plano. Desactiva con
# `is_active = false`, nunca borra, y sólo toca variantes sin stock ni
# historial: las que participaron de una operación se informan y se saltan.
RUN ./node_modules/.bin/esbuild scripts/reconcile-epp-duplicate-sizes.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/reconcile-epp-duplicate-sizes.mjs

# Completa S/M/L/XL/2XL/3XL —el rango que el negocio realmente compra— en toda
# familia EPP que **declare** `size_family = 'ropa'`. El importador XLSX y la
# creación manual sólo dejan la fila que trae la planilla o la que alguien
# tipeó, no el rango completo. Corre en deploy, después de normalizar SKUs,
# para que los SKU nuevos nazcan ya en la numeración secuencial vigente.
# Idempotente: familias completas o de otra familia de tallas no se tocan.
RUN ./node_modules/.bin/esbuild scripts/backfill-epp-clothing-sizes.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/backfill-epp-clothing-sizes.mjs

# Completa 38..46 en todo calzado y S..3XL en toda ropa/pantalón para que
# Solicitudes ofrezca esas tallas, y da de baja las variantes sin talla y sin
# uso que rompían el selector. No corre en el deploy: crea variantes con SKU
# propio en un catálogo que no declara `size_family`, así que se revisa el
# dry-run antes de aplicar.
# El banner no es opcional: el vocabulario de tipos EPP vive en
# `epp-import.types.ts`, que importa exceljs (CJS, hace `require("crypto")`), y
# sin `require` el bundle revienta al cargar.
RUN ./node_modules/.bin/esbuild scripts/backfill-epp-size-ranges.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/backfill-epp-size-ranges.mjs

# Deja `Logo: Con logo` en las prendas EPP y en sus solicitudes aún sin OC
# (docs/superpowers/specs/2026-10-15-epp-con-logo-design.md). Corre en cada
# deploy y es idempotente. Mismo banner que el de tallas por si algo del árbol
# de imports arrastra un módulo CJS.
RUN ./node_modules/.bin/esbuild scripts/backfill-epp-logo.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:drizzle-orm \
    --external:drizzle-orm/* \
    --external:postgres \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/backfill-epp-logo.mjs

# Servicio de Peajes (etapa `peajes`, más abajo): el worker que consulta los
# portales de las concesionarias. Sólo quedan afuera los navegadores, que esa
# etapa instala desde services/peajes/package.json.
RUN ./node_modules/.bin/esbuild scripts/peajes-worker.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --external:patchright \
    --external:camoufox \
    --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __f}from"url";import{dirname as __d}from"path";const require=__cr(import.meta.url);const __filename=__f(import.meta.url);const __dirname=__d(__filename);' \
    --outfile=/tmp/peajes-worker.mjs

# Todo lo que la etapa `peajes` copia. Viaja en /out como lo demás: el servidor
# arma las dos imágenes con la misma carpeta.
RUN mkdir -p /out/peajes/captcha && \
    cp -a /tmp/peajes-worker.mjs /out/peajes/worker.mjs && \
    cp -a lib/fleet/tolls/portales/captcha/transcribir_captcha.py lib/fleet/tolls/portales/captcha/vision.py /out/peajes/captcha/ && \
    cp -a scripts/install-onway-vision-model.mjs services/peajes/package.json services/peajes/package-lock.json services/peajes/requirements.txt services/peajes/instalar_voz.py services/peajes/entrypoint.sh /out/peajes/

# Tesseract launches a child Node worker. Its runtime-only image decoders and
# fetch helpers are not statically visible to Next's file tracer, so copy the
# worker's dependency closure explicitly into the standalone image.
# onnxruntime-*: clasificador del CAPTCHA de OnWay. Se importa dinámicamente
# (junto a `sharp`) sólo cuando Auth0 pide el desafío, así que el trazado de Next
# no lo ve y sin esto el solver caería siempre en `ONWAY_CAPTCHA_UNAVAILABLE`.
# Corre en WASM: `onnxruntime-node` no sirve aquí, publica binarios glibc y esta
# imagen es musl.
# drizzle-orm y postgres: el tracer de Next sólo copia lo que ve importado y
# puede omitir `drizzle-orm/postgres-js/migrator`, que usa sólo migrate.mjs. Se
# superponen los paquetes completos para que el migrador siempre resuelva.
RUN mkdir -p /out/node_modules && cp -a \
    node_modules/bmp-js \
    node_modules/is-electron \
    node_modules/is-url \
    node_modules/node-fetch \
    node_modules/regenerator-runtime \
    node_modules/wasm-feature-detect \
    node_modules/zlibjs \
    node_modules/whatwg-url \
    node_modules/tr46 \
    node_modules/webidl-conversions \
    node_modules/onnxruntime-web \
    node_modules/onnxruntime-common \
    node_modules/drizzle-orm \
    node_modules/postgres \
    /out/node_modules/

# El resto de los archivos sueltos, con su ruta final bajo /out:
# - tessdata: el OCR de facturas nunca descarga idiomas en una petición (lo
#   mismo que en `dev`).
# - migraciones, semillas y el migrador standalone (scripts/migrate.mjs usa sólo
#   dependencias de runtime).
# - cron-runner.mjs: el servicio cron usa este runner HTTP acotado en vez de un
#   wget en línea. Next standalone no traza scripts que sólo invoca Compose.
# - instaladores de modelos (OnWay y lector de letra manuscrita).
# - scripts de respaldo (orquestador, verificación, storage, scheduler),
#   ejecutables.
# - los bundles de arriba. Un bundle que falte hace fallar el `cp` y el build:
#   nunca llega a producción una imagen a la que le falte un paso del deploy.
RUN mkdir -p /out/tessdata /out/db /out/scripts && \
    cp node_modules/@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz /out/tessdata/spa.traineddata.gz && \
    cp node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz /out/tessdata/eng.traineddata.gz && \
    cp -a public /out/public && \
    cp -a db/migrations db/seed /out/db/ && \
    chmod 755 /out/public /out/db/migrations /out/db/seed && \
    cp -a \
    scripts/install-onway-vision-model.mjs \
    scripts/install-paper-reader-model.mjs \
    scripts/migrate.mjs \
    scripts/migration-preflight.mjs \
    scripts/cron-runner.mjs \
    scripts/backup-orchestrator.sh \
    scripts/backup-pg.sh \
    scripts/backup-verify.sh \
    scripts/backup-storage.sh \
    scripts/restore-all.sh \
    scripts/catastrophic-restore.sh \
    scripts/backup-scheduler.sh \
    /tmp/sync-rbac.mjs \
    /tmp/reconcile-epp-delivery-scale.mjs \
    /tmp/seed-pdtp-inspection-templates.mjs \
    /tmp/apply-sst-document-taxonomy.mjs \
    /tmp/seed-emergency-plans.cjs \
    /tmp/preflight-pdtp-accreditation-wiring.mjs \
    /tmp/approve-pdtp-inspection-templates.mjs \
    /tmp/resign-pdtp-inspection-templates.mjs \
    /tmp/apply-pdtp-catalog-decisions.mjs \
    /tmp/apply-pdtp-worksite-scope.mjs \
    /tmp/apply-pdtp-program-data.mjs \
    /tmp/apply-pdtp-mechanisms.mjs \
    /tmp/apply-pdtp-objectives.mjs \
    /tmp/apply-pdtp-demand-slas.mjs \
    /tmp/apply-pdtp-legal-folder.mjs \
    /tmp/reconcile-pdtp-fulfillment-events.cjs \
    /tmp/revert-pdtp-revoked-approvals.mjs \
    /tmp/apply-pdtp-unverified-approvals.mjs \
    /tmp/invoice-reconciliation/preflight-purchase-invoice-reconciliation.mjs \
    /tmp/invoice-reconciliation/backfill-purchase-invoice-reconciliation.mjs \
    /tmp/invoice-reconciliation/rollback-purchase-invoice-reconciliation-statuses.mjs \
    /tmp/backfill-dte-order-refs.mjs \
    /tmp/reparse-dte-order-refs.mjs \
    /tmp/migrate-sst-to-cloudreve.cjs \
    /tmp/download-sst-documents.mjs \
    /tmp/upload-backup-cloudreve.cjs \
    /tmp/download-backup-cloudreve.cjs \
    /tmp/fuel/backfill-fuel-meter-readings.mjs \
    /tmp/fuel/seed-fuel-anomaly-rules.mjs \
    /tmp/fuel/backfill-fuel-equipment-loads.mjs \
    /tmp/fuel/backfill-mant-milestones.mjs \
    /tmp/preflight-fuel-integrations.mjs \
    /tmp/normalize-epp-skus.mjs \
    /tmp/reconcile-request-status.mjs \
    /tmp/seed-size-catalog.mjs \
    /tmp/seed-mantencion.cjs \
    /tmp/apply-mantencion-correcciones.cjs \
    /tmp/ensure-prevention-program-slots.mjs \
    /tmp/backfill-cphs-mandatory-sessions.mjs \
    /tmp/backfill-re20-statements.mjs \
    /tmp/reconcile-epp-duplicate-sizes.mjs \
    /tmp/backfill-epp-clothing-sizes.mjs \
    /tmp/backfill-epp-size-ranges.mjs \
    /tmp/backfill-epp-logo.mjs \
    /out/scripts/ && \
    chmod +x /out/scripts/backup-*.sh /out/scripts/restore-all.sh /out/scripts/catastrophic-restore.sh


# ── Production build helper: sólo `next build` ──
FROM build-base AS build

# DATABASE_URL must be set for db/index.ts module evaluation during
# `next build` page-data collection.  The build never opens a real
# connection (all routes using @/db are force-dynamic), so a placeholder
# URL is safe here.  The real DATABASE_URL is injected at runtime only.
# `scripts/deploy-prod.sh` corre `npm run typecheck` antes de invocar el build y
# pasa este ARG en 1, así que repetir `tsc` dentro de la imagen sólo agregaría
# ~1 GB al pico de memoria y ~32 s. Por defecto viene vacío: un `docker build`
# a mano sigue verificando tipos, como antes.
ARG BODEGA_BUILD_SKIP_TYPECHECK=
# El estilo del mapa GPS se inlinea en el bundle cliente durante el build, así
# que tiene que llegar aquí y no en runtime (lo pasa deploy-prod.sh). La URL es
# pública; sólo usar claves públicas restringidas por dominio.
ARG NEXT_PUBLIC_MAP_STYLE_URL=
# Sha corto del commit que se despliega (lo pasa deploy-prod.sh). next.config.ts
# lo incrusta como versión del build en el servidor y en las apps del teléfono
# (`lib/build-info.ts`). Va justo antes del build para no invalidar la caché de
# las capas anteriores en cada commit.
ARG BODEGA_BUILD_SHA=
# Dentro de BuildKit el guardián de recursos no aporta: su lock vive en el
# contenedor y ya lo tomó deploy-prod.sh afuera. Lo único que dejaba eran
# `cpus: 3` y `nice 10`, pensados para una máquina compartida con producción.
# El heap ya lo fija NODE_OPTIONS; los workers de page data van en 8.
RUN --mount=type=cache,id=chome-next,target=/app/.next/cache,sharing=locked \
    BODEGA_RESOURCE_GUARD=0 \
    BODEGA_BUILD_WORKERS=8 \
    NODE_OPTIONS=--max-old-space-size=8192 \
    BODEGA_BUILD_SKIP_TYPECHECK="$BODEGA_BUILD_SKIP_TYPECHECK" \
    BODEGA_BUILD_SHA="$BODEGA_BUILD_SHA" \
    BODEGA_BUILD_TIME="$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
    NEXT_PUBLIC_MAP_STYLE_URL="$NEXT_PUBLIC_MAP_STYLE_URL" \
    DATABASE_URL=postgres://build:build@localhost:5432/build npm run build

# Los paquetes nativos que el tracer de Next copió al standalone (sharp, canvas)
# son los de la máquina que compila. Si el destino es otra arquitectura, se
# cambian por los suyos, con la versión y el hash del lockfile. La etapa falla
# si queda cualquier binario de otra arquitectura.
ARG TARGETARCH
RUN --mount=type=cache,id=chome-npm,target=/root/.npm,sharing=locked \
    node scripts/retarget-native-modules.mjs --root .next/standalone --target-arch "$TARGETARCH"


# ── Servicio de Peajes: consulta los portales de las concesionarias ──
# Imagen aparte de `prod` porque necesita glibc (Chrome, Firefox y onnxruntime no
# publican binarios musl), Python y ~2,5 GB que la aplicación no usa. Va antes de
# `prod` para que un `docker build` sin --target siga armando la aplicación.
# Sólo x86_64: Google no publica Chrome para Linux arm64.
#
# Lo caro (sistema, Python, navegadores) queda en capas que sólo cambian con
# services/peajes/; un deploy normal rehace la copia del worker y la comprobación.
FROM node:22.24-trixie-slim AS peajes

RUN apt-get update && \
    apt-get install -y --no-install-recommends ca-certificates curl ffmpeg openssh-client python3 python3-venv xauth xvfb && \
    rm -rf /var/lib/apt/lists/*

# Salidas de respaldo: `ssh` abre el túnel y cloudflared llega a los equipos que no
# publican su puerto SSH. La suma es la del archivo publicado en GitHub.
RUN curl -fsSL -o /usr/local/bin/cloudflared https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-linux-amd64 && \
    echo "758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2  /usr/local/bin/cloudflared" | sha256sum -c - && \
    chmod 755 /usr/local/bin/cloudflared

WORKDIR /srv/peajes

COPY --from=bundles /out/peajes/requirements.txt ./
RUN python3 -m venv /opt/captcha && \
    /opt/captcha/bin/pip install --no-cache-dir --only-binary :all: --require-hashes -r requirements.txt

# Chrome estable desde el repositorio de Google (Patchright lo maneja) y el Firefox
# de Camoufox en la versión exacta que fija su paquete. `install-deps` trae las
# bibliotecas y fuentes que piden los dos.
ENV XDG_CACHE_HOME=/opt/navegadores
COPY --from=bundles /out/peajes/package.json /out/peajes/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && \
    npx patchright install-deps firefox && \
    npx patchright install chrome && \
    npx camoufox fetch && \
    chown -R node:node /opt/navegadores && \
    rm -rf /var/lib/apt/lists/* /root/.npm

COPY --from=bundles /out/peajes/ ./

# El volumen toma el dueño de esta carpeta al nacer. Guarda sesiones de portales.
RUN mkdir -p /data/peajes && chown node:node /data/peajes && chmod 700 /data/peajes

ENV NODE_ENV=production \
    PEAJES_DATA_DIR=/data/peajes \
    CAPTCHA_DIR=/srv/peajes/captcha \
    CAPTCHA_PYTHON=/opt/captcha/bin/python \
    CAPTCHA_WHISPER_MODEL=/data/peajes/modelos/whisper-large-v3-turbo \
    CAPTCHA_VISION_MODELO=/data/peajes/modelos/recaptcha_cls.onnx \
    ONWAY_VISION_MODEL_PATH=/data/peajes/modelos/recaptcha_cls.onnx

USER node

# Abre los dos navegadores con las opciones reales y carga el Python de los
# resolvers: si algo falta, la imagen no se arma y sigue corriendo la anterior.
RUN DATABASE_URL=postgres://sin-base@127.0.0.1/ninguna PEAJES_DATA_DIR=/tmp/comprobacion \
    xvfb-run -a node worker.mjs --comprobar && rm -rf /tmp/comprobacion

ENTRYPOINT ["./entrypoint.sh"]


# ── Production stage: standalone build, minimal runtime ──
FROM node:22.24-alpine AS prod

# DO-02 (security audit): tools needed for HEALTHCHECK wget probe.
RUN apk add --no-cache wget

WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV INVOICE_OCR_TESSDATA_PATH=/app/tessdata

RUN addgroup -g 1001 -S nodejs && \
    adduser -S nextjs -u 1001

# Runtime deps: libc6-compat for sharp/native modules; chromium + fonts for
# the server-side PDF route (app/(print)/sst/[id]/print/pdf/route.ts).
# PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH tells playwright-core to use the
# system Chromium rather than its own downloaded browser.
# gnupg: backup-orchestrator.sh cifra el snapshot con gpg cuando
# BACKUP_ENCRYPTION_PASSPHRASE está definida, y aborta si gpg no existe. Sin el
# paquete, definir la passphrase dejaba de producir respaldos del todo.
# postgresql17-client: con versión a propósito. `postgresql-client` instala la
# más nueva que traiga Alpine (la 19 en 3.25), y así un cambio de imagen de Node
# cambiaría también el pg_dump de los respaldos, contra una base que es la 16.
RUN apk add --no-cache \
    libc6-compat \
    chromium \
    nss \
    freetype \
    harfbuzz \
    ca-certificates \
    ttf-freefont \
    postgresql17-client \
    coreutils \
    bash \
    rclone \
    jq \
    gnupg

ENV PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium-browser
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

# Copy standalone output from the stage that actually runs `next build`, y
# encima todo lo que armó `bundles` en /out (paquetes extra, migraciones,
# scripts, tessdata, public). El orden importa: /out/node_modules se superpone
# al node_modules del standalone.
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=bundles /out/ ./


# Ensure storage + the Next.js ISR/prerender cache dirs exist and are writable.
# The standalone output copies .next/static but not a cache dir; at runtime the
# `nextjs` user writes the incremental cache to /app/.next/cache, which would
# fail with EACCES if the dir is missing or root-owned.
# /data/storage is the docker-compose volume mountpoint (STORAGE_PATH); it must be
# pre-created and owned by nextjs so that a freshly created named volume inherits
# UID/GID 1001 (Docker copies the mountpoint's ownership into an empty volume).
# Otherwise the volume defaults to root and `mkdir /data/storage/<repuestos|...>`
# at runtime fails with EACCES.
# /data/backups (BACKUP_DIR) es el mismo caso para el volumen bodega-backups: sin
# precrearlo, el orquestador de respaldos no puede crear ni un snapshot.
# /data/onway-profile y /data/onway-models: idéntico, y sin esto el solver de
# captchas fallaba con EACCES al escribir el modelo y la sesión de Auth0
# (medido en producción el 2026-11-25: `open ...recaptcha_cls.onnx.parcial`).
# /models: el volumen bodega-paper-reader-models del lector de letra manuscrita.
# Mismo caso: sin el directorio en la imagen el volumen nace de root y el
# instalador (que corre como nextjs) muere con EACCES al abrir el `.parcial`
# (medido en el deploy del 2026-12-11). Un volumen ya creado pero vacío también
# toma este dueño al montarse.
# /app/.gnupg: backup-scheduler corre con HOME=/app (de root) y gpg aborta si no
# puede crear su homedir —"can't create directory '/app/.gnupg'"—, así que el
# snapshot cifrado fallaba aun con gnupg instalado.
RUN mkdir -p /app/storage /app/.next/cache /data/storage /data/backups /data/onway-profile /data/onway-models /models /app/backups /app/.gnupg && \
    chown nextjs:nodejs /app/storage /data/storage /data/backups /data/onway-profile /data/onway-models /models /app/backups /app/.gnupg && \
    chmod 700 /app/.gnupg /data/onway-profile && \
    chown -R nextjs:nodejs /app/.next/cache

# Red final: la etapa `build` corre en la máquina que compila (o, desde un Mac,
# fuera de Docker y llega por `--build-context`), así que un binario nativo
# podría llegar de otra arquitectura por cualquier COPY. Ningún `.node` ni `.so`
# ELF de /app puede ser de una máquina distinta a la de esta imagen, y un
# `.node` que ni siquiera es ELF (el Mach-O de macOS) o un `.dylib` tampoco
# corre aquí. Sólo shell: aquí no se ejecuta Node (ver la cabecera del archivo).
RUN case "$(uname -m)" in x86_64) want=3e00 ;; aarch64) want=b700 ;; *) echo "arquitectura sin verificar: $(uname -m)" >&2; exit 1 ;; esac && \
    bad="$(find /app -type f \( -name '*.node' -o -name '*.so' -o -name '*.so.*' -o -name '*.dylib' \) | while read -r f; do \
      case "$f" in *.dylib) echo "$f"; continue ;; esac; \
      if [ "$(od -An -N4 -tx1 "$f" | tr -d ' \n')" != 7f454c46 ]; then case "$f" in *.node) echo "$f" ;; esac; continue; fi; \
      [ "$(od -An -j18 -N2 -tx1 "$f" | tr -d ' \n')" = "$want" ] || echo "$f"; \
    done)" && \
    if [ -n "$bad" ]; then echo "binarios de otra arquitectura en la imagen:" >&2; echo "$bad" >&2; exit 1; fi

USER nextjs

EXPOSE 3000

# Audit DO-02: healthcheck against /api/health (also pings the DB).
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null 2>&1 || exit 1

CMD ["node", "server.js"]
