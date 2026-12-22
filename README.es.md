# Database Tools para OpenChamber

[English](README.md) · [Amazon RDS y Aurora](#amazon-rds-y-aurora) · [BigQuery y SSO de Google](#bigquery-y-sso-de-google) · [Seguridad](#antes-de-conectar) · [Consultas desde el chat](#consultas-desde-una-sesión)

Explora MariaDB, MySQL, PostgreSQL, Redis y BigQuery desde la barra lateral de OpenChamber. Conecta con Amazon RDS y Aurora mediante el endpoint de la base. Puedes importar las conexiones de PhpStorm, trabajar con varias pestañas de consultas y revisar el texto exacto que vas a compartir con una sesión.

![Consola SQL y resultados de un inventario ficticio](docs/images/console-es.png)

## Instalación

Utiliza **OpenChamber Web 2.11.1 o posterior** en un servidor de confianza y un contexto seguro del navegador (localhost o HTTPS).

1. Abre **Configuración → Extensiones → Añadir extensión**. Pega `https://github.com/sergioSN/openchamber-database-tools.git` o selecciona el ZIP compilado `openchamber-database-tools.zip`.
2. Revisa y autoriza el servicio incluido. Ejecuta código en el equipo que aloja OpenChamber y usa su red. El repositorio de Git incluye los archivos compilados. La integración con Google requiere un permiso de red desde la versión 0.2.0. Revísalo al instalar o actualizar. Puedes usar los otros motores sin iniciar sesión en Google.
3. Entra en **Páginas → Database Tools**. Elige **Importar desde PhpStorm** o **Nueva conexión**. El importador incluye un ejemplo para probar el flujo sin acceder a ninguna base.

## Antes de conectar

**Usa una cuenta específica de solo lectura**, sobre todo en preproducción y producción. Restringe los esquemas, las columnas sensibles, las funciones ejecutables y las ACL de Redis. Reserva otra cuenta con permisos mínimos para editar en desarrollo. Es fundamental que el servidor sea de confianza, que clasifiques bien los perfiles y que limites los permisos en cada base.

| Dónde ejecutas OpenChamber | Qué conviene comprobar |
| --- | --- |
| WSL o macOS con Docker | Usa el puerto publicado en el equipo. Por ejemplo, `127.0.0.1:13306` para un contenedor que expone el 3306. Verifica que WSL alcance ese puerto. Dentro de un contenedor, localhost pertenece al propio contenedor. |
| Intranet por VPN | Comprueba el DNS y las rutas **desde el equipo donde se ejecuta OpenChamber**. La VPN del dispositivo donde tienes el navegador puede ser insuficiente. |
| Servidor remoto | Accede por HTTPS con autenticación. Su localhost apunta al servidor remoto. Configura una ruta privada o un túnel bajo tu control. Evita exponer el puerto de la base a internet. |

Activa **TLS** cuando sea posible, sobre todo a través de la red. El servicio verifica los certificados con las autoridades de confianza del servidor o con las raíces de RDS incluidas para los endpoints compatibles de AWS. Sin TLS para la base, las credenciales y los resultados pueden viajar sin cifrar aunque el navegador use HTTPS. El controlador de MySQL puede rechazar la autenticación inicial sin TLS. La extensión mantiene la verificación del certificado y desactiva la recuperación insegura de claves públicas.

### Importación y contraseñas

Selecciona `.idea/dataSources.xml` junto con `.idea/dataSources.local.xml`, si existe. Para las conexiones globales, busca `options/dataSources.xml` en el directorio de configuración del IDE. También puedes pegar XML. El navegador combina los registros por UUID y muestra los destinos. Revisa los entornos sugeridos, selecciona el ámbito global o del proyecto y desmarca las conexiones que quieras omitir. Antes de conectar, compara el servidor, usuario, TLS y entorno con PhpStorm.

![Vista previa de una importación con perfiles ficticios](docs/images/import-es.png)

El importador admite URL TCP de un solo servidor. Omite motores incompatibles y configuraciones SSH que reconoce. Descarta las credenciales de las URL, las opciones del controlador y las etiquetas de contraseña. No accede al llavero del IDE, no importa claves privadas, no recrea túneles ni resuelve variables. Completa los usuarios que falten. Evita poner secretos en nombres, carpetas u otros metadatos. Cada importación admite hasta 4 MB y 500 conexiones.

- **Conectar** comprueba el destino y abre el explorador. La contraseña del formulario **Probar conexión** se usa solo para esa prueba.
- De forma predeterminada, la contraseña se mantiene en el panel activo. Para conservarla, selecciona **Guardar en bóveda cifrada en este dispositivo** al conectar. Utiliza una contraseña maestra única de al menos 12 caracteres. No hay clave de recuperación.
- El panel utiliza Web Crypto con PBKDF2-SHA-256 (600.000 iteraciones), sal aleatoria de 16 bytes y AES-256-GCM con un vector de 12 bytes nuevo en cada cifrado. Cada contraseña está ligada al perfil, destino, usuario, base, TLS, ámbito y entorno. Si cambias esos datos, se elimina la contraseña guardada. También puedes usar **Olvidar contraseña**. El candado borra las credenciales activas y las consolas. El panel se bloquea tras diez minutos de inactividad.
- La contraseña maestra se queda en el navegador. La contraseña de la base viaja al servicio a través de OpenChamber en cada petición. Confía solo en servidores, navegadores, programas y actualizaciones que controles. Un servidor comprometido puede observar las peticiones. Evita registrar sus cuerpos.
- Los metadatos de los perfiles se guardan en claro en el almacenamiento de dispositivo de OpenChamber en este navegador. Solo se cifran las contraseñas guardadas. El conjunto ocupa como máximo 64 KiB. Si el almacenamiento no está disponible, los perfiles son temporales y otros paneles no pueden verlos. Un cambio de navegador, servidor o instalación puede impedir el acceso a los datos guardados. Conserva una copia independiente de tus credenciales.

## Amazon RDS y Aurora

Database Tools usa **el usuario y la contraseña de la base de datos**. Puedes crear la conexión o importar desde PhpStorm una URL JDBC de un solo servidor. También admite `jdbc:aws-wrapper:` con un motor compatible y un endpoint de AWS. La extensión no lee las credenciales de AWS del servidor. Esta versión tampoco incluye detección automática de instancias, inicio de sesión con AWS IAM Identity Center (SSO) ni generación de tokens de IAM para la base de datos.

| Base de datos | Elige en **Motor → Amazon RDS / Aurora** | Puerto habitual |
| --- | --- | --- |
| RDS para PostgreSQL o Aurora PostgreSQL | AWS · PostgreSQL | 5432 |
| RDS para MySQL o Aurora MySQL | AWS · MySQL | 3306 |
| RDS para MariaDB | AWS · MariaDB | 3306 |

1. En la consola de RDS, copia el endpoint de **Conectividad y seguridad**. Para informes, elige el endpoint de lectura del clúster si está disponible y usa una cuenta con permisos de solo lectura.
2. Comprueba que **el equipo que ejecuta OpenChamber** resuelve ese nombre y alcanza el puerto de la base. Para una VPC privada, usa una ruta privada o una VPN autorizada. Limita el grupo de seguridad al origen y al puerto necesarios. Mantén la base privada.
3. Abre **Nueva conexión** y elige el motor. Pega solo el nombre DNS completo en **Endpoint**. Introduce el puerto real por separado, la base, el usuario y el entorno. El formulario reconoce los dominios compatibles de AWS aunque empieces con el motor SQL habitual. Revisa el tipo de endpoint y la región que muestra.
4. **Probar conexión** borra la contraseña de prueba. **Guardar** conserva el perfil. Pulsa **Conectar**, introduce la contraseña de la base y, si quieres, usa la bóveda cifrada. Prueba `SELECT 1 AS ok` antes de explorar tablas.

**Solo lectura.** Tanto el panel como el servicio impiden editar en los endpoints de lectura del clúster (`cluster-ro-`), incluso en desarrollo y test. AWS puede dirigir ese endpoint al nodo de escritura si faltan réplicas. Los demás endpoints mantienen las reglas habituales de edición con confirmación. Limita siempre los permisos en la propia base.

**TLS.** Los endpoints de AWS reconocidos exigen un certificado válido que coincida con el nombre del servidor, incluso en perfiles antiguos con TLS desactivado. El servicio incluye las [raíces de RDS para las regiones comerciales](https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem). RDS Proxy, GovCloud y China dependen de las autoridades de confianza del entorno del servidor. Si falla la verificación, revisa el nombre oficial y los requisitos de certificados de [RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.SSL.html) o [Aurora](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/UsingWithRDS.SSL.html). Las IP, los alias DNS propios y los túneles que usan localhost quedan fuera de la detección de AWS y de la protección específica de los endpoints de lectura.

## BigQuery y SSO de Google

**Usa una instancia privada de OpenChamber para un solo usuario.** Todos los perfiles de BigQuery y los navegadores de esa instancia comparten la cuenta de Google vinculada. En un servidor remoto, usa una instancia por persona. Bloquear el panel borra el contenido de la consola y mantiene la integración con Google conectada.

### Configura Google una vez por instalación

1. Activa la API de BigQuery. Como punto de partida, concede [BigQuery Data Viewer](https://docs.cloud.google.com/bigquery/docs/access-control) sobre los conjuntos de datos elegidos y BigQuery Job User sobre el proyecto de facturación. Limita el acceso a vistas, funciones y datos externos. El conjunto de datos elegido se usa por defecto en SQL. Google IAM determina lo que puede leer la cuenta.
2. En **Configuración → Integraciones → Google BigQuery**, copia el URI de redirección. En [Google Auth Platform](https://console.cloud.google.com/auth/clients), configura la audiencia y crea un cliente OAuth de tipo **Aplicación web**. Registra el URI exacto, incluido el puerto y `/api/guests/database-tools/oauth/callback`. Usa la dirección con la que abres cada instalación en el navegador. En un servidor remoto usa HTTPS. Si hay un proxy inverso, comprueba el dominio y el protocolo que reenvía.
3. Guarda el ID y el secreto del cliente en los ajustes de la integración de OpenChamber. En **Database Tools → Nueva conexión → BigQuery**, pulsa **Iniciar sesión con Google**. Si usas una cuenta gestionada, Google puede redirigirte al SSO de tu empresa. El administrador podría tener que autorizar la aplicación.
4. Introduce un nombre y el ID del proyecto de datos. El proyecto de facturación predeterminado es el mismo. Deja vacío el conjunto de datos para explorar los disponibles o introduce su ID. Usa la ubicación correspondiente, como `EU` o `us-central1`, o deja que BigQuery la deduzca. **Probar conexión** comprueba el acceso a los metadatos. Guarda y conecta. Los perfiles de BigQuery se crean manualmente, por separado de la importación de PhpStorm.

OpenChamber gestiona OAuth con PKCE. La extensión solicita `cloud-platform.read-only`, un permiso de lectura que abarca servicios de Google Cloud, y usa el proxy de OpenChamber para `https://bigquery.googleapis.com`. El panel recibe el estado de conexión y los resultados. OpenChamber Web 2.11.1 guarda las credenciales OAuth en un archivo del servidor con permisos solo para el propietario, fuera de la bóveda cifrada de contraseñas de bases de datos. Protege ese directorio y sus copias de seguridad. La extensión no cifra las credenciales OAuth de ese archivo. La integración solicita acceso en línea. Cuando caduque, vuelve a iniciar sesión. Pulsa **Desconectar Google** en un perfil para desconectar todos los perfiles de BigQuery de ese servidor. Para retirar el permiso en Google, revócalo desde tu cuenta de Google.

### Revisa una consulta

- La exploración de conjuntos de datos, tablas, columnas y páginas de tablas físicas usa lecturas de metadatos y datos sin lanzar un trabajo de consulta. Para leer una vista, usa una consulta.
- Prueba `SELECT 1 AS ok`. **Estimar** envía el SQL a Google para una [simulación](https://docs.cloud.google.com/bigquery/docs/running-queries#dry-run). Comprueba el SQL, el proyecto de facturación, la estimación y el límite. Después pulsa **Confirmar y ejecutar**. Si otro panel cambia la conexión guardada o su límite, vuelve a abrir el panel o la sesión para revisar los ajustes. BigQuery se mantiene en solo lectura incluso en desarrollo y test. Se bloquean algunas sentencias válidas, incluidas las funciones con nombre cualificado.
- El límite inicial es de **100 MiB por consulta**, ajustable entre 1 y 10.240 MiB por perfil. Si la estimación está incompleta o supera el límite, se detiene la ejecución. El trabajo también envía `maximumBytesBilled`. Los bytes leídos pueden diferir de los facturados. El límite se aplica a una consulta y no cubre el gasto total ni otros cargos. Usa también los [controles de costes de Google Cloud](https://docs.cloud.google.com/bigquery/docs/best-practices-costs).
- Los resultados muestran la primera página, con un máximo de 100 filas y 200 columnas. En tablas muy anchas, selecciona menos columnas. Si se agota el tiempo, bloqueas el panel o te desconectas, el trabajo puede seguir en curso. Comprueba el historial de BigQuery antes de reintentar.

Si necesitas volver a la versión 0.1.x, elimina antes los perfiles de BigQuery. Las versiones anteriores no pueden cargar espacios de trabajo que incluyen este motor.

## Explorar y editar

Pulsa una tabla para ver sus datos o el icono de columnas para consultar su estructura. Usa **Ctrl/⌘ + Intro** con una selección o con toda la consola. En BigQuery se solicita una estimación. Usa **+** para abrir otra pestaña. Puedes copiar los resultados visibles como JSON o CSV. Las pestañas y los resultados son temporales y se descartan al cambiar de perfil.

- MariaDB, MySQL y PostgreSQL aceptan una única sentencia `SELECT` o `WITH` de lectura, sin comentarios. El filtro es conservador y puede rechazar consultas válidas. Cada lectura usa una transacción de solo lectura. Un filtro de texto no puede garantizar el comportamiento de las funciones o extensiones instaladas. Aplica permisos, tiempos máximos y límites de recursos en el servidor.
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

Elige un perfil guardado en el bloque y revisa o modifica la consulta propuesta. Para BigQuery, vincula Google en el panel, pulsa **Estimar** en el bloque y confirma el coste. Para los demás motores, introduce las credenciales en el bloque y pulsa **Ejecutar consulta**. El agente no puede elegir el perfil ni iniciar la consulta a través del bloque. Revisa los resultados y elimina datos sensibles o texto no fiable antes de pulsar **Compartir con la sesión**. Se envían hasta 2.000 caracteres a la sesión y a su modelo. También puedes rechazar la petición. La propuesta del agente ya forma parte del chat. Nunca pegues contraseñas en la conversación. El bloque no permite editar la base.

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

Las pruebas web instalan el ZIP en un perfil aislado. Un proveedor de prueba simula el consentimiento de Google, el intercambio de tokens y las respuestas de BigQuery. OpenChamber procesa el retorno real de OAuth. Estas pruebas no requieren credenciales de Google y dejan sin verificar los permisos reales, la facturación y el SSO corporativo. La prueba combinada también consulta y modifica datos desechables desde la interfaz. Para probar el bloque de chat se simula el anfitrión del SDK y se registra el texto exacto que envía, sin contactar con un modelo.

Las pruebas usan nombres de AWS ficticios. El servicio de prueba los redirige al equipo local y comprueba rechazos de TLS y una conexión simulada a un proxy. Estas pruebas no verifican la conexión con recursos reales de AWS. Cuando AWS actualice el [paquete global de certificados](https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem), revisa las raíces públicas, sustituye el PEM en `src/service/rds-roots.mjs`, actualiza la huella y el recuento en `tests/rds.test.mjs` y repite la compilación y las pruebas de integración. El servicio nunca descarga certificados raíz durante el uso.

[MIT](LICENSE) · [Licencias del software incluido](NOTICE)
