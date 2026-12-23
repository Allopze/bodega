#!/bin/sh
# Arranque del servicio de Peajes: modelos, pantalla virtual y worker.
set -eu

# Sin un modelo el servicio igual sirve: la mayoría de los ingresos no pide CAPTCHA y los dos
# resolvers se reemplazan entre sí. Se reintenta en el próximo arranque.
node install-onway-vision-model.mjs || echo "[peajes] Sin modelo de imágenes: se intentará con el audio." >&2
/opt/captcha/bin/python instalar_voz.py || echo "[peajes] Sin modelo de voz: se intentará con las imágenes." >&2

# Los portales detectan el modo oculto, así que los navegadores abren con ventana en una pantalla virtual.
rm -f /tmp/.X99-lock /tmp/.X11-unix/X99
Xvfb :99 -screen 0 1440x900x24 -nolisten tcp &
i=0
while [ ! -S /tmp/.X11-unix/X99 ]; do
  i=$((i + 1))
  if [ "$i" -gt 50 ]; then echo "[peajes] La pantalla virtual no arrancó." >&2; exit 1; fi
  sleep 0.2
done
export DISPLAY=:99

# `exec`: el worker recibe la señal de apagado y devuelve la consulta en curso a la cola.
exec node worker.mjs "$@"
