# STADVDB MCO2

One Git repository with two independent npm packages.

- `frontend/` contains the React application and Vite configuration.
- `backend/` contains the Node.js and Express API.

## Run locally

Use Node.js 22.12 or newer on a supported LTS release. From the repository root, install both packages.

```sh
npm --prefix frontend ci
npm --prefix backend ci
```

Start each package in its own terminal.

```sh
npm --prefix backend run dev
```

```sh
npm --prefix frontend run dev
```

Open http://127.0.0.1:5173. Verify that http://127.0.0.1:5173/api/health returns `{"status":"ok"}` through Vite’s development proxy. Express listens on port 3000 by default.

Set `PORT` in `backend/.env` to change the backend port. To switch the Vite development proxy, set `API_PROXY_TARGET` to the node’s HTTP origin in `frontend/.env` or `frontend/.env.local`, then restart Vite. If the variable is also set in the terminal, that value takes precedence. Use relative `/api/...` paths in frontend requests. For a deployed node, configure its web server to serve the built frontend and forward `/api` to Express on the same origin.

## Checks

```sh
npm --prefix frontend run lint
npm --prefix frontend run build
```

The frontend build goes to `frontend/dist/`. The backend production entry point is `npm --prefix backend start`.

The health endpoint checks whether the API process is responding. The course-specific schema, transaction coordination, replication, and recovery belong in the backend as the team implements them.


## Records integration

The Records screen runs with two sample rows by default. Sample edits last for the current page session. To exercise a live node after the team confirms the API, set `VITE_SERVICES_MODE=api` in `frontend/.env.local` and restart Vite or rebuild for deployment. The frontend uses relative `/api` URLs and the existing Vite proxy locally.

Proposed contract for Member 2 to confirm:

| Request | Expected response |
| --- | --- |
| `GET /api/services/:stopId` | JSON with `stop_id`, `service_date` (YYYY-MM-DD), `service_type`, `station_code`, and `departure_delay` (integer minutes). Return a JSON 404 for an unknown stop. |
| `PATCH /api/services/:stopId` with `{"departure_delay":5}` | Return the saved record in the same shape. Include `replication_status: "confirmed"` once the other copy has applied the write, or `"pending"` if the write is awaiting replication. The UI shows only a local save when the field is absent. |

Adjust the client and runner if the agreed API differs. For the first live demo, look up Sprinter stop `169557224`, save a new delay, then use independent database reads on Node 1 and Node 2 to verify that both copies have it. The alternate Intercity stop is `169557087` on Node 3.

## Records evaluation

Run the script against a test deployment with two distinct node origins and a resettable row. Confirm the API contract and each case's assertions with the transaction and recovery owners first. Run all seven cases once before collecting the three formal trials per case.

```sh
node backend/scripts/run-services-cases.mjs --case C2 --trial 1 --central http://central.example --shard http://shard.example --shard-id 2 --stop-id 169557224 --delay 3 --isolation-level "READ COMMITTED" --expected "Reader returns an allowed value and both nodes end at 3" --out services-evidence.jsonl
```

- Use `C1` for read/read, `C2` for write/read, and `C3` for write/write. For C3, choose two distinct new values with `--delay` and `--second-delay`. Default values are 3 and 5.
- Use `F1-F2` or `F3-F4` in an interactive terminal and provide both `--expected` and `--expected-recovery`. Follow Member 3's outage and recovery procedure when prompted. The runner issues two updates during the outage and saves a separate entry for each case. The current failure checks expect the API to report pending replication.
- Start each trial with both nodes at the same baseline through Member 1's agreed test reset. Give each case a descriptive expectation. The JSONL output includes the trial, node IDs, timings, requests, responses, before/after API observations, and runner checks. Keep prototype and setup checks out of the cloud results.
- Client timing shows that requests were in flight together. Pair it with backend timestamps to confirm actual database transaction overlap. Pair API reads with queries against each node's own database to confirm replica state. Record the isolation level, app version, result verdict, and references to database or recovery evidence alongside each formal trial.

For submission, include the runner in the report appendix. Assemble the separate test PDF from the script and actual cloud results. In the demo, show a lookup, a saved edit, and the matching delay on the two database nodes. Base the discussion and conclusion on the captured runs.
