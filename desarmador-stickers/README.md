# Desarmador de Stickers

Herramienta web para hacer **ingeniería inversa de cualquier imagen** —stickers de WhatsApp, fotos, portadas de discos, dibujos— con dos objetivos principales: **encontrar figuras humanas escondidas**, como las supuestas imágenes ocultas en portadas, y **explicar las cosas raras** que aparecen en fotos sin filtro.

Todo se procesa **en el navegador** del usuario. La imagen no se sube a ningún servidor.

## Figuras ocultas (función principal)

Un detector de anatomía humana revisa la imagen en **8 versiones**, porque las figuras disimuladas suelen aparecer solo al transformar la imagen:

| Versión | Por qué |
|---|---|
| Original | lo que se ve a simple vista |
| Espejo | figuras pensadas para verse volteadas |
| Girada 90°, de cabeza, girada 270° | figuras escondidas de lado o invertidas |
| Vista de lejos | desenfocar es como entrecerrar los ojos: aparecen formas grandes que el detalle tapa |
| Silueta | solo el contorno en blanco y negro, donde se esconden formas en el espacio vacío |
| Negativo | colores invertidos |

En cada versión se analiza la imagen completa y por zonas (ventanas superpuestas), y los resultados se unen y se ubican en la imagen original.

**Qué reconoce** (modelo NudeNet 320n, 18 clases): rostro, pecho, torso, abdomen, glúteos, zona genital, zona anal, axilas y pies, distinguiendo si están al descubierto o cubiertos.

Cada hallazgo indica:
- **Categoría**: explícita, sugerente, cuerpo o rostro.
- **% de parecido** con la forma anatómica.
- **Si se ve a simple vista u "oculta"**: solo aparece al transformar la imagen, y en cuál versión.
- **En cuántas de las 8 versiones** apareció (más versiones = hallazgo más firme).

Las vistas recortadas de hallazgos explícitos aparecen difuminadas hasta que el usuario pulsa **Mostrar**. Un control de **sensibilidad** filtra los hallazgos débiles sin volver a analizar.

**Revísala tú**: galería con las 8 versiones más una de contornos, para inspección manual en grande.

> El detector está entrenado con fotos de personas. En dibujos, pinturas o texturas puede marcar formas que solo se parecen (pareidolia; por ejemplo, la cara de un gato como rostro) o pasar por alto figuras muy estilizadas. Cada hallazgo es una pista para revisar, no una prueba.

## Cosas raras en la foto

Para fotos tomadas sin filtro donde aparece "algo extraño". Cada hallazgo explica **qué es**, **por qué pasa** y **cómo comprobarlo**, con una vista **Rarezas** que los marca sobre la imagen.

| Fenómeno | Cómo se detecta | Causa real |
|---|---|---|
| **Orbe o luz desenfocada** | Mancha clara, circular, que se desvanece pareja hacia afuera y no tiene más detalle que su fondo | Polvo, polen, gotas o insectos cerca del lente iluminados por el flash |
| **Reflejo del lente** | Orbe alineado con una fuente de luz saturada y el centro óptico de la foto | La luz rebota entre las lentes ("ghosts" de flare) |
| **Figura duplicada o transparente** | Los contornos se repiten con el mismo desplazamiento (un "eco" sin repetición periódica) | Modo noche/HDR/retrato uniendo tomas con movimiento, o reflejos en vidrio |
| **Zona repetida (clonada)** | Bloques que coinciden píxel a píxel con otra parte de la imagen, descartando patrones periódicos | Herramientas de clonar o "borrar objetos" (incluidas las de IA del celular) |
| **Zona con grano distinto** | El ruido de la zona no coincide con el de otras zonas de la misma luminosidad | Retoque, algo pegado o borrado, suavizado de piel, modo retrato o zoom con IA |
| **Franjas de color en bordes** | Bordes delgados morados junto a zonas muy brillantes | Aberración cromática del lente |
| **Rostro en un objeto** | El detector de anatomía vio un rostro donde casi no hay tono de piel | Pareidolia |

Probado con imágenes de prueba: detecta cada fenómeno sembrado y no marca nada en fotos limpias de referencia. Los resultados son **estimados** y se muestran con fuerza de señal (fuerte, media, débil).

## Datos ocultos (esteganografía LSB)

Detecta mensajes escondidos en el bit menos significativo de los píxeles, con los métodos de [StegExpose](https://github.com/b3dk7/StegExpose) reimplementados en JavaScript:

| Detector | Qué mide |
|---|---|
| **Sample Pairs** (Dumitrescu 2003) | Relación estadística entre parejas de píxeles vecinos; estima qué parte de la imagen se modificó |
| **RS Analysis** (Fridrich 2001) | Grupos regulares y singulares al voltear bits |
| **Chi-cuadrada** (Westfeld 2000) | Igualdad de valores pares e impares a lo largo de la imagen (curva por tramos). Se muestra aparte porque en fotos de colores suaves da falsas alarmas |
| **Fusión** | Promedio de Sample Pairs y RS, con **umbral ajustable** (0.20 por defecto, como StegExpose) y tamaño estimado del mensaje |

Además:
- **Planos de bits** por canal (R, G, B, alfa, bits 0–7), descargables.
- **Extractor LSB**: prueba más de 40 combinaciones (canales, 1–2 bits, orden de bits, filas o columnas) y reconoce texto, firmas de archivos (ZIP, PNG, PDF…), encabezados de longitud y el formato `longitud:mensaje` de la librería Stegano. Descarga los datos extraídos.
- **Análisis por lotes** (como StegExpose con una carpeta): tabla ordenada y **reporte CSV**.
- Lee los píxeles exactos del archivo (sin redimensionar, sin corrección de color ni alfa premultiplicado).

Probado: 0 falsas alarmas en 4 fotos limpias; detecta inserciones del 30 % al 100 %. Las inserciones del 10 % quedan por debajo del umbral 0.20 (bájalo a ~0.12 para buscarlas). Solo aplica a imágenes sin pérdida (PNG, BMP, WebP sin pérdida); en JPEG lo avisa.

## Zonas clonadas

Busca partes copiadas y pegadas dentro de la misma imagen (sello de clonar, pincel corrector, "borrar objetos"): bloques de 8×8 con firma normalizada, orden lexicográfico, votación del desplazamiento y verificación píxel a píxel. Descarta patrones repetitivos (rejas, azulejos, texto) y estructuras alargadas (cuerdas, postes). Muestra cada par unido con una flecha, los dos recortes lado a lado, sensibilidad ajustable y mapa descargable.

## Compresión (ELA)

La vista **Compresión** permite elegir la **calidad de recompresión** (50–98) y la **amplificación**. Una zona pegada brilla distinto en casi todas las calidades; un borde o un texto brilla igual en todas.

## Forense del archivo

Revisa la estructura del archivo para encontrar los datos y las piezas modificadas:

| Qué extrae | Para qué sirve |
|---|---|
| **EXIF completo y GPS** | Cámara, fechas (tomada, digitalizada, modificada), tamaño declarado, ubicación con enlace al mapa |
| **XMP** | Programa creador, fechas, **historial de edición** (acción, fecha, programa, qué cambió), **documentos combinados** (`DocumentAncestors`), `DerivedFrom`, recorte y ajustes de Camera Raw/Lightroom |
| **Bloque Photoshop (APP13)** | Versión de Photoshop, calidad de guardado, IPTC (título, autor, descripción), huella MD5 del IPTC (detecta si otro programa lo cambió), **trazados** dibujados con la pluma |
| **Imágenes escondidas** | Miniatura EXIF, miniatura de Photoshop, vistas previas MPF y JPEG añadidos. Se comparan con la imagen actual: marca en rojo las zonas que cambiaron o detecta si la imagen actual es un recorte |
| **Datos después del final** | Bytes añadidos tras el fin de la imagen (ZIP, texto, otra imagen) |
| **Tablas de cuantización** | Si se guardó con libjpeg estándar (apps, web, WhatsApp) o con tablas propias, y la calidad |

Cada hallazgo se clasifica como **fuerte**, **moderado** o **dato**. Se puede descargar: reporte JSON, XMP completo, cada imagen escondida, mapa de cambios, trazados, datos del final y una **copia sin metadatos**. El botón **Descargar esta vista** guarda la vista actual (por ejemplo, el mapa ELA).

## Ingeniería inversa del archivo

| Área | Detalle |
|---|---|
| **Metadatos** | Formato (WebP, PNG, JPEG, GIF, AVIF, BMP…), compresión, animación, bloques internos, EXIF y XMP. Calidad estimada en JPEG. |
| **Paquete de WhatsApp** | Nombre del paquete, autor, emojis, ID y enlace de la app guardados en el EXIF del sticker. |
| **App creadora** | Sticker.ly, Sticker Maker, Picsart, Canva, Photoshop, CapCut, FFmpeg, etc. |
| **Recorte** | Transparencia o fondo liso; borde suave (automático) o duro (manual). |
| **Contorno, sombra, brillo** | Grosor y color del borde de sticker, desplazamiento de la sombra. |
| **Piezas añadidas** | Figuras separadas, texto, emojis, elementos pegados encima y gráficos sobre fotos. |
| **Compresión (ELA)** | Zonas que se comprimieron distinto: pista de partes pegadas o editadas. |

Cada dato lleva su confianza: **archivo** (leído de los bytes), **medido** (calculado en píxeles) o **estimado**.

## Ejecutar en local

No necesita compilación. Debe abrirse desde un servidor (el detector descarga su modelo con `fetch`, que no funciona con `file://`):

```bash
npx serve .
# o
python -m http.server 8080
```

## Desplegar en Vercel

**Desde la web:** [vercel.com/new](https://vercel.com/new) → importar el repositorio → Framework Preset **Other**, Build Command y Output Directory vacíos → **Deploy**.

**Desde la terminal:**
```bash
npm i -g vercel
vercel --prod
```

`vercel.json` incluye URLs limpias, cabeceras de seguridad y caché larga para el modelo y el motor (se descargan una sola vez por visitante, unos 22 MB).

## Estructura

```
desarmador-stickers/
├── index.html
├── css/styles.css
├── js/app.js                 # formatos, píxeles, reporte, escáner de figuras y detector de rarezas
├── js/forense.js             # EXIF/XMP/IPTC/Photoshop, imágenes escondidas, comparación y trazados
├── js/stego.js               # esteganálisis LSB (Sample Pairs, RS, Chi²), planos de bits, extractor y lotes
├── js/clones.js              # detección de zonas clonadas (copiar y mover)
├── models/320n.onnx          # detector NudeNet 320n (12 MB)
├── vendor/
│   ├── ort.wasm.min.js       # onnxruntime-web 1.18.0
│   └── ort-wasm-simd.wasm
├── third_party/              # licencias de terceros
├── vercel.json
└── README.md
```

## Rendimiento

En una laptop, el escaneo completo (45 análisis) tarda de 5 a 8 s. En celulares de gama media puede tardar de 15 a 30 s. La primera vez descarga el modelo; después queda en la caché del navegador.

## Límites

- Las capas de una imagen exportada están fusionadas: las piezas y el orden de los pasos se **deducen**.
- En stickers animados se analiza el primer cuadro.
- WhatsApp borra los metadatos de las fotos al enviarlas.
- Las imágenes mayores de 1024 px se reducen para analizarlas.
- HEIC (iPhone) solo se abre en Safari; en otros navegadores conviértelo a JPG.

## Licencias de terceros

- **NudeNet** (modelo `320n.onnx`), de notAI-tech. El paquete en PyPI se declara MIT, pero el archivo de licencia incluido es **AGPL-3.0**. Si publicas este proyecto, revisa `third_party/NudeNet-LICENSE.txt`; con AGPL-3.0, el código del proyecto debe seguir siendo abierto.
- **onnxruntime-web** 1.18.0, de Microsoft: MIT (`third_party/onnxruntime-web-LICENSE.txt`).
