# Desarrollar y compilar desde una Ampere A1 de Oracle

Desde diciembre de 2026 el desarrollo y la compilación de la imagen pasan a una
instancia Ampere A1 de Oracle Cloud. **Producción no se mueve**: sigue en
SERVIDOR-CHOME (`/srv/plataforma`), y el entorno de pruebas también
(`/srv/plataforma-dev`).

El camino de despliegue es el mismo de siempre: `npm run deploy:prod` (o
`deploy:dev`) compila la imagen en la máquina donde se ejecuta y la envía al
servidor por SSH. El `.env` de producción, la base y los respaldos nunca salen
del servidor.

## Cómo está armado

| Equipo | Para qué | Cómo se entra |
| --- | --- | --- |
| SERVIDOR-CHOME (x86_64, red local) | producción y entorno de pruebas | desde fuera, sólo por el túnel de Cloudflare `ssh.portalchome.cl` (no publica el puerto 22) |
| Oracle A1 (arm64, IP pública) | desarrollo y compilación | SSH directo a la IP, usuario `ubuntu` |

La instancia de Oracle también aloja otros servicios (Caddy en 80/443 y la app
de hidromont). Una compilación ocupa sus 4 núcleos; mientras dura, esos
servicios responden más lento.

## Lo que cambia con ARM

La A1 es **arm64** y el servidor es **x86_64**. El script le pregunta al
servidor su arquitectura (`uname -m`) y pide la imagen para ella con
`--platform linux/amd64`. `BUILD_PLATFORM` la fija a mano si hiciera falta.

**Node nunca corre emulado.** Emular Node con QEMU no sirve. El 2026-12-07,
con el QEMU 8.2 de Ubuntu, un simple `node -e` quedó colgado dos horas; con el
10.2, `next build` murió por segfault. Por eso el Dockerfile reparte el
trabajo así:

| Etapa | Plataforma | Qué hace |
| --- | --- | --- |
| `build` | la que compila (`$BUILDPLATFORM`) | `npm ci`, `next build`, los bundles de esbuild. Al final, `scripts/retarget-native-modules.mjs` cambia los paquetes nativos del standalone (sharp y canvas) por los de la arquitectura de destino, con la versión y el hash del lockfile |
| `deps-target` | la que compila | `npm ci --cpu/--libc` del destino, sin scripts: las dependencias de `dev` ya resueltas para x86 |
| `prod` | destino | sólo `apk add`, `chmod`, `mkdir` y copias; cierra con un chequeo de que ningún `.node`/`.so` sea de otra arquitectura |
| `dev` (imagen `seed-dev`) | destino | `apk add` y copias |

QEMU sigue haciendo falta, pero sólo para esos `apk add` y comandos de shell,
que aguanta bien. Una prueba (`deploy-workflow.test.ts`) impide volver a
ejecutar Node en `dev` o `prod`.

**Medido el 2026-12-07** en la A1 (4 núcleos), la imagen de prod se compiló en
**11 min 32 s**: `next build` tomó 8 min 45 s y `npm ci`, 52 s. Se probó en
SERVIDOR-CHOME contra una base desechable junto a la imagen de prod vigente, y
las dos dieron lo mismo: 414 migraciones, `sync-rbac`, sharp y canvas en x64,
Chromium 136, `/api/health` ok y `/login` 200. También traen los mismos 158
paquetes.

Tres chequeos cortan antes de que algo llegue mal a producción:

- Si el builder no puede compilar para la plataforma del servidor, el deploy
  se detiene antes de sincronizar el compose y antes del `pg_dump`.
- Si queda un binario nativo de otra arquitectura, la compilación falla.
- Si la imagen construida no es de la arquitectura del servidor, no se envía.

## Qué tiene la instancia

- Docker con buildx y compose; `ubuntu` está en el grupo `docker`.
- QEMU 10.2.3 de `tonistiigi/binfmt` para emular x86, registrado en cada
  arranque por el servicio `binfmt-amd64`; lo usan sólo los `apk add` y los
  comandos de shell de las etapas de destino.
  `docker run --rm --platform linux/amd64 alpine uname -m` responde `x86_64`.
  El QEMU 8.2 de Ubuntu 24.04 (`qemu-user-static`) también alcanza para eso,
  pero con él hasta un `node -e` se cuelga, así que no se usa.
- `cloudflared` (arm64), para llegar al servidor por el túnel.
- El builder persistente `chome-prod` (`docker-container`), que lista
  `linux/amd64` entre sus plataformas.
- Node 24 del sistema (`/usr/bin/node`), el mismo con que se desarrolla en el
  servidor. Node 22.13 (el de la imagen y el CI, según `.nvmrc`) no está
  instalado: hace falta sólo para reproducir el CI, con nvm.
- El repositorio en `~/dev/chome/bodega`, con `origin` en GitHub.
- `.env.local` y `.env.dev.local` propios: secretos generados en la instancia
  e integraciones apagadas, como en `.env.example`. No son copia de los del
  servidor.
- Postgres 16 en el contenedor `bodega-dev-db` (`127.0.0.1:5433`, base
  `bodega_dev_e2e`, volumen `bodega-dev-db-data`), con los usuarios de prueba
  de la E2E y los datos de demostración de `seed:dev`. No es un clon de
  producción.
- La memoria de Claude Code en
  `~/.claude/projects/-home-ubuntu-dev-chome-bodega/memory/`. La carpeta se
  nombra según la ruta del proyecto, así que con otro usuario o en otra ruta
  cambia de nombre.

## Trabajar

- VS Code con Remote-SSH a la instancia. `npm run dev` levanta la app en el
  puerto 3001 y VS Code lo reenvía al computador local; no hay que abrir
  puertos en Oracle.
- Se entra con los usuarios de prueba (`admin@e2e.chome.cl` y los demás de
  `e2e/setup-db.ts`, donde también está la clave).
- Para volver la base a cero:
  `DATABASE_URL="$(grep -m1 '^DATABASE_URL=' .env.local | cut -d= -f2-)" E2E_ALLOW_DESTRUCTIVE_RESET=true npm run e2e:setup`
  y después `npm run seed:dev:apply`. La URL va en el entorno porque
  `db/index.ts` la lee al importarse, antes de que el script cargue
  `.env.local`.

## Acceso al servidor para desplegar

La instancia tiene su propia llave, `~/.ssh/id_ed25519_oracle`: no se copió
`id_ed25519_migracion`, así que se puede revocar sin afectar a otros equipos.
`~/.ssh/config` la usa para `ssh.portalchome.cl`, y `~/.bashrc` exporta
`PROD_SSH_KEY` y `DEV_SSH_KEY` para el script de deploy.

La llave se autoriza en el servidor desde un equipo que entre a ambos (por
ejemplo, un Mac con los alias `vps-oracle` y `chome`):

```bash
ssh vps-oracle 'cat ~/.ssh/id_ed25519_oracle.pub' | ssh chome 'cat >> ~/.ssh/authorized_keys'
```

Para comprobarlo, desde la instancia, `ssh ssh.portalchome.cl uname -m` debe
responder `x86_64`. En el servidor no hay ningún token de Cloudflare Access y
los deploys funcionan igual, así que lo más probable es que el túnel no pida
iniciar sesión. Si imprime una URL, se abre en el navegador y se repite.

## Primer despliegue

1. `npm run deploy:dev`: va a `/srv/plataforma-dev`, que también es x86_64,
   así que ensaya la compilación cruzada, la imagen `seed-dev` y el envío sin
   tocar producción.
2. `npm run deploy:prod` desde `main` limpio, como siempre. Cuenta unos 12
   minutos de compilación en la A1.

El primer envío sube la imagen entera (~1 GB, en su mayoría la capa de
Chromium) por la bajada del servidor; traer la imagen de prueba de Oracle al
servidor tomó 64 s. Desde el segundo sólo viajan las capas
que cambiaron. Si el log dice «AVISO: el envío por capas falló», el script
siguió con `docker save` y la imagen llegó igual.

## Rehacer la instancia desde cero

```bash
# Paquetes (Docker sólo si falta)
command -v docker || curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"
curl -fsSL -o /tmp/cf.deb https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64.deb
sudo dpkg -i /tmp/cf.deb

# Emulación x86 en cada arranque (QEMU de tonistiigi/binfmt, fijado por digest)
sudo tee /etc/systemd/system/binfmt-amd64.service >/dev/null <<'EOF'
[Unit]
Description=Emulación x86 (QEMU de tonistiigi/binfmt) para compilar la imagen de producción
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
RemainAfterExit=yes
# Quita cualquier registro previo (también el de Ubuntu) para que --install no choque.
ExecStartPre=-/usr/bin/docker run --privileged --rm tonistiigi/binfmt@sha256:400a4873b838d1b89194d982c45e5fb3cda4593fbfd7e08a02e76b03b21166f0 --uninstall qemu-x86_64
ExecStart=/usr/bin/docker run --privileged --rm tonistiigi/binfmt@sha256:400a4873b838d1b89194d982c45e5fb3cda4593fbfd7e08a02e76b03b21166f0 --install amd64

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload && sudo systemctl enable --now binfmt-amd64.service

# Builder
docker buildx create --name chome-prod --driver docker-container --bootstrap

# Llave y acceso al servidor (después, autorizarla como se explica arriba)
ssh-keygen -t ed25519 -N "" -C oracle-a1-deploy -f ~/.ssh/id_ed25519_oracle

# Código
git clone https://github.com/Allopze/bodega.git ~/dev/chome/bodega   # repo privado: gh auth login o un token
cd ~/dev/chome/bodega && npm ci && npm run prepare
```

Después:

- **`.env.local`:** se arma desde `.env.example`, completando `DATABASE_URL`,
  `POSTGRES_*`, `AUTH_SECRET` (y el mismo valor en `NEXTAUTH_SECRET`),
  `CRON_SECRET`, `PREVENTION_DATA_ENCRYPTION_KEY` (32 bytes en base64:
  `openssl rand -base64 32`) y `STORAGE_PATH`, y dejando vacío
  `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`.
- **`.env.dev.local`:** lleva sólo `DATABASE_URL`.
- **La base:** se levanta el contenedor con `--shm-size=1g` y se siembra como
  dice «Trabajar».

## Si algo falla

| Síntoma | Causa | Qué hacer |
| --- | --- | --- |
| `el builder 'chome-prod' no compila para linux/amd64` | QEMU no registrado (por ejemplo, el servicio `binfmt-amd64` no corrió al arrancar) o builder creado antes de registrarlo | `sudo systemctl restart binfmt-amd64`, luego `docker buildx rm chome-prod` y crearlo de nuevo |
| Un paso del build se queda sin avanzar y sin gastar CPU | Se está ejecutando Node emulado: alguien sacó `--platform=$BUILDPLATFORM` de una etapa, o agregó un `RUN node…` a `dev`/`prod` | Devolver ese trabajo a una etapa nativa; `deploy-workflow.test.ts` lo marca |
| `[retarget] No hay par x64 para <paquete>` | Una dependencia nueva trae binario nativo y el lockfile no tiene su versión para el destino | Ver si el paquete publica binario para esa arquitectura; sin él, la imagen no correría en el servidor |
| `binarios de otra arquitectura en la imagen` | Un `.node` o `.so` de la máquina que compila llegó a `prod` por una copia que el script no revisa | Copiarlo desde el standalone ya cambiado o sumarlo al cambio |
| `la imagen … es linux/arm64 y producción necesita linux/amd64` | Se construyó sin `--platform` (por ejemplo, desde un `main` viejo) | Actualizar `main`; nada llegó al servidor |
| `no se pudo entrar a allopze@ssh.portalchome.cl` | Llave no autorizada o el túnel pide iniciar sesión | `ssh ssh.portalchome.cl true` y revisar lo que imprime |
| `DATABASE_URL environment variable is required` en `e2e:setup` | La URL no está en el entorno | Pasarla como en «Trabajar» |
| La compilación emulada se cae (`qemu: uncaught target signal`) | Node bajo QEMU | Reintentar; si se repite, compilar desde SERVIDOR-CHOME mientras se busca otra salida |
