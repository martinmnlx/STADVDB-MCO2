# Run the simulated recovery cases

From the repository root, run the following command with Node.js.

```sh
node backend/scripts/demo-recovery.mjs
```

The script uses Node.js built-ins and two in-memory nodes. It requires no package installation, environment variables, running servers, or database setup.

## Expected output

```text
F1 Node 1 offline. Source delay = 3. Pending writes = 1
F2 Replayed both writes. Final delay = 5 Pending writes = 0
Retrying the first write preserved the final delay.
F3 Node 2 offline. Source delay = 3. Pending writes = 1
F4 Replayed both writes. Final delay = 5 Pending writes = 0
Retrying the first write preserved the final delay.
```

| Case | What the script verifies |
|---|---|
| F1 | Node 1 is offline. Node 2 changes Sprinter stop `169557224` from delay `1` to `3` and queues the write. |
| F2 | Node 2 makes a second edit to `5` during the outage. When Node 1 returns, both writes replay in order and the queue clears. |
| F3 | Node 2 is offline. Node 1 changes the same stop from delay `1` to `3` and queues the write. |
| F4 | Node 1 makes a second edit to `5` during the outage. When Node 2 returns, both writes replay in order and the queue clears. |

After each recovery, the script retries the first write. The destination recognizes its operation ID and keeps the newer value of `5`. If an assertion fails, Node.js prints the error and exits with a nonzero status.

The demo verifies replay and duplicate handling in memory. Persistence across restarts and recovery on deployed database nodes require separate integration tests.

## MySQL recovery trials

For an automated local rehearsal, run `npm ci` and `npm test` inside `backend`. The cluster tests start three HTTP servers and simulate their databases. For formal evidence, run the following against the team's test deployment.

1. With both backend processes online, record the test stop's baseline directly on Node 1 and its owning shard using [the row snapshot](../scripts/checks/check_trial_row.sql). Arrange access to stop and restart each backend using its usual launch command or service manager. Keep both MySQL servers running.
2. From the repository root, run the command below in Bash or zsh. Set the four variables to the deployed values first. Use distinct delays different from your baseline.
3. At the outage prompt, stop only the destination backend (Node 1 for F1–F2, Node 2 for F3–F4). For a foreground server, use Ctrl+C in that server's terminal. Keep the runner and source backend running. Capture the first pending response and the source row when prompted.
4. At the restore prompt, **before restarting**, copy both printed operation IDs into the SQL below. Capture the source outbox showing both writes in sequence with null acknowledgments and delivery errors. Restart the destination with the same configuration. Wait for automatic replay, then capture the source outbox again and the destination receipts. Both writes should now be acknowledged, with the corresponding receipts in order. Save direct row snapshots showing delay 5 on both databases.
5. Continue the runner and enter the evidence references and observed verdict. Restore the test row to its original delay through the running app and verify both copies before each new pair. Run both pairs for trials 1, 2 and 3. Import the resulting JSONL file in **Test Runs**.

```sh
node backend/scripts/run-services-cases.mjs --formal --case F1-F2 --trial 1 \
  --central "$CENTRAL_URL" --shard "$SHARD_URL" --shard-id 2 --stop-id 169557224 \
  --app-version "$DEPLOYED_COMMIT" --isolation-level "$ISOLATION_LEVEL" \
  --delay 3 --second-delay 5 --out recovery-evidence.jsonl
```

Switch the case to `F3-F4` for the reverse outage. On each independent MySQL connection, select the project database and set the IDs for this trial.

```sql
USE stadvdb_mco2;
SET @first = '<first operation ID>', @second = '<second operation ID>';

-- Source, during the outage and again after recovery
SELECT seq, op_id, dest_node, departure_delay, attempts, last_error, acked_at
FROM replication_outbox WHERE op_id IN (@first, @second) ORDER BY seq;

-- Destination, after recovery
SELECT op_id, source_node, stop_id, applied_at
FROM replication_applied WHERE op_id IN (@first, @second) ORDER BY applied_at;
```
