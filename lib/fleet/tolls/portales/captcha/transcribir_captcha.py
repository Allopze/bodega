#!/usr/bin/env python3
"""Transcribe el audio de un desafio reCAPTCHA v2 con faster-whisper (offline).

Sirve para cualquier portal que use el motor local de CAPTCHA (portales de peaje).
Uso:  python transcribir_captcha.py <archivo.wav>

Imprime por stdout el texto transcrito en mayusculas, sin caracteres especiales.
Requiere: faster-whisper y numpy. El modelo se descarga una sola vez.

Variables opcionales:
    CAPTCHA_WHISPER_MODEL  (por defecto "large-v3-turbo")
    CAPTCHA_WHISPER_LANG   ("en" por defecto, "auto" detecta)

"large-v3-turbo" (~1,6 GB) es el modelo por defecto porque los modelos chicos
("base", "small") pierden palabras en el audio con ruido de reCAPTCHA. Se puede
bajar a "small" o "base" con la variable de entorno si se prioriza velocidad.
"""
from __future__ import annotations

import os
import sys
import wave

import numpy as np
from faster_whisper import WhisperModel

_model: WhisperModel | None = None

# Frases típicas que Whisper alucina cuando sólo escucha ruido de fondo.
ALUCINACIONES_RUIDO = {
    "THANK YOU",
    "THANK YOU FOR WATCHING",
    "THANKS FOR WATCHING",
    "SUBTITLES BY",
    "SUBTITULOS POR",
    "AMARA ORG",
    "YOU",
}


def _cargar_audio(ruta: str) -> np.ndarray:
    with wave.open(ruta, "rb") as w:
        frames = w.getnframes()
        if w.getsampwidth() != 2:
            raise ValueError("se espera un WAV PCM de 16 bits")
        datos = np.frombuffer(w.readframes(frames), dtype=np.int16)
    return datos.astype(np.float32) / 32768.0


def _limpiar_texto(raw: str) -> str:
    limpio = "".join(c if c.isalnum() or c.isspace() else " " for c in raw.upper())
    normalizado = " ".join(limpio.split())
    if normalizado in ALUCINACIONES_RUIDO:
        return ""
    return normalizado


def transcribir(ruta: str) -> str:
    global _model
    audio = _cargar_audio(ruta)
    nombre_modelo = (
        os.environ.get("CAPTCHA_WHISPER_MODEL", "").strip()
        or "large-v3-turbo"
    )
    idioma_cfg = (
        os.environ.get("CAPTCHA_WHISPER_LANG", "").strip()
    ).lower()
    if _model is None:
        _model = WhisperModel(nombre_modelo, device="cpu", compute_type="int8")

    idioma = None if idioma_cfg == "auto" else (idioma_cfg or "en")
    segmentos, _info = _model.transcribe(
        audio,
        language=idioma,
        beam_size=5,
        vad_filter=False,
        condition_on_previous_text=False,
        temperature=0.0,
    )
    texto = " ".join(s.text.strip() for s in segmentos).strip()
    return _limpiar_texto(texto)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("uso: transcribir_captcha.py <archivo.wav>", file=sys.stderr)
        raise SystemExit(2)
    try:
        print(transcribir(sys.argv[1]))
    except Exception as exc:  # noqa: BLE001 - el llamador decide qué hacer
        print(f"error transcribiendo: {exc}", file=sys.stderr)
        raise SystemExit(1) from exc
