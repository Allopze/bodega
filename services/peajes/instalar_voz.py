"""Descarga el modelo de voz que transcribe el audio de los CAPTCHA (≈1,6 GB, licencia MIT).

Queda en el volumen del servicio y corre ahí mismo: el audio no sale del servidor. Se fija la
revisión publicada para no ejecutar un modelo que cambió sin que nadie lo revisara.
"""
import os
import sys
from pathlib import Path

REPO = "mobiuslabsgmbh/faster-whisper-large-v3-turbo"
REVISION = "0a363e9161cbc7ed1431c9597a8ceaf0c4f78fcf"


def main() -> int:
    destino = Path(os.environ["CAPTCHA_WHISPER_MODEL"])
    marca = destino / ".revision"
    if marca.is_file() and marca.read_text().strip() == REVISION:
        return 0
    from huggingface_hub import snapshot_download

    print(f"[peajes/voz] descargando {REPO} (≈1,6 GB)…", flush=True)
    snapshot_download(REPO, revision=REVISION, local_dir=destino)
    marca.write_text(REVISION)
    print(f"[peajes/voz] modelo instalado en {destino}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
