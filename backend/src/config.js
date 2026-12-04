// Reads and validates environment variables. Fails fast with a readable message.
import { ALL_NODES } from './topology.js'

export const ISOLATION_LEVELS = ['READ COMMITTED', 'REPEATABLE READ', 'SERIALIZABLE']

// Accepts "read committed", "READ_COMMITTED", "repeatable-read", etc. READ UNCOMMITTED is deliberately rejected.
export function normalizeIsolation(value) {
  const key = String(value ?? '').trim().toUpperCase().replace(/[-_\s]+/g, ' ')
  if (!ISOLATION_LEVELS.includes(key)) {
    throw new Error(`DB_ISOLATION_LEVEL must be one of ${ISOLATION_LEVELS.join(', ')} (got "${value}").`)
  }
  return key
}

function integer(env, name, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const raw = env[name]
  if (raw === undefined || raw === '') return fallback
  const value = Number(raw)
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer from ${min} to ${max} (got "${raw}").`)
  }
  return value
}

function origin(env, name) {
  const raw = env[name]
  if (!raw) throw new Error(`${name} is required (example: http://10.20.200.164:3000).`)
  let url
  try {
    url = new URL(raw)
  } catch {
    throw new Error(`${name} is not a valid URL: "${raw}".`)
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error(`${name} must be an http(s) URL without credentials.`)
  }
  return url.origin
}

// options.cluster = false skips peer URLs and the replication token (used by the benchmark script).
export function loadConfig(env = process.env, { cluster = true } = {}) {
  const nodeId = Number(env.NODE_ID)
  if (!ALL_NODES.includes(nodeId)) throw new Error('NODE_ID must be 1, 2 or 3.')

  if (!env.DB_USER) throw new Error('DB_USER is required.')

  const peers = {}
  let token = ''
  if (cluster) {
    for (const id of ALL_NODES) {
      if (id !== nodeId) peers[id] = origin(env, `PEER_${id}_URL`)
    }
    token = env.REPLICATION_TOKEN ?? ''
    if (token.length < 8) throw new Error('REPLICATION_TOKEN is required (at least 8 characters, same value on all 3 nodes).')
  }

  const peerTimeoutMs = integer(env, 'PEER_TIMEOUT_MS', 2000, { min: 100 })

  return {
    nodeId,
    port: integer(env, 'PORT', 3000, { min: 1, max: 65535 }),
    isolation: normalizeIsolation(env.DB_ISOLATION_LEVEL ?? 'REPEATABLE READ'),
    mysql: {
      host: env.DB_HOST ?? '127.0.0.1',
      port: integer(env, 'DB_PORT', 3306, { min: 1, max: 65535 }),
      user: env.DB_USER,
      password: env.DB_PASSWORD ?? '',
      database: env.DB_NAME ?? 'stadvdb_mco2',
    },
    poolSize: integer(env, 'DB_POOL_SIZE', 20, { min: 1, max: 200 }),
    lockWaitTimeoutSec: integer(env, 'LOCK_WAIT_TIMEOUT_SEC', 5, { min: 1, max: 60 }),
    maxTxnRetries: integer(env, 'MAX_TXN_RETRIES', 5, { min: 0, max: 20 }),
    // Debug aid: keep every client-facing transaction open this long before COMMIT so that
    // overlap between nodes can be shown (C1-C3). Keep 0 for normal use and benchmarks.
    txnHoldMs: integer(env, 'TXN_HOLD_MS', 0, { min: 0, max: 10_000 }),
    peers,
    token,
    peerTimeoutMs,
    coordinateTimeoutMs: integer(env, 'COORDINATE_TIMEOUT_MS', Math.max(peerTimeoutMs * 2, 5000), { min: 200 }),
    replayIntervalMs: integer(env, 'REPLAY_INTERVAL_MS', 1500, { min: 100, max: 60_000 }),
    replayBatchSize: integer(env, 'REPLAY_BATCH_SIZE', 50, { min: 1, max: 1000 }),
    txnLogFile: env.TXN_LOG_FILE ?? '',
    appVersion: env.APP_VERSION ?? '1.0.0',
  }
}
