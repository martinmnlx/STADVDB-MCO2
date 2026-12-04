# Services evaluation

Steps 3–5 of the MCO2 spec require seven cases and at least three logged executions of each. Run the cases against the deployed web app on Node 1 and the shard that owns the same test row.

| Case | Operations | Expected result |
| --- | --- | --- |
| C1 | Read the same stop concurrently on Node 1 and its shard. | Both reads return the baseline. Both database copies retain it. |
| C2 | Update the stop on one node and read it concurrently on the other. | The writer commits. The reader sees the value allowed by the isolation level and transaction order. Both copies end at the committed delay. |
| C3 | Send different updates to the same stop on both nodes concurrently. | Each write follows the agreed conflict policy. Both database copies end at the same acknowledged committed value. |
| F1 | Use the shard to update while Node 1 cannot receive replication. Issue a concurrent read on the shard. | The shard stays usable and saves the write. The replica write fails and remains pending. |
| F2 | Send a second update during the same outage and restore Node 1. | Node 1 applies both missed writes in order, the queue drains, and both copies end at the second delay. |
| F3 | Use Node 1 to update while the shard cannot receive replication. Issue a concurrent read on Node 1. | Node 1 stays usable and saves the write. The replica write fails and remains pending. |
| F4 | Send a second update during the same outage and restore the shard. | The shard applies both missed writes in order, the queue drains, and both copies end at the second delay. |

## Team inputs

| Owner | Placeholder to fill |
| --- | --- |
| Deployment | `<NODE_1_ORIGIN>`, `<SHARD_ORIGIN>`, `<DEPLOYED_COMMIT>` and access to the deployed apps. |
| Member 1, database | `<TEST_STOP_AND_BASELINE>`, `<ROW_RESET_PROCEDURE>`, and `<DIRECT_DATABASE_ACCESS>`. Candidate rows are Sprinter stop `169557224` on Node 2 and Intercity stop `169557087` on Node 3. Reset the chosen row through the agreed procedure before each runner invocation. |
| Member 2, transactions | `<API_CONTRACT>`, `<TRANSACTION_TRACE_PROCEDURE>`, `<ISOLATION_LEVELS_TO_COMPARE>`, and `<C3_CONFLICT_POLICY>`. The runner uses the proposed GET/PATCH services contract. Its C3 check expects both updates to be acknowledged unless you provide the agreed rejection status with `--conflict-status`. Use `--expected` to record any case-specific assumptions. |
| Member 3, recovery | Stop and restart the destination backend while its MySQL server stays up. Check the pending response and match the two operation IDs across the source outbox and destination receipts using the [recovery trial instructions](recovery-demo.md#mysql-recovery-trials). |

## Run all seven cases

Run this from the repo root in an interactive terminal. Use a team-approved test stop and an agreed outage window. The gateway is the dashboard origin that serves `/api/nodes/1/health` and `/api/nodes/2/health`.

```powershell
node backend/scripts/run-services-cases.mjs --all --gateway "https://<LIVE_DASHBOARD_HOST>" --shard-id 2 --stop-id 169557224 --out services-evidence.jsonl
```

If you can reach the node backends directly, replace `--gateway` and its URL with `--central "http://<NODE_1_ORIGIN>" --shard "http://<SHARD_ORIGIN>"`. With the gateway, keep the proxy running when you take a backend offline.

- The suite runs three trials by default, writes 21 case records to a new JSONL file, and prints a verdict count. Use a fresh filename for each run. Use `--trials 1` for a rehearsal.
- The suite reads the isolation level, app version and initial delay from the running nodes. It restores that delay through the live API between cases and after the final case. Set `--delay` and `--second-delay` if the defaults of 3 and 5 conflict with the initial delay.
- Follow the prompts to stop and restore the target backend and enter evidence references. The suite stops if it cannot verify a healthy cluster or restore the baseline. It keeps the results already written.
- Import the JSONL file in the dashboard's **Test Runs** tab. A formal case needs both passing runner checks and reviewed evidence to earn a pass.

## Run individual cases

Example PowerShell setup. Replace the placeholders and use the isolation level actually configured for the transactions under test.

```powershell
$caseArgs = @(
    '--formal', '--trial', '1',
    '--central', '<NODE_1_ORIGIN>', '--shard', '<SHARD_ORIGIN>',
    '--shard-id', '2', '--stop-id', '169557224',
    '--app-version', '<DEPLOYED_COMMIT>', '--isolation-level', '<ISOLATION_LEVEL>',
    '--delay', '3', '--second-delay', '5',
    '--out', 'services-evidence.jsonl'
)

# Reset the test row, then run one case or linked pair.
node backend/scripts/run-services-cases.mjs @caseArgs --case C2
```

For each trial, run `C1`, `C2`, `C3`, `F1-F2` and `F3-F4`, resetting the row before each invocation. Use distinct write values that differ from the baseline. For C2, add `--writer shard` to reverse the write direction. The two failure pairs write separate case records under one run ID for each outage. Follow the prompts for the outage, restoration and evidence review. Use the paired commands to keep both missed writes within the same outage.

Repeat with trials 2 and 3. When comparing isolation levels, configure each level in the app and record the isolation level the app used in its database transaction traces. Keep timing, fixture and deployment version comparable across runs. Record the observed failure or block and its cause before any retry.

## Evidence

- Run [the row snapshot SQL](../scripts/checks/check_trial_row.sql) on independent, direct MySQL connections. Before sourcing it, set the chosen ID with `SET @test_stop_id = 169557224;`. Save the output from both owning databases before and after the case, and from the surviving node during the outage. Compare the hostname, key and value in each capture.
- For C1–C3, save backend transaction intervals, actual isolation level and write commit/rejection outcomes. HTTP overlap is recorded by the runner. Use the database trace to establish transaction overlap and determine which values the reader could see.
- For F1–F4, save the failed replica write, pending operations during the outage, and the replay events after restoration. Verify the order and final queue state even if the expected delay is already visible.
- Enter the evidence file or log references in the formal prompts. JSONL records include the case, trial, deployment version, isolation level, operations, observations, runner checks and verdict. A missing evidence reference leaves a successful API check unverified. A failed assertion returns a nonzero exit code. Use a separate output file for local rehearsals and omit `--formal` for noninteractive C1–C3 API checks.
