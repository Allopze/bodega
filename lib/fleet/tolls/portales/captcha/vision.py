#!/usr/bin/env python3
"""Clasifica las casillas de un desafío de imágenes de reCAPTCHA.

Usa el modelo YOLO11x-cls de DannyLuna (`recaptcha-classification-57k`),
entrenado con 57 000 imágenes reales de reCAPTCHA en 14 clases. Corre en local
con onnxruntime: las imágenes no salen del equipo.

Recibe por stdin un JSON con el objetivo del desafío y las rutas de las
casillas recortadas:

    {"objetivo": "motocicletas", "teselas": ["/tmp/0.png", "/tmp/1.png", ...]}

Devuelve por stdout las tres clases más probables de cada casilla:

    {"objetivo": "Motorcycle", "clases": [[["Motorcycle", 0.7]], ...]}

Uso:
    python3 vision.py < entrada.json
    CAPTCHA_VISION_MODELO=/ruta/al/modelo.onnx python3 vision.py < entrada.json
"""
import json
import os
import sys
import unicodedata

# El modelo entrega estas 14 clases (metadatos del ONNX).
CLASES = [
    "Bicycle",
    "Bridge",
    "Bus",
    "Car",
    "Chimney",
    "Crosswalk",
    "Hydrant",
    "Motorcycle",
    "Mountain",
    "Other",
    "Palm",
    "Stair",
    "Tractor",
    "Traffic Light",
]

# reCAPTCHA entrega las consignas en español y el modelo razona en inglés.
TRADUCCIONES = {
    "autobuses": "Bus",
    "autobus": "Bus",
    "autobús": "Bus",
    "buses": "Bus",
    "bus": "Bus",
    "microbuses": "Bus",
    "microbus": "Bus",
    "microbús": "Bus",
    "automoviles": "Car",
    "automóviles": "Car",
    "automovil": "Car",
    "automóvil": "Car",
    "autos": "Car",
    "auto": "Car",
    "coches": "Car",
    "coche": "Car",
    "carros": "Car",
    "carro": "Car",
    "vehiculos": "Car",
    "vehículos": "Car",
    "taxis": "Car",
    "taxi": "Car",
    "camionetas": "Car",
    "camioneta": "Car",
    "furgonetas": "Car",
    "furgoneta": "Car",
    "motocicletas": "Motorcycle",
    "motocicleta": "Motorcycle",
    "motos": "Motorcycle",
    "moto": "Motorcycle",
    "bicicletas": "Bicycle",
    "bicicleta": "Bicycle",
    "bicis": "Bicycle",
    "semaforos": "Traffic Light",
    "semáforos": "Traffic Light",
    "semaforo": "Traffic Light",
    "semáforo": "Traffic Light",
    "luces de trafico": "Traffic Light",
    "luces de tráfico": "Traffic Light",
    "luz de trafico": "Traffic Light",
    "luz de tráfico": "Traffic Light",
    "puentes": "Bridge",
    "puente": "Bridge",
    "puentes peatonales": "Bridge",
    "puente peatonal": "Bridge",
    "bocas de incendio": "Hydrant",
    "bocas de incendios": "Hydrant",
    "boca de incendio": "Hydrant",
    "boca de incendios": "Hydrant",
    "hidrantes": "Hydrant",
    "hidrante": "Hydrant",
    "grifos": "Hydrant",
    "grifo": "Hydrant",
    "grifos de incendio": "Hydrant",
    "grifo de incendio": "Hydrant",
    "escaleras": "Stair",
    "escalera": "Stair",
    "escalones": "Stair",
    "peldaños": "Stair",
    "peldanos": "Stair",
    "gradas": "Stair",
    "montanas": "Mountain",
    "montañas": "Mountain",
    "montana": "Mountain",
    "montaña": "Mountain",
    "montañas o colinas": "Mountain",
    "montanas o colinas": "Mountain",
    "colinas": "Mountain",
    "colina": "Mountain",
    "cerros": "Mountain",
    "cerro": "Mountain",
    "montes": "Mountain",
    "monte": "Mountain",
    "palmeras": "Palm",
    "palmera": "Palm",
    "palmas": "Palm",
    "palma": "Palm",
    "cruces peatonales": "Crosswalk",
    "cruce peatonal": "Crosswalk",
    "pasos peatonales": "Crosswalk",
    "paso peatonal": "Crosswalk",
    "cruces de peatones": "Crosswalk",
    "cruce de peatones": "Crosswalk",
    "pasos de peatones": "Crosswalk",
    "paso de peatones": "Crosswalk",
    "pasos de cebra": "Crosswalk",
    "paso de cebra": "Crosswalk",
    "sendas peatonales": "Crosswalk",
    "senda peatonal": "Crosswalk",
    "chimeneas": "Chimney",
    "chimenea": "Chimney",
    "tractores": "Tractor",
    "tractor": "Tractor",
}

LADO = 640


def _sin_tildes(texto: str) -> str:
    return "".join(
        c for c in unicodedata.normalize("NFD", texto) if unicodedata.category(c) != "Mn"
    )


TRADUCCIONES_SIN_TILDES = {_sin_tildes(k): v for k, v in TRADUCCIONES.items()}


def traducir(objetivo: str) -> str:
    """Traduce la consigna en español a la clase del modelo."""
    clave = objetivo.strip().lower().rstrip(".")
    if clave in TRADUCCIONES:
        return TRADUCCIONES[clave]
    clave_plana = _sin_tildes(clave)
    if clave_plana in TRADUCCIONES_SIN_TILDES:
        return TRADUCCIONES_SIN_TILDES[clave_plana]

    # Si la consigna trae más texto, se busca la frase más larga que coincida.
    palabras = clave_plana.replace(",", " ").split()
    for n in range(len(palabras), 0, -1):
        for i in range(0, len(palabras) - n + 1):
            trozo = " ".join(palabras[i : i + n])
            if trozo in TRADUCCIONES_SIN_TILDES:
                return TRADUCCIONES_SIN_TILDES[trozo]
    # Puede venir ya en inglés.
    for c in CLASES:
        if c.lower() == clave_plana:
            return c
    # Último recurso: se prueba sin la "s" / "es" final de cada palabra, porque el
    # portal alterna singular y plural ("boca de incendio" / "boca de incendios").
    singular = " ".join(
        w[:-1] if len(w) > 3 and w.endswith("s") else w for w in clave_plana.split()
    )
    if singular in TRADUCCIONES_SIN_TILDES:
        return TRADUCCIONES_SIN_TILDES[singular]
    return objetivo


def ruta_modelo() -> str:
    """Ruta del ONNX: variable de entorno o el directorio de datos del proyecto."""
    propio = (
        os.environ.get("CAPTCHA_VISION_MODELO", "").strip()
    )
    if propio and os.path.isfile(propio):
        return propio
    aqui = os.path.dirname(os.path.abspath(__file__))
    candidatos = (
        os.path.join(aqui, "..", "..", "data", "modelos", "recaptcha_cls.onnx"),
        os.path.join(aqui, "recaptcha_cls.onnx"),
    )
    for candidato in candidatos:
        if os.path.isfile(candidato):
            return os.path.abspath(candidato)
    return ""


def main() -> int:
    try:
        datos = json.load(sys.stdin)
    except Exception as exc:
        print(json.dumps({"error": f"entrada inválida: {exc}"}), flush=True)
        return 2

    objetivo = str(datos.get("objetivo", "")).strip()
    imagen = str(datos.get("imagen", "")).strip()
    celdas = datos.get("celdas") or []
    if not objetivo or not imagen or not celdas:
        print(json.dumps({"error": "faltan 'objetivo', 'imagen' o 'celdas'"}), flush=True)
        return 2

    modelo = ruta_modelo()
    if not modelo:
        print(
            json.dumps(
                {
                    "error": "no se encontró el modelo ONNX; revisa CAPTCHA_VISION_MODELO"
                }
            ),
            flush=True,
        )
        return 3

    try:
        import numpy as np
        import onnxruntime as ort
        from PIL import Image
    except Exception as exc:
        print(json.dumps({"error": f"faltan dependencias: {exc}"}), flush=True)
        return 4

    # CPU primero: el clasificador se invoca una vez por desafío y en un proceso
    # nuevo, así que manda el tiempo de inicialización. CoreML tarda ~20 s en
    # arrancar frente a ~1 s de CPU, y aquí el modelo es pequeño.
    disponibles = set(ort.get_available_providers())
    forzado = (
        os.environ.get("CAPTCHA_VISION_PROVIDER", "").strip()
    )
    if forzado and forzado in disponibles:
        preferidos = [forzado]
    else:
        preferidos = [
            p
            for p in ("CPUExecutionProvider", "CUDAExecutionProvider", "CoreMLExecutionProvider")
            if p in disponibles
        ]
    try:
        sesion = ort.InferenceSession(modelo, providers=preferidos or ["CPUExecutionProvider"])
    except Exception:
        sesion = ort.InferenceSession(modelo, providers=["CPUExecutionProvider"])

    input_meta = sesion.get_inputs()[0]
    entrada = input_meta.name
    dim_lote = input_meta.shape[0] if input_meta.shape else 1
    admite_batch = isinstance(dim_lote, str) or dim_lote is None or (isinstance(dim_lote, int) and dim_lote > 1)

    imagenes_cache: dict[str, Image.Image] = {}
    resample_bilinear = getattr(getattr(Image, "Resampling", Image), "BILINEAR")

    def obtener_imagen(ruta: str) -> Image.Image:
        if ruta not in imagenes_cache:
            imagenes_cache[ruta] = Image.open(ruta).convert("RGB")
        return imagenes_cache[ruta]

    try:
        obtener_imagen(imagen)
    except Exception as exc:
        print(json.dumps({"error": f"no se pudo abrir la imagen del tablero: {exc}"}), flush=True)
        return 5

    def preparar(celda: dict):
        ruta_celda = str(celda.get("imagen") or imagen).strip()
        sprite = obtener_imagen(ruta_celda)
        ancho, alto = sprite.size
        grid = max(1, int(celda.get("grid", 3)))
        col = int(celda.get("col", 0))
        fila = int(celda.get("fila", 0))
        # Cada casilla es un recorte del sprite: una fracción 1/grid del total.
        caja = (
            round(col * ancho / grid),
            round(fila * alto / grid),
            round((col + 1) * ancho / grid),
            round((fila + 1) * alto / grid),
        )
        trozo = sprite.crop(caja).resize((LADO, LADO), resample=resample_bilinear)
        arreglo = np.asarray(trozo, dtype=np.float32) / 255.0
        return arreglo.transpose(2, 0, 1)[None, ...]

    clases: list = []
    tensores: list = []
    indices_validos: list[int] = []
    for idx, celda in enumerate(celdas):
        try:
            tensores.append(preparar(celda))
            indices_validos.append(idx)
        except Exception:
            pass

    salidas_por_idx: dict[int, object] = {}
    if tensores and admite_batch:
        try:
            lote = np.concatenate(tensores, axis=0)
            # Aumento de datos en inferencia (TTA): cada recorte se clasifica
            # también espejado en horizontal y se promedian las dos salidas.
            # Reduce los errores por encuadre, que es la fuente principal de
            # confusión en tableros 4×4.
            espejos = [np.ascontiguousarray(t[:, :, ::-1]) for t in tensores]
            lote = np.concatenate([lote, np.concatenate(espejos, axis=0)], axis=0)
            salidas = sesion.run(None, {entrada: lote})[0]
            n = len(tensores)
            for pos, idx in enumerate(indices_validos):
                salidas_por_idx[idx] = (salidas[pos] + salidas[pos + n]) / 2.0
        except Exception:
            salidas_por_idx.clear()

    if not salidas_por_idx:
        for pos, idx in enumerate(indices_validos):
            try:
                salidas_por_idx[idx] = sesion.run(None, {entrada: tensores[pos]})[0][0]
            except Exception:
                continue

    for idx in range(len(celdas)):
        salida = salidas_por_idx.get(idx)
        if salida is None:
            clases.append([])
            continue
        orden = salida.argsort()[::-1]
        clases.append([[CLASES[int(k)], round(float(salida[k]), 4)] for k in orden[:3]])

    objetivo_traducido = traducir(objetivo)
    soportado = objetivo_traducido in CLASES and objetivo_traducido != "Other"

    print(
        json.dumps(
            {
                "objetivo": objetivo_traducido,
                "soportado": soportado,
                "modelo": os.path.basename(modelo),
                "clases": clases,
            },
            ensure_ascii=False,
        ),
        flush=True,
    )
    return 0


if __name__ == "__main__":
    # Salida forzada: algunos backends dejan hilos vivos y el proceso no termina
    # hasta que el invocador agota el timeout. La salida ya está escrita.
    codigo = main()
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(codigo)
