# Postlotl

A lightweight, self-hostable product analytics app.

## Self-hosting

Postlotl runs as a single container. All state lives in two files in the data volume:
`postlotl.sqlite` (accounts, projects, people and the ingest spool) and `events.duckdb`
(analytics events).

1. Create `apps/web/.env` with the required settings:

   ```sh
   BETTER_AUTH_SECRET=   # at least 32 characters, e.g. openssl rand -base64 32
   BETTER_AUTH_URL=https://analytics.example.com
   ```

   `PORT` (default `5100`) and `DATA_DIR` (default `/data`) are set by `docker-compose.yml`.

2. Start it:

   ```sh
   docker compose up -d --build
   ```

   To upgrade, pull the new code and run the same command again (or
   `docker compose pull && docker compose up -d` once you use a published image).
   Both databases are created and migrated automatically on start; if a migration
   fails the container exits and logs the error instead of serving on a broken schema.

3. Check `http://localhost:5100/api/health`.

### Data and backups

The `postlotl-data` volume is mounted at `/data`. To back up, stop the container
(`docker compose stop`) and copy `postlotl.sqlite` and `events.duckdb` (plus any `-wal`
files next to them) out of the volume; restore by copying them back before starting it again.
