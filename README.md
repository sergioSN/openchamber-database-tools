# Database Tools for OpenChamber

[Español](README.es.md) · [Security notes](#before-connecting) · [Session queries](#ask-from-a-session)

Browse MariaDB, MySQL, PostgreSQL and Redis from the OpenChamber sidebar. Import connections from PhpStorm, open several query tabs and review the exact text you send back to an agent.

![SQL console and result grid with sample inventory](docs/images/console.png)

## Install

Use **OpenChamber Web 2.11.1 or later** with a trusted host and a secure browser context (localhost or HTTPS).

1. Open **Settings → Extensions → Add extension**. Paste `https://github.com/sergioSN/openchamber-database-tools.git` or select the built `openchamber-database-tools.zip`.
2. Review and approve the bundled service. It runs code on the machine hosting OpenChamber and uses its network access. The Git checkout includes the built files.
3. Open **Pages → Database Tools**. Choose **Import from PhpStorm** or **New connection**. An example in the import dialog lets you try the workflow without contacting any database.

## Before connecting

**Use a dedicated read-only database account**, especially in staging and production. Limit schemas, sensitive columns, executable functions and Redis ACLs. Use a separate, narrowly scoped account for development edits. A trusted server, a correctly classified profile and database permissions are essential.

| Where OpenChamber runs | What to check |
| --- | --- |
| WSL or macOS with Docker | Use a published host port, for example `127.0.0.1:13306` for a container exposing port 3306. Check reachability from WSL. Inside a container, localhost belongs to that container. |
| An intranet via VPN | Check DNS and routing **from the OpenChamber host**. A VPN on the browser device alone may be insufficient. |
| A remote server | Use an authenticated HTTPS deployment. Its localhost points to the remote host. Use a private route or a tunnel you manage. Avoid exposing a database port to the internet. |

Enable **TLS** when supported, especially across a network. Certificates must be trusted by the host runtime. Without database TLS, the connection to the database can expose credentials and results even if the browser uses HTTPS. The MySQL driver can refuse initial authentication without TLS. No insecure public key retrieval or certificate bypass is enabled.

### Import and passwords

Select the project’s `.idea/dataSources.xml` together with `.idea/dataSources.local.xml`, if present. For global data sources, look for `options/dataSources.xml` in the IDE configuration directory. You can also paste XML. The browser pairs records by UUID, previews addresses and lets you change suggested environments, choose a project or global scope, and uncheck entries. Confirm the host, user, TLS and environment against PhpStorm before connecting.

![Import preview with synthetic profiles](docs/images/import.png)

The importer understands single-host TCP URLs. It skips unsupported drivers and recognized SSH configurations. It discards URL credentials, driver options and password elements. It does not read the IDE keychain, import private keys, recreate tunnels or resolve variables. Supply missing usernames manually. Keep secrets out of names, folders and other metadata. Limit imports to 4 MB and 500 sources.

- **Connect** checks the destination and opens the explorer. The password in **Test connection** is only used for that test.
- By default a password is held in the active panel. Select **Save in encrypted vault on this device** when connecting to persist it. Choose a unique master passphrase of at least 12 characters. There is no recovery key.
- The panel uses Web Crypto with PBKDF2-SHA-256 (600,000 iterations), a random 16-byte salt and AES-256-GCM with a fresh 12-byte IV for each encryption. A saved password is bound to the profile, endpoint, user, database, TLS, scope and environment. Changing those settings removes it. **Forget password** removes the saved entry. The lock button clears active credentials and consoles. The panel locks after ten idle minutes.
- The master passphrase stays in the extension frame. The database password goes to the local service through OpenChamber on each request. Trust the server, browser, other software running there and extension updates. A compromised host can observe requests. Avoid logging request bodies.
- Profile metadata is readable in this browser’s OpenChamber device storage. Only saved passwords are encrypted. The workspace shares a 64 KiB limit. With device storage unavailable, profiles are temporary and unavailable in other frames. Changing browser, server identity or installation can make saved data inaccessible. Keep an independent backup of your credentials.

## Browse and edit

Click a table for data or the column icon for its structure. Run the selected text or the entire console with **Ctrl/⌘ + Enter**. Use **+** for another tab. Copy visible results as JSON or CSV. Query tabs and results are temporary. Switching profiles clears them.

- SQL accepts one conservative `SELECT` or read-only `WITH` statement without comments. Some valid queries are intentionally rejected. Each read uses its own read-only database transaction. A text filter cannot guarantee the behavior of stored functions or extensions. Use server-side grants, timeouts and resource limits.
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

Choose a saved profile in the block, review or edit the proposed query, supply credentials in the block and click **Run query**. The agent cannot choose a profile or start the query through this block. Review the result, remove sensitive or untrusted text, then click **Share with session**. Up to 2,000 characters are sent to the session and its model. You can also decline. The query the agent proposed is already in the chat. Never paste passwords into the conversation. Session blocks have no edit controls.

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

Web tests install the ZIP in an isolated Web profile. The combined suite also queries and edits disposable data through the UI. A simulated SDK parent tests the chat frame and records exactly what it sends, without contacting a model.

[MIT](LICENSE) · [Bundled software licenses](NOTICE)
