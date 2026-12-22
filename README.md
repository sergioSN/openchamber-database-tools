# Database Tools for OpenChamber

[Español](README.es.md) · [Amazon RDS and Aurora](#amazon-rds-and-aurora) · [BigQuery and Google SSO](#bigquery-and-google-sso) · [Security notes](#before-connecting) · [Session queries](#ask-from-a-session)

Browse MariaDB, MySQL, PostgreSQL, Redis and BigQuery from the OpenChamber sidebar. Connect to Amazon RDS and Aurora using the database endpoint. Import connections from PhpStorm, open several query tabs and review the exact text you send back to an agent.

![SQL console and result grid with sample inventory](docs/images/console.png)

## Install

Use **OpenChamber Web 2.11.1 or later** with a trusted host and a secure browser context (localhost or HTTPS).

1. Open **Settings → Extensions → Add extension**. Paste `https://github.com/sergioSN/openchamber-database-tools.git` or select the built `openchamber-database-tools.zip`.
2. Review and approve the bundled service. It runs code on the machine hosting OpenChamber and uses its network access. The Git checkout includes the built files. The Google integration requires a network permission introduced in 0.2.0. Review it when installing or updating. You can use the other drivers without signing in to Google.
3. Open **Pages → Database Tools**. Choose **Import from PhpStorm** or **New connection**. An example in the import dialog lets you try the workflow without contacting any database.

## Before connecting

**Use a dedicated read-only database account**, especially in staging and production. Limit schemas, sensitive columns, executable functions and Redis ACLs. Use a separate, narrowly scoped account for development edits. A trusted server, a correctly classified profile and database permissions are essential.

| Where OpenChamber runs | What to check |
| --- | --- |
| WSL or macOS with Docker | Use a published host port, for example `127.0.0.1:13306` for a container exposing port 3306. Check reachability from WSL. Inside a container, localhost belongs to that container. |
| An intranet via VPN | Check DNS and routing **from the OpenChamber host**. A VPN on the browser device alone may be insufficient. |
| A remote server | Use an authenticated HTTPS deployment. Its localhost points to the remote host. Use a private route or a tunnel you manage. Avoid exposing a database port to the internet. |

Enable **TLS** when supported, especially across a network. The service verifies certificates using the host runtime’s trust store or the bundled RDS roots for supported AWS endpoints. Without database TLS, the connection to the database can expose credentials and results even if the browser uses HTTPS. The MySQL driver can refuse initial authentication without TLS. No insecure public key retrieval or certificate bypass is enabled.

### Import and passwords

Select the project’s `.idea/dataSources.xml` together with `.idea/dataSources.local.xml`, if present. For global data sources, look for `options/dataSources.xml` in the IDE configuration directory. You can also paste XML. The browser pairs records by UUID, previews addresses and lets you change suggested environments, choose a project or global scope, and uncheck entries. Confirm the host, user, TLS and environment against PhpStorm before connecting.

![Import preview with synthetic profiles](docs/images/import.png)

The importer understands single-host TCP URLs. It skips unsupported drivers and recognized SSH configurations. It discards URL credentials, driver options and password elements. It does not read the IDE keychain, import private keys, recreate tunnels or resolve variables. Supply missing usernames manually. Keep secrets out of names, folders and other metadata. Limit imports to 4 MB and 500 sources.

- **Connect** checks the destination and opens the explorer. The password in **Test connection** is only used for that test.
- By default a password is held in the active panel. Select **Save in encrypted vault on this device** when connecting to persist it. Choose a unique master passphrase of at least 12 characters. There is no recovery key.
- The panel uses Web Crypto with PBKDF2-SHA-256 (600,000 iterations), a random 16-byte salt and AES-256-GCM with a fresh 12-byte IV for each encryption. A saved password is bound to the profile, endpoint, user, database, TLS, scope and environment. Changing those settings removes it. **Forget password** removes the saved entry. The lock button clears active credentials and consoles. The panel locks after ten idle minutes.
- The master passphrase stays in the extension frame. The database password goes to the local service through OpenChamber on each request. Trust the server, browser, other software running there and extension updates. A compromised host can observe requests. Avoid logging request bodies.
- Profile metadata is readable in this browser’s OpenChamber device storage. Only saved passwords are encrypted. The workspace shares a 64 KiB limit. With device storage unavailable, profiles are temporary and unavailable in other frames. Changing browser, server identity or installation can make saved data inaccessible. Keep an independent backup of your credentials.

## Amazon RDS and Aurora

Database Tools uses a **database username and password**. You can connect directly or import a single-host JDBC URL from PhpStorm, including `jdbc:aws-wrapper:` URLs with a supported engine and an AWS endpoint. The extension does not discover instances, sign in through AWS IAM Identity Center (SSO), generate IAM database tokens or read AWS credentials from the host.

| Database | Choose under **Driver → Amazon RDS / Aurora** | Usual port |
| --- | --- | --- |
| RDS for PostgreSQL or Aurora PostgreSQL | AWS · PostgreSQL | 5432 |
| RDS for MySQL or Aurora MySQL | AWS · MySQL | 3306 |
| RDS for MariaDB | AWS · MariaDB | 3306 |

1. In the RDS console, copy the endpoint from **Connectivity & security**. For reporting, prefer a cluster reader endpoint and a dedicated account with read-only grants.
2. Check that the **machine running OpenChamber** can resolve that name and reach the database port. For a private VPC, use an approved private route or VPN. Restrict the security group to the required source and port. Keep the database private.
3. Open **New connection** and select the driver. Paste only the full DNS name in **Endpoint**. Enter the actual port separately, then the database, user and environment. The form recognizes supported AWS addresses even if you start with the regular SQL driver. Check the endpoint type and region it shows.
4. **Test connection** clears the test password. **Save** stores the profile. Choose **Connect**, enter your database password and optionally use the encrypted vault. Try `SELECT 1 AS ok` before browsing tables.

**Read access.** The panel and service keep cluster reader endpoints (`cluster-ro-`) read-only, even for development and test. A reader endpoint may route to a writer when no readers are available. Other endpoints retain the standard rules for confirmed edits. Always enforce access in the database itself.

**TLS.** Recognized AWS endpoints require a valid certificate and matching hostname, including older profiles with TLS turned off. The service includes the [commercial RDS roots](https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem). RDS Proxy, GovCloud and China rely on the host runtime’s trusted issuers. If verification fails, check the official hostname and the [RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.SSL.html) or [Aurora](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/UsingWithRDS.SSL.html) trust requirements. An IP address, custom DNS alias or localhost tunnel falls outside automatic AWS detection and reader protection.

## BigQuery and Google SSO

**Use a private, single-user OpenChamber instance.** All BigQuery profiles and browsers on that instance share one linked Google account. Use a separate instance per user on a remote server. Locking the panel clears the console and leaves the Google integration connected.

### Set up Google once per installation

1. Enable the BigQuery API. Start with [BigQuery Data Viewer](https://docs.cloud.google.com/bigquery/docs/access-control) on selected datasets and BigQuery Job User on the billing project. Limit access to views, functions and external data. The selected dataset is a SQL default. Google IAM determines what the identity can read.
2. In **Settings → Integrations → Google BigQuery**, copy the redirect URI. In [Google Auth Platform](https://console.cloud.google.com/auth/clients), set the audience and create a **Web application** OAuth client. Register that exact URI, including the port and `/api/guests/database-tools/oauth/callback`. Use the actual browser origin for each installation. Use HTTPS on a remote server and check forwarded host and protocol behind a proxy.
3. Save the client ID and secret in OpenChamber's integration settings. In **Database Tools → New connection → BigQuery**, choose **Sign in with Google**. Google can redirect your managed account to your organization's SSO provider. Your administrator may need to approve the app.
4. Enter a name and a data project ID. The billing project defaults to the same project. Leave the dataset blank to browse accessible datasets or enter its ID. Use the matching location, such as `EU` or `us-central1`, or let BigQuery infer it. **Test connection** checks metadata access. Save and connect. Add BigQuery profiles manually, separately from PhpStorm imports.

OpenChamber handles OAuth with PKCE. The extension requests `cloud-platform.read-only`, a read scope covering Google Cloud services, and uses the host API proxy for `https://bigquery.googleapis.com`. The panel receives connection status and results. OpenChamber Web 2.11.1 stores OAuth credentials in a host file with owner-only permissions, outside the encrypted database password vault. Protect that directory and its backups. The OAuth credentials in that file are not encrypted by the extension. This integration requests online access. Sign in again when it expires. Choose **Disconnect Google** in a profile to disconnect all BigQuery profiles on this host. Revoke the grant in your Google account to withdraw access at Google.

### Review a query

- Browsing datasets, tables, columns and physical table pages uses metadata and data reads without launching a query job. Use a query to read a view.
- Try `SELECT 1 AS ok`. **Estimate** sends the SQL to Google for a [dry run](https://docs.cloud.google.com/bigquery/docs/running-queries#dry-run). Check the SQL, billing project, estimate and limit, then choose **Confirm and run**. If another panel changes the saved connection or limit, reopen the panel or session to review the new settings. BigQuery stays read-only even in development and test. Some valid statements, including qualified functions, are blocked.
- Each query defaults to **100 MiB**, adjustable from 1 to 10,240 MiB per profile. An incomplete or over-limit estimate stops execution. The job also sends `maximumBytesBilled`. Scanned bytes can differ from billed bytes. This limit applies to a single query and does not cap total spending or other charges. Use [Google Cloud cost controls](https://docs.cloud.google.com/bigquery/docs/best-practices-costs) too.
- Query results show the first page, up to 100 rows and 200 columns. For wide tables, select fewer columns. A timeout, lock or disconnect can leave a job running. Check BigQuery job history before retrying.

If you need to go back to 0.1.x, remove BigQuery profiles first. Older versions cannot load a workspace that contains this driver.

## Browse and edit

Click a table for data or the column icon for its structure. Use **Ctrl/⌘ + Enter** on a selection or the whole console. In BigQuery this requests an estimate. Use **+** for another tab. Copy visible results as JSON or CSV. Query tabs and results are temporary. Switching profiles clears them.

- MariaDB, MySQL and PostgreSQL accept one conservative `SELECT` or read-only `WITH` statement without comments. Some valid queries are intentionally rejected. Each read uses its own read-only database transaction. A text filter cannot guarantee the behavior of stored functions or extensions. Use server-side grants, timeouts and resource limits.
- For Redis, use a key pattern and press Enter to scan. Inspect strings, hashes, sets, sorted sets and lists. The console accepts `PING`, `GET`, `HGET`, `TYPE`, `TTL`, `PTTL`, `STRLEN`, `LLEN`, `HLEN`, `SCARD`, `ZCARD`, `EXISTS` and `XLEN` with simple whitespace-separated arguments. The reader uses `GETRANGE` and `EXISTS` for strings. Binary keys are omitted.
- Reads display up to 100 rows, 16,384 characters per cell and about 1.5 MB of rows. A driver may still receive large individual values. Restrict columns and rows at the source. Redis scans can repeat or omit keys during changes.
- Every connection starts in read-only mode. Only **Development** and **Test** show **Enable edits** on eligible table or key views. Click a non-key cell or an existing Redis string, check the target and old value, then **Confirm change**. The console never accepts arbitrary writes. SQL updates require a primary key and a transactional table (InnoDB for MariaDB/MySQL). Updates check the previous cell value under a lock. Redis uses `WATCH` and preserves TTL. Database triggers can have additional effects. Reload after any timeout before retrying.

Environment labels are user-supplied safeguards against mistakes. They cannot enforce privileges against a malicious client. Anyone who controls the server can reach its network. Avoid shared or untrusted installations.

## Ask from a session

Ask the agent **“Use DatabaseQuery to ask me to run SELECT 1 AS ok.”** An agent that supports OpenChamber UI blocks can include this in a reply.

```openui-lang
root = Stack([lookup])
lookup = DatabaseQuery("SELECT 1 AS ok")
```

Choose a saved profile in the block and review or edit the proposed query. For BigQuery, link Google in the panel first, then choose **Estimate** in the block and confirm the cost. For other engines, supply credentials in the block and click **Run query**. The agent cannot choose a profile or start the query through this block. Review the result, remove sensitive or untrusted text, then click **Share with session**. Up to 2,000 characters are sent to the session and its model. You can also decline. The query the agent proposed is already in the chat. Never paste passwords into the conversation. Session blocks have no edit controls.

## Development

Use Node 24 (24.14+) and pnpm 12.30.1. The repository pins [ai-de-harness](.harness-lock.json).

```sh
pnpm install --frozen-lockfile
pnpm run lint
pnpm run bundle
pnpm run test:db
```

The bundle command runs unit tests, builds the browser and service entries, invokes the official SDK checker on the repository and staged extension, and verifies the ZIP contents. Outputs are `dist/openchamber-database-tools.zip` and `dist/SHA256SUMS`. The database tests require Bash, Docker and OpenSSL. They use ephemeral loopback ports and disposable MariaDB 11.4, MySQL 8.4 with test TLS, PostgreSQL 17 and Redis 7 containers.

```sh
export OPENCHAMBER_BIN=/absolute/path/to/openchamber
export CHROME_BIN=/absolute/path/to/chromium
pnpm run test:web
TEST_LOCALE=es WEB=1 pnpm run test:db
```

Web tests install the ZIP in an isolated Web profile. A test-only provider simulates Google consent, token exchange and BigQuery responses while OpenChamber handles its actual callback. These tests require no Google credentials and do not verify live IAM, billing or corporate SSO. The combined suite also queries and edits disposable data through the UI. A simulated SDK parent tests the chat frame and records exactly what it sends, without contacting a model.

Tests use synthetic AWS hostnames. The service test maps them to loopback and checks both TLS failures and a simulated proxy connection. This does not verify connectivity to live AWS resources. When AWS rotates the [global trust bundle](https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem), review the public roots, replace the PEM in `src/service/rds-roots.mjs`, update the digest and count in `tests/rds.test.mjs`, then rerun the build and integration checks. The service never downloads roots at runtime.

[MIT](LICENSE) · [Bundled software licenses](NOTICE)
