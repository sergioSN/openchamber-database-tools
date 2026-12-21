# Database Tools para OpenChamber

[English](README.md) · [Seguridad](#antes-de-conectar) · [Consultas desde el chat](#consultas-desde-una-sesión)

Explora MariaDB, MySQL, PostgreSQL y Redis desde la barra lateral de OpenChamber. Puedes importar las conexiones de PhpStorm, trabajar con varias pestañas de consultas y revisar el texto exacto que vas a compartir con una sesión.

![Consola SQL y resultados de un inventario ficticio](docs/images/console-es.png)

## Instalación

Utiliza **OpenChamber Web 2.11.1 o posterior** en un servidor de confianza y un contexto seguro del navegador (localhost o HTTPS).

1. Abre **Configuración → Extensiones → Añadir extensión**. Pega `https://github.com/sergioSN/openchamber-database-tools.git` o selecciona el ZIP compilado `openchamber-database-tools.zip`.
2. Revisa y autoriza el servicio incluido. Ejecuta código en el equipo que aloja OpenChamber y usa su red. El repositorio de Git incluye los archivos compilados.
3. Entra en **Páginas → Database Tools**. Elige **Importar desde PhpStorm** o **Nueva conexión**. El importador incluye un ejemplo para probar el flujo sin acceder a ninguna base.

## Antes de conectar

**Usa una cuenta específica de solo lectura**, sobre todo en preproducción y producción. Restringe los esquemas, las columnas sensibles, las funciones ejecutables y las ACL de Redis. Reserva otra cuenta con permisos mínimos para editar en desarrollo. Es fundamental que el servidor sea de confianza, que clasifiques bien los perfiles y que limites los permisos en cada base.

| Dónde ejecutas OpenChamber | Qué conviene comprobar |
| --- | --- |
| WSL o macOS con Docker | Usa el puerto publicado en el equipo. Por ejemplo, `127.0.0.1:13306` para un contenedor que expone el 3306. Verifica que WSL alcance ese puerto. Dentro de un contenedor, localhost pertenece al propio contenedor. |
| Intranet por VPN | Comprueba el DNS y las rutas **desde el equipo donde se ejecuta OpenChamber**. La VPN del dispositivo donde tienes el navegador puede ser insuficiente. |
| Servidor remoto | Accede por HTTPS con autenticación. Su localhost apunta al servidor remoto. Configura una ruta privada o un túnel bajo tu control. Evita exponer el puerto de la base a internet. |

Activa **TLS** cuando sea posible, sobre todo a través de la red. El entorno del servidor debe confiar en el certificado. Sin TLS para la base, las credenciales y los resultados pueden viajar sin cifrar aunque el navegador use HTTPS. El controlador de MySQL puede rechazar la autenticación inicial sin TLS. La extensión mantiene la verificación del certificado y desactiva la recuperación insegura de claves públicas.

### Importación y contraseñas

Selecciona `.idea/dataSources.xml` junto con `.idea/dataSources.local.xml`, si existe. Para las conexiones globales, busca `options/dataSources.xml` en el directorio de configuración del IDE. También puedes pegar XML. El navegador combina los registros por UUID y muestra los destinos. Revisa los entornos sugeridos, selecciona el ámbito global o del proyecto y desmarca las conexiones que quieras omitir. Antes de conectar, compara el servidor, usuario, TLS y entorno con PhpStorm.

![Vista previa de una importación con perfiles ficticios](docs/images/import-es.png)

El importador admite URL TCP de un solo servidor. Omite motores incompatibles y configuraciones SSH que reconoce. Descarta las credenciales de las URL, las opciones del controlador y las etiquetas de contraseña. No accede al llavero del IDE, no importa claves privadas, no recrea túneles ni resuelve variables. Completa los usuarios que falten. Evita poner secretos en nombres, carpetas u otros metadatos. Cada importación admite hasta 4 MB y 500 conexiones.

- **Conectar** comprueba el destino y abre el explorador. La contraseña del formulario **Probar conexión** se usa solo para esa prueba.
- De forma predeterminada, la contraseña se mantiene en el panel activo. Para conservarla, selecciona **Guardar en bóveda cifrada en este dispositivo** al conectar. Utiliza una contraseña maestra única de al menos 12 caracteres. No hay clave de recuperación.
- El panel utiliza Web Crypto con PBKDF2-SHA-256 (600.000 iteraciones), sal aleatoria de 16 bytes y AES-256-GCM con un vector de 12 bytes nuevo en cada cifrado. Cada contraseña está ligada al perfil, destino, usuario, base, TLS, ámbito y entorno. Si cambias esos datos, se elimina la contraseña guardada. También puedes usar **Olvidar contraseña**. El candado borra las credenciales activas y las consolas. El panel se bloquea tras diez minutos de inactividad.
- La contraseña maestra se queda en el navegador. La contraseña de la base viaja al servicio a través de OpenChamber en cada petición. Confía solo en servidores, navegadores, programas y actualizaciones que controles. Un servidor comprometido puede observar las peticiones. Evita registrar sus cuerpos.
- Los metadatos de los perfiles se guardan en claro en el almacenamiento de dispositivo de OpenChamber en este navegador. Solo se cifran las contraseñas guardadas. El conjunto ocupa como máximo 64 KiB. Si el almacenamiento no está disponible, los perfiles son temporales y otros paneles no pueden verlos. Un cambio de navegador, servidor o instalación puede impedir el acceso a los datos guardados. Conserva una copia independiente de tus credenciales.

## Explorar y editar

Pulsa una tabla para ver sus datos o el icono de columnas para consultar su estructura. Con **Ctrl/⌘ + Intro** ejecutas la selección o el contenido de la consola. Usa **+** para abrir otra pestaña. Puedes copiar los resultados visibles como JSON o CSV. Las pestañas y los resultados son temporales y se descartan al cambiar de perfil.

- SQL acepta una única sentencia `SELECT` o `WITH` de lectura, sin comentarios. El filtro es conservador y puede rechazar consultas válidas. Cada lectura usa una transacción de solo lectura. Un filtro de texto no puede garantizar el comportamiento de las funciones o extensiones instaladas. Aplica permisos, tiempos máximos y límites de recursos en el servidor.
- En Redis puedes buscar claves con un patrón y pulsar Intro. Se admiten cadenas, hashes, conjuntos, conjuntos ordenados y listas. La consola acepta `PING`, `GET`, `HGET`, `TYPE`, `TTL`, `PTTL`, `STRLEN`, `LLEN`, `HLEN`, `SCARD`, `ZCARD`, `EXISTS` y `XLEN` con argumentos simples separados por espacios. Para leer cadenas se usan `GETRANGE` y `EXISTS`. Se omiten las claves binarias.
- Se muestran hasta 100 filas, 16.384 caracteres por celda y aproximadamente 1,5 MB de filas. El controlador aún puede recibir valores individuales de gran tamaño. Acota las columnas y filas en origen. El recorrido de claves de Redis puede repetir u omitir elementos si hay cambios concurrentes.
- Todas las conexiones comienzan en modo de solo lectura. **Permitir edición** solo aparece en **Desarrollo** y **Test** en vistas compatibles. Pulsa una celda que no sea clave primaria o una cadena existente de Redis, revisa el destino y el valor anterior y pulsa **Confirmar cambio**. La consola rechaza la escritura libre. SQL requiere una clave primaria y una tabla transaccional (InnoDB para MariaDB y MySQL). Se bloquea la fila y se comprueba el valor anterior. Redis usa `WATCH` y conserva el TTL. Los disparadores pueden tener efectos adicionales. Si se agota el tiempo, vuelve a cargar los datos antes de reintentar.

El entorno es una etiqueta que tú controlas para prevenir errores. Por sí sola no impide que un cliente malicioso intente escribir. Quien controle el servidor tiene acceso a su red. Evita las instalaciones compartidas o de terceros sin garantías de confianza.

## Consultas desde una sesión

Pídele al agente **«Usa DatabaseQuery para pedirme que ejecute SELECT 1 AS ok»**. Los agentes compatibles con los bloques de interfaz de OpenChamber pueden incluir lo siguiente en una respuesta.

```openui-lang
root = Stack([lookup])
lookup = DatabaseQuery("SELECT 1 AS ok")
```

Elige una conexión guardada en el bloque, revisa o modifica la consulta propuesta, introduce las credenciales en el bloque y pulsa **Ejecutar consulta**. El agente no puede elegir el perfil ni iniciar la consulta a través del bloque. Revisa los resultados y elimina datos sensibles o texto no fiable antes de pulsar **Compartir con la sesión**. Se envían hasta 2.000 caracteres a la sesión y a su modelo. También puedes rechazar la petición. La propuesta del agente ya forma parte del chat. Nunca pegues contraseñas en la conversación. El bloque no permite editar la base.

## Desarrollo

Usa Node 24 (24.14 o posterior) y pnpm 12.30.1. El repositorio fija la revisión de [ai-de-harness](.harness-lock.json).

```sh
pnpm install --frozen-lockfile
pnpm run lint
pnpm run bundle
pnpm run test:db
```

El empaquetado ejecuta las pruebas unitarias, compila el panel y el servicio, aplica el validador oficial del SDK al repositorio y a la extensión preparada, y comprueba el ZIP. Genera `dist/openchamber-database-tools.zip` y `dist/SHA256SUMS`. Las pruebas de bases requieren Bash, Docker y OpenSSL. Usan puertos locales temporales y contenedores desechables de MariaDB 11.4, MySQL 8.4 con TLS de prueba, PostgreSQL 17 y Redis 7.

```sh
export OPENCHAMBER_BIN=/ruta/absoluta/a/openchamber
export CHROME_BIN=/ruta/absoluta/a/chromium
pnpm run test:web
TEST_LOCALE=es WEB=1 pnpm run test:db
```

Las pruebas web instalan el ZIP en un perfil aislado. La prueba combinada también consulta y modifica datos desechables desde la interfaz. Para probar el bloque de chat se simula el anfitrión del SDK y se registra el texto exacto que envía, sin contactar con un modelo.

[MIT](LICENSE) · [Licencias del software incluido](NOTICE)
