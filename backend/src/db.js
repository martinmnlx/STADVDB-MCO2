// MySQL pool plus the one transaction wrapper every database operation goes through.
import mysql from 'mysql2/promise'
import { setTimeout as sleep } from 'node:timers/promises'
import { isDeadlock, isRetryableDbError } from './errors.js'

export function createDb(config, txnLog) {
  const pool = mysql.createPool({
    host: config.mysql.host,
    port: config.mysql.port,
    user: config.mysql.user,
    password: config.mysql.password,
    database: config.mysql.database,
    connectionLimit: config.poolSize,
    waitForConnections: true,
    queueLimit: 0,
    dateStrings: true, // DATE columns come back as 'YYYY-MM-DD', not JS Dates
    connectTimeout: 5000,
    enableKeepAlive: true,
    allowPublicKeyRetrieval: true,
  })

  // SET SESSION must run once per physical connection. The wrapper object changes on every
  // getConnection(), so key on the underlying connection.
  const configured = new WeakSet()
  async function prepare(conn) {
    const physical = conn.connection ?? conn
    if (configured.has(physical)) return
    await conn.query(`SET SESSION innodb_lock_wait_timeout = ${config.lockWaitTimeoutSec}`)
    configured.add(physical)
  }

  // Runs fn(conn) inside one explicit transaction at the configured isolation level.
  // Deadlocks (1213) and lock wait timeouts (1205) are retried with jittered backoff.
  async function withTxn(label, fn, options = {}) {
    const { readOnly = false, isolation = config.isolation, hold = 0, meta = {}, maxRetries = config.maxTxnRetries } = options
    let retries = 0
    let deadlocks = 0
    for (;;) {
      const conn = await pool.getConnection()
      const startedAt = new Date()
      let failure
      try {
        await prepare(conn)
        // Applies to the next transaction only, so it cannot leak into a pooled connection's next user.
        await conn.query(`SET TRANSACTION ISOLATION LEVEL ${isolation}`)
        await conn.query(readOnly ? 'START TRANSACTION READ ONLY' : 'START TRANSACTION')
        const result = await fn(conn)
        // Debug aid (TXN_HOLD_MS): keep locks/snapshot open so overlapping transactions are observable.
        if (hold > 0) await sleep(hold)
        await conn.query('COMMIT')
        const committedAt = new Date()
        txnLog.record({
          label, ...meta, isolation, readOnly, retries, deadlocks, outcome: 'committed',
          startedAt: startedAt.toISOString(), committedAt: committedAt.toISOString(),
          durationMs: committedAt - startedAt, threadId: conn.connection?.threadId ?? null,
        })
        return result
      } catch (error) {
        failure = error
        try { await conn.query('ROLLBACK') } catch { /* the connection may already be gone */ }
      } finally {
        conn.release()
      }
      const retryable = isRetryableDbError(failure)
      if (isDeadlock(failure)) deadlocks++
      txnLog.record({
        label, ...meta, isolation, readOnly, retries, deadlocks,
        outcome: retryable && retries < maxRetries ? 'retry' : 'rolled_back',
        error: failure.errno ?? failure.code ?? failure.name,
        startedAt: startedAt.toISOString(), committedAt: null, durationMs: Date.now() - startedAt,
      })
      if (!retryable || retries >= maxRetries) throw failure
      retries++
      const backoffMs = Math.min(25 * (2 ** (retries - 1)), 500) + Math.floor(Math.random() * 25)
      await sleep(backoffMs)
    }
  }

  async function ping() {
    await pool.query('SELECT 1')
  }

  async function close() {
    await pool.end()
  }

  return { pool, withTxn, ping, close }
}
