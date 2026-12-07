# Desarrollar y compilar desde una Ampere A1 de Oracle

Desde diciembre de 2026 el desarrollo y la compilación de la imagen pasan a una
instancia Ampere A1 de Oracle Cloud. **Producción no se mueve**: sigue en
SERVIDOR-CHOME (`/srv/plataforma`), y el entorno de pruebas también
(`/srv/plataforma-dev`).

El camino de despliegue es el mismo de siempre: `npm run deploy:prod` (o
`deploy:dev`) compila la imagen en la máquina donde se ejecuta y la envía al
servidor por SSH a través del túnel de Cloudflare. El `.env` de producción, la
base y los respaldos nunca salen del servidor.

## Lo que cambia con ARM

La A1 es **arm64** y el servidor es **x86_64**. El script le pregunta al
servidor su arquitectura (`uname -m`) y compila para ella con
`--platform linux/amd64`. Desde la A1 eso significa **emular x86 con QEMU**:
la compilación tarda varias veces más que en nativo. El primer
`deploy:dev` sirve para medirla.

Dos chequeos cortan el deploy antes de que haga daño:

- Si el builder no puede compilar para la plataforma del servidor, el deploy
  se detiene antes de sincronizar el compose y antes del `pg_dump`.
- Si la imagen construida no es de la arquitectura del servidor, no se envía.

`BUILD_PLATFORM=linux/amd64` fija la plataforma a mano si hiciera falta.

## 1. Crear la instancia

- Forma `VM.Standard.A1.Flex`, 4 OCPU y 24 GB de RAM (el máximo de la capa
  gratuita). El build usa 8 GB de memoria para Node y el chequeo de tipos unos
  6 GB.
- Imagen Ubuntu 24.04 (aarch64).
- Volumen de arranque de 150 GB: cada imagen pesa ~2,2 GB y la caché de
  BuildKit, `node_modules` y `.next` crecen. La capa gratuita cubre 200 GB en
  total.
- Oracle puede recuperar una instancia gratuita que pase 7 días casi sin uso
  (CPU, red y memoria bajo 20 %). Pasar la cuenta a *Pay As You Go* lo evita
  y no cobra mientras se mantengan los límites gratuitos.

No hace falta abrir puertos: al servidor se entra por SSH y la app de
desarrollo se ve con un reenvío de puerto (`ssh -L` o VS Code Remote-SSH).

## 2. Usuario y paquetes

Conviene trabajar con el usuario `allopze` y clonar en la misma ruta que en el
servidor (`/home/allopze/dev/chome/bodega`): así la memoria de Claude Code, que
se guarda según la ruta del proyecto, se puede copiar tal cual.

```bash
# Como el usuario por defecto (ubuntu)
sudo adduser allopze
sudo usermod -aG sudo allopze
sudo mkdir -p /home/allopze/.ssh && sudo cp ~/.ssh/authorized_keys /home/allopze/.ssh/
sudo chown -R allopze:allopze /home/allopze/.ssh

# Docker (incluye buildx y compose)
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker allopze

# Emulación x86 para compilar la imagen de prod (persiste entre reinicios)
sudo apt-get install -y qemu-user-static git

# cloudflared, para llegar al servidor por el túnel
curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64.deb -o /tmp/cf.deb
sudo dpkg -i /tmp/cf.deb
```

Después, ya como `allopze` (entrar de nuevo para que tome el grupo `docker`):

```bash
# Node 22.13, la misma versión que la imagen y el CI
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
source ~/.bashrc
nvm install 22.13.1

# Comprobar la emulación: debe responder x86_64
docker run --rm --platform linux/amd64 alpine uname -m

# Builder persistente que usa el deploy
docker buildx create --name chome-prod --driver docker-container --bootstrap
docker buildx inspect chome-prod | grep Platforms   # debe listar linux/amd64
```

Si `Platforms` no lista `linux/amd64`, recrear el builder después de instalar
QEMU: `docker buildx rm chome-prod` y crearlo de nuevo. Como alternativa a
`qemu-user-static` sirve `docker run --privileged --rm tonistiigi/binfmt
--install amd64`, pero hay que repetirlo después de cada reinicio.

## 3. Llave SSH para el servidor

Una llave nueva, propia de la instancia: no se copia `id_ed25519_migracion`.
Así se puede revocar sin tocar el acceso desde otros equipos.

```bash
ssh-keygen -t ed25519 -f ~/.ssh/id_ed25519_oracle -C "oracle-a1-deploy"
cat ~/.ssh/id_ed25519_oracle.pub
```

La línea pública se agrega al `~/.ssh/authorized_keys` de `allopze` en
SERVIDOR-CHOME. Luego, en la instancia:

```bash
cat >> ~/.ssh/config <<'EOF'
Host ssh.portalchome.cl
  User allopze
  IdentityFile ~/.ssh/id_ed25519_oracle
  ProxyCommand cloudflared access ssh --hostname %h
EOF

cat >> ~/.bashrc <<'EOF'
export PROD_SSH_KEY="$HOME/.ssh/id_ed25519_oracle"
export DEV_SSH_KEY="$HOME/.ssh/id_ed25519_oracle"
EOF
source ~/.bashrc

ssh ssh.portalchome.cl uname -m   # debe responder x86_64
```

La primera conexión imprime una URL de Cloudflare Access: se abre en el
navegador del PC, se inicia sesión y el token queda en `~/.cloudflared/`.
Hay que hacerlo **antes** de desplegar y repetirlo cuando el token venza (lo
que dure la sesión de la aplicación en Access).

## 4. El repositorio

```bash
mkdir -p ~/dev/chome && cd ~/dev/chome
git clone https://github.com/Allopze/bodega.git   # repo privado: gh auth login o un token
cd bodega
npm ci
npm run prepare   # instala los hooks de husky
```

Lo que `git clone` no trae y vive sólo en el servidor:

- `.env.local`, `.env.development.local`, `.env.qa`. Hoy apuntan a
  `bodega_dev` de SERVIDOR-CHOME (127.0.0.1:5433); en la instancia hay que
  apuntarlos a la base de desarrollo de allá.
- Las planillas `.xlsx` de la raíz, si se van a usar.
- La memoria de Claude Code:
  `rsync -av ssh.portalchome.cl:.claude/projects/-home-allopze-dev-chome-bodega/memory/ ~/.claude/projects/-home-allopze-dev-chome-bodega/memory/`

`bodega_dev` es un clon de producción con datos personales (trabajadores, RUT,
licencias). La recomendación es que en la nube el desarrollo use la base de
pruebas (`npm run e2e:setup`) y que el clon se quede en el servidor.

## 5. Primer despliegue

1. `npm run deploy:dev`: va a `/srv/plataforma-dev`, que también es x86_64,
   así que ensaya la compilación emulada sin tocar producción. Anotar cuánto
   tarda el paso «Building image».
2. `npm run deploy:prod` desde `main` limpio, como siempre.

El primer envío sube la imagen entera (~1 GB, en su mayoría la capa de
Chromium) por la bajada del servidor. Desde el segundo sólo viajan las capas
que cambiaron. Si el log dice «AVISO: el envío por capas falló», el script
siguió con `docker save` y la imagen llegó igual.

## Si algo falla

| Síntoma | Causa | Qué hacer |
| --- | --- | --- |
| `el builder 'chome-prod' no compila para linux/amd64` | QEMU no registrado o builder creado antes de instalarlo | Paso 2: instalar `qemu-user-static` y recrear el builder |
| `la imagen … es linux/arm64 y producción necesita linux/amd64` | Se construyó sin `--platform` (por ejemplo, un script viejo) | Actualizar `main`; nada llegó al servidor |
| `no se pudo entrar a allopze@ssh.portalchome.cl` | Token de Access vencido o llave no autorizada | `ssh ssh.portalchome.cl true` y abrir la URL que imprime |
| La compilación emulada se cae (`qemu: uncaught target signal`) | Node bajo QEMU | Reintentar; si se repite, compilar desde SERVIDOR-CHOME mientras se busca otra salida |
