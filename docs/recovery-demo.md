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
