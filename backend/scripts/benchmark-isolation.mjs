// Isolation level comparison benchmark against a single MySQL node.
import { appendFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import { parseArgs } from 'node:util'
import { ISOLATION_LEVELS, loadConfig, normalizeIsolation } from '../src/config.js'
import { createDb } from '../src/db.js'
import { createTxnLog } from '../src/txnlog.js'
import { parseStopId } from '../src/validate.js'

const { values: args } = parseArgs({
  options: {
    levels: { type: 'string', default: ISOLATION_LEVELS.join(',') },
    'stop-id': { type: 'string', default: '169557224' },
    concurrency: { type: 'string', default: '8' },
    'duration-sec': { type: 'string', default: '10' },
    'write-ratio': { type: 'string', default: '0.5' },
    out: { type: 'string' },
  },
})

const levels = args.levels.split(',').map((s) => normalizeIsolation(s))
const stopId = parseStopId(args['stop-id'])
const concurrency = Number(args.concurrency)
const durationSec = Number(args['duration-sec'])
const writeRatio = Number(args['write-ratio'])

if (
  !Number.isInteger(concurrency) || concurrency < 1
  || !Number.isFinite(durationSec) || durationSec <= 0
  || !Number.isFinite(writeRatio) || writeRatio < 0 || writeRatio > 1
) {
  throw new Error('Invalid benchmark arguments.')
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))
  return Number(sorted[idx].toFixed(2))
}

const config = loadConfig(process.env, { cluster: false })
const txnLog = createTxnLog({ nodeId: config.nodeId })
const db = createDb(config, txnLog)

try {
  const baselineRow = await db.withTxn('bench_baseline', async (conn) => {
    const [rows] = await conn.query(
      'SELECT stop_id, service_date, service_type, station_code, departure_delay FROM services WHERE stop_id = ?',
      [stopId],
    )
    return rows[0] ?? null
  }, { readOnly: true })

  if (!baselineRow) {
    throw new Error(`Stop ${stopId} not found in database ${config.mysql.database}.`)
  }
  const baselineDelay = Number(baselineRow.departure_delay)
  const results = []

  for (const isolation of levels) {
    txnLog.clear()
    const latencies = []
    let reads = 0
    let writes = 0
    let failures = 0
    const startedMs = performance.now()
    const deadlineMs = startedMs + durationSec * 1000

    async function worker(workerIdx) {
      let iter = 0
      while (performance.now() < deadlineMs) {
        iter++
        const isWrite = Math.random() < writeRatio
        const t0 = performance.now()
        try {
          if (isWrite) {
            const nextDelay = (workerIdx * 1000 + iter) % 500
            await db.withTxn('bench_write', async (conn) => {
              await conn.query('SELECT departure_delay FROM services WHERE stop_id = ? FOR UPDATE', [stopId])
              await conn.query('UPDATE services SET departure_delay = ? WHERE stop_id = ?', [nextDelay, stopId])
            }, { isolation, readOnly: false, meta: { stopId } })
            writes++
          } else {
            await db.withTxn('bench_read', async (conn) => {
              await conn.query('SELECT departure_delay FROM services WHERE stop_id = ?', [stopId])
            }, { isolation, readOnly: true, meta: { stopId } })
            reads++
          }
          latencies.push(performance.now() - t0)
        } catch {
          failures++
        }
      }
    }

    await Promise.all(Array.from({ length: concurrency }, (_, i) => worker(i)))
    const elapsedSec = (performance.now() - startedMs) / 1000

    const entries = txnLog.list({ limit: 5000 })
    const retries = entries.filter((e) => e.outcome === 'retry').length
    const deadlocks = entries.reduce((acc, e) => acc + (e.error === 1213 ? 1 : 0), 0)
    const committed = reads + writes
    latencies.sort((a, b) => a - b)

    const summary = {
      isolation,
      nodeId: config.nodeId,
      stopId,
      concurrency,
      durationSec: Number(elapsedSec.toFixed(2)),
      writeRatio,
      committed,
      reads,
      writes,
      retries,
      deadlocks,
      failures,
      throughputTxnsPerSec: Number((committed / elapsedSec).toFixed(2)),
      p50Ms: percentile(latencies, 50),
      p95Ms: percentile(latencies, 95),
      p99Ms: percentile(latencies, 99),
    }
    results.push(summary)
    if (args.out) {
      await appendFile(args.out, JSON.stringify(summary) + '\n')
    }
  }

  // Restore baseline delay after benchmark trials.
  await db.withTxn('bench_restore', async (conn) => {
    await conn.query('UPDATE services SET departure_delay = ? WHERE stop_id = ?', [baselineDelay, stopId])
  })

  console.table(results.map((r) => ({
    isolation: r.isolation,
    committed: r.committed,
    reads: r.reads,
    writes: r.writes,
    retries: r.retries,
    deadlocks: r.deadlocks,
    failures: r.failures,
    txns_per_sec: r.throughputTxnsPerSec,
    p50_ms: r.p50Ms,
    p95_ms: r.p95Ms,
    p99_ms: r.p99Ms,
  })))
} finally {
  await db.close()
}
