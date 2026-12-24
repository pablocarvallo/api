# domesticas-api

Función de las apps domésticas, publicada en **https://domesticas-api.vercel.app** (Vercel, proyecto
`domesticas-api`). Es la única que tiene el token de GitHub: las apps, Atajos y los widgets entran con su propia
llave, que se puede revocar sin tocar nada más. Los datos viven en el repositorio privado `pablocarvallo/datos`.

## Rutas

| Ruta | Para qué | Llave |
| --- | --- | --- |
| `GET /api/estado` | Revisar que la función está publicada y tiene el token | Ninguna |
| `POST /api/aviso` | Atajos entrega un correo de aviso: `{ "fuente": "bancochile" \| "copec", "asunto": "…", "texto": "…" }`. Queda en `avisos/AAAA-MM/<huella>.json`; si ese correo ya llegó, responde 200 con `repetido`. Finanzas envía por aquí el texto que se pega en FAN, Master o Copec («Pegar aviso», con `asunto` vacío) | Atajos o dispositivo |
| `GET /api/datos?archivo=…` | Leer un archivo de datos: `{ contenido, sha }` | Dispositivo |
| `GET /api/datos?carpeta=movimientos` | Meses con movimientos | Dispositivo |
| `PUT /api/datos?archivo=…` | Guardar `{ contenido, sha, mensaje }`; responde 409 si otro dispositivo lo cambió antes | Dispositivo |
| `GET /api/resumen` | Saldos, últimos movimientos, sábanas y alertas | Dispositivo o widget |
| `POST /api/emparejar` | Canjear un código de un solo uso por una llave | Ninguna (el código) |
| `GET /api/lecturas?vista=biblioteca` | Goodreads para la pestaña Lecturas de Consulta: leyendo, quiero leer, leídos, perfil y desafíos (copia de 10 minutos; `&nuevo=1` lee de nuevo). También `vista=buscar&q=…` y `vista=libro&id=…`. Lee las páginas públicas con `lib/goodreads.js`, que viene de pablocarvallo/lecturas | Dispositivo |
| `DELETE /api/datos?archivo=regalos/fotos/<id>.json` | Borrar una foto de Regalos (solo esas fotos se pueden borrar) | Dispositivo |
| `GET /api/vista-previa?url=…` | Regalos: nombre, tienda, precio en pesos y foto (data URL) de un producto a partir de su link. Lee las etiquetas Open Graph y los datos de producto (JSON-LD); solo sitios públicos por http o https, revisando cada redirección. Si la tienda no deja leer la página responde 502 y la app pide la foto a mano | Dispositivo o link de Regalos |
| `GET /api/regalos` | Regalos compartido (Pablo, Flor, Piti y Emi): lo que ve quien llama: `{ yo, admin, comun, mios, deseos }`. `comun` = cumpleaños y ocasiones (`regalos/comun.json`), `mios` = su archivo (`regalos/<persona>.json`) y `deseos` = las ideas que cada una de las otras anotó para sí misma, con `tomada` si otra persona ya decidió regalarla (sin decir quién). Lo que alguien anota para otra persona solo lo ve quien lo anotó. La primera vez arma los archivos desde `regalos.json` (versión 1.0) | Link de Regalos o dispositivo (= Pablo) |
| `PUT /api/regalos?archivo=mios\|comun` | Guardar `{ contenido, sha, mensaje }` del archivo propio o del común; 409 si cambió entretanto | Link de Regalos o dispositivo |
| `GET/PUT/DELETE /api/regalos?foto=<id>` | Fotos en `regalos/fotos/<persona>/<id>.json`: se ven las propias y las de las listas de deseos (`&autor=<persona>`); se crean una vez y solo las borra su dueño | Link de Regalos o dispositivo |
| `GET /api/regalos?enlaces=1`, `POST /api/regalos?enlace=<persona>` | Links personales de Regalos: verlos o crear uno nuevo (el anterior deja de valer). La llave queda en `dispositivos.json` (tipo `regalos`, con su persona) y el link en `regalos/enlaces.json` | Dispositivo (Pablo) |
| `GET /api/calendario?desde=AAAA-MM-DD&hasta=AAAA-MM-DD` | App Calendario: eventos del calendario Casa por día, con hora en la zona de Chile: `{ conectado, nombre, leido, eventos: [{ fecha, hora, fin, todoElDia, titulo, lugar }] }`. Lee el calendario publicado (iCloud, Google u Outlook) cuyo link está en `calendario.json` de datos; despliega repeticiones, fechas quitadas y cambios de una sola fecha. Copia de 5 minutos (`&nuevo=1` lee de nuevo); rango de hasta 1.200 días | Dispositivo |
| `PUT /api/calendario` con `{ url }` | Conectar el calendario Casa: revisa que el link (`webcal://…icloud.com/published/…`) entregue un calendario y lo guarda en `calendario.json`. El link no se devuelve nunca | Dispositivo |
| `DELETE /api/calendario` | Desconectar: borra `calendario.json` | Dispositivo |
| `GET /api/cron` | Lo llama Vercel Cron: a las 9 y a las 12 de Chile pide a `datos` que envíe el aviso de Casa (una vez por día y aviso) | Ninguna |
| `/emparejar.html` | Página para canjear el código | — |

La llave va en el encabezado `Authorization: Bearer <llave>`. Archivos permitidos: `cuentas`, `pagos`, `creditos`,
`gastos-medicos`, `mesadas`, `ciclos`, `rutinas`, `maletas`, `cartelera`, `regalos`, `ahorro`, `resumen` y `salud` (`.json`),
`movimientos/AAAA-MM.json` y las fotos de Regalos, `regalos/fotos/<id>.json` (`{ tipo, datos }` en base64, hasta 600 KB;
se crean sin sha y no se cambian). `resumen.json` y `salud.json` solo se leen: los calculan las tareas de `datos`.

## Configuración en Vercel

- Variable `GITHUB_TOKEN` (tipo Secret, Production): token de grano fino solo para `pablocarvallo/datos`, con
  Contents en lectura y escritura (Issues ya no se usa). Vence el 23/11/2027 o en la fecha que se haya elegido: renovarlo antes y
  reemplazar el valor.
- Opcional: `DATOS_REPO` si el repositorio de datos cambia de nombre.

## Emparejar un dispositivo

1. En `pablocarvallo/datos`: **Actions → Llaves → Run workflow**, con acción `crear`, un nombre y el tipo
   (`dispositivo` para una app, `atajos` para la automatización de avisos, `widget` para un widget). Los links
   personales de Regalos (tipo `regalos`, solo sirven para Regalos) los crea Pablo desde Regalos → Ajustes.
2. Abrir la ejecución: el código aparece en su resumen. Vale 15 minutos.
3. Canjearlo en https://domesticas-api.vercel.app/emparejar.html y copiar la llave donde corresponda.
4. Para quitar una llave: misma tarea, acción `revocar` con su id.

## Conectar Atajos (avisos de cargo)

Durante el mes de convivencia, la automatización sigue enviando cada correo al buzón antiguo (para FAN, Master y
Copec) y **además** a esta función. En cada automatización de Mail (Banco de Chile y Copec Pay) se agrega al final
la acción **Obtener contenido de la URL**:

- URL: `https://domesticas-api.vercel.app/api/aviso`
- Método: `POST`
- Encabezados: `Authorization` = `Bearer ` y la llave de tipo `atajos`
- Cuerpo de la solicitud: JSON con tres campos de texto: `fuente` (`bancochile` o `copec`), `asunto` (el asunto
  del correo) y `texto` (el contenido del correo)

Las dos automatizaciones se activan con cada correo reenviado desde la cuenta propia, así que cada correo llega dos
veces. La función guarda cada aviso con la huella de su asunto y texto, y la segunda vez lo reconoce y no lo guarda.
Los avisos no se dejan como issues para que GitHub no mande un correo por cada uno.

## Pruebas

`node --test pruebas/*.test.mjs` (con un GitHub falso en memoria).
