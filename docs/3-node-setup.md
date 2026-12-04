# Local 3-Node Setup & Testing Guide (`feature/replication`)

## Prerequisites

- **Node.js 22.12+** (tested on Node 25)
- **MySQL 8.0+** (Community Server)
- **Python 3 + `pandas`** (`pip install pandas`) — only needed once to generate `extract.csv`
- **Dataset:** `services-2026-07.csv.gz` in the repository root (already included in the repo)

---

## 1. Checkout & Install Dependencies

```powershell
git checkout feature/replication
git pull origin feature/replication

# On Windows PowerShell use npm.cmd (on macOS/Linux use npm)
npm.cmd --prefix backend ci
npm.cmd --prefix frontend ci
```

Run the automated unit and in-memory 3-node integration tests (no MySQL required):

```powershell
node --test backend/test/cluster.test.mjs
```

Expected: **11/11 passing**.

---

## 2. Generate `extract.csv`

```powershell
python scripts/make_extract.py services-2026-07.csv.gz extract.csv
```

Expected output:

```text
Wrote 21000 rows to extract.csv (seed=42)
Node 2 shard (Sprinter): 9700; Node 3 shard (other): 11300
```

---

## 3. Start 3 Local MySQL 8.0 Instances (Ports `3306`, `3307`, `3308`)

- **Node 1 (Central):** uses your default MySQL 8.0 service on port **`3306`**.
- **Node 2 (`3307`) & Node 3 (`3308`):** initialize two extra local data folders once:

```powershell
$mysqld = "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqld.exe"
mkdir C:\mysql-nodes\node2, C:\mysql-nodes\node3 -Force
& $mysqld --initialize-insecure --datadir="C:\mysql-nodes\node2"
& $mysqld --initialize-insecure --datadir="C:\mysql-nodes\node3"
```

Start Node 2 and Node 3 MySQL in **two separate PowerShell terminals** (keep both open):

```powershell
# MySQL Terminal A — Node 2 (port 3307)
& "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqld.exe" --datadir="C:\mysql-nodes\node2" --port=3307 --mysqlx=0 --local-infile=1 --console
```

```powershell
# MySQL Terminal B — Node 3 (port 3308)
& "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqld.exe" --datadir="C:\mysql-nodes\node3" --port=3308 --mysqlx=0 --local-infile=1 --console
```

Create the app MySQL user on **all three** instances (`3306`, `3307`, `3308`) via MySQL Workbench or the `mysql` CLI:

```sql
CREATE DATABASE IF NOT EXISTS stadvdb_mco2;
CREATE USER IF NOT EXISTS 'mco2admin'@'127.0.0.1' IDENTIFIED BY '<CHOOSE_A_LOCAL_PASSWORD>';
CREATE USER IF NOT EXISTS 'mco2admin'@'localhost' IDENTIFIED BY '<CHOOSE_A_LOCAL_PASSWORD>';
GRANT ALL PRIVILEGES ON stadvdb_mco2.* TO 'mco2admin'@'127.0.0.1';
GRANT ALL PRIVILEGES ON stadvdb_mco2.* TO 'mco2admin'@'localhost';
FLUSH PRIVILEGES;
```

---

## 4. Seed All Three Databases

```powershell
.\scripts\reset_seed_local.ps1 -Node all -User mco2admin -Password "<YOUR_LOCAL_PASSWORD>"
```

Expected output:

```text
OK: Node 1 (port 3306) seeded with 21000 rows.
OK: Node 2 (port 3307) seeded with 9700 rows.
OK: Node 3 (port 3308) seeded with 11300 rows.
```

> This also creates `replication_outbox`, `replication_applied`, and `row_versions` from `scripts/replication_tables.sql`.

---

## 5. Configure Node `.env` Files & Start the 3 Backends

1. Generate one shared replication token:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
   ```

2. Copy the three templates:

   ```powershell
   Copy-Item backend\.env.node1.example backend\.env.node1
   Copy-Item backend\.env.node2.example backend\.env.node2
   Copy-Item backend\.env.node3.example backend\.env.node3
   ```

3. In **all three** files (`backend/.env.node1`, `backend/.env.node2`, `backend/.env.node3`), set:
   - `DB_USER=mco2admin`
   - `DB_PASSWORD=<YOUR_LOCAL_PASSWORD>`
   - `REPLICATION_TOKEN=<SAME_GENERATED_TOKEN_ON_ALL_3_NODES>`

4. Launch all 3 backend servers in separate terminals:

   ```powershell
   Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$PWD'; node --env-file=backend/.env.node1 backend/src/server.js"
   Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$PWD'; node --env-file=backend/.env.node2 backend/src/server.js"
   Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$PWD'; node --env-file=backend/.env.node3 backend/src/server.js"
   ```

5. Verify all 3 nodes report `status: ok`:

   ```powershell
   Invoke-RestMethod http://127.0.0.1:3000/api/health
   Invoke-RestMethod http://127.0.0.1:3001/api/health
   Invoke-RestMethod http://127.0.0.1:3002/api/health
   ```

---

## 6. Run the Frontend GUI

1. Create `frontend/.env.local` (gitignored):

   ```env
   VITE_SERVICES_MODE=api
   API_PROXY_TARGET=http://127.0.0.1:3000
   ```

   > Change `3000` to `3001` (Node 2) or `3002` (Node 3) and restart Vite to test from a different entry node.

2. Start Vite:

   ```powershell
   npm.cmd --prefix frontend run dev
   ```

3. Open **http://127.0.0.1:5173** and test with:
   - **`169557224`** — Sprinter (stored on Node 1 + Node 2)
   - **`169557087`** — Intercity (stored on Node 1 + Node 3)

---

## 7. Run Evaluation Cases & Isolation Benchmark

### Concurrency & Recovery Runner (`C1`, `C2`, `C3`, `F1-F2`, `F3-F4`)

Reset the test row (`169557224`) back to baseline delay `1` before each trial:

```powershell
Invoke-RestMethod -Method Patch http://127.0.0.1:3000/api/services/169557224 -ContentType application/json -Body '{"departure_delay":1}'
```

Example (`C3`):

```powershell
node backend/scripts/run-services-cases.mjs --case C3 --trial 1 --central http://127.0.0.1:3000 --shard http://127.0.0.1:3001 --shard-id 2 --stop-id 169557224 --delay 3 --second-delay 5 --isolation-level "REPEATABLE READ" --expected "Both nodes converge to the same winning delay" --out local-evidence.jsonl
```

- **`F1-F2`:** Stop the Node 1 backend terminal (`Ctrl+C`) when prompted, then restart it when prompted for recovery and wait ~2 seconds for automatic outbox replay.
- **`F3-F4`:** Stop and restart the Node 2 backend terminal (`Ctrl+C`) when prompted.
- **DB Overlap Evidence (`C1`–`C3`):** Optionally set `TXN_HOLD_MS=150` in `.env.node1-3` and query `GET /api/internal/status?stopId=169557224` with header `x-replication-token`.

### Isolation Level Benchmark (`READ COMMITTED` vs `REPEATABLE READ` vs `SERIALIZABLE`)

Make sure `TXN_HOLD_MS=0` in `backend/.env.node1`, then run:

```powershell
node --env-file=backend/.env.node1 backend/scripts/benchmark-isolation.mjs --stop-id 169557224 --concurrency 8 --duration-sec 10 --out local-isolation-bench.jsonl
```

---

## Cloud Deployment Notes (`hera` / `artemis` / `athena`)

- Apply `scripts/replication_tables.sql` to `stadvdb_mco2` on all three cloud nodes.
- In each cloud node's `backend/.env`, set `PEER_*_URL` to the **private IPs** (`http://10.20.200.163:3000`, `http://10.20.200.164:3000`, `http://10.20.200.165:3000`) and use the same `REPLICATION_TOKEN` on all three nodes.
- Never commit `.env`, `.env.node*`, `extract.csv`, or local prototype `.jsonl` files.