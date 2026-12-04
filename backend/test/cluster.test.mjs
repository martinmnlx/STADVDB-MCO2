import assert from 'node:assert/strict'
import { after, beforeEach, describe, it } from 'node:test'
import { loadConfig, normalizeIsolation } from '../src/config.js'
import { createPeers } from '../src/peers.js'
import { createRecoveryAdapter } from '../src/recovery-db.js'
import { createApp } from '../src/routes.js'
import { createServices } from '../src/services.js'
import { CENTRAL, OTHER_SHARD, SPRINTER_SHARD, isSprinter, otherShard, ownerShardOf } from '../src/topology.js'
import { createTxnLog } from '../src/txnlog.js'
import { parseDelay, parseOpId, parseReplicationMessage, parseServiceRow, parseStopId, parseWriteRequest } from '../src/validate.js'

function createFakeDb(nodeId, initialRows, txnLog, { defaultHoldMs = 0 } = {}) {
  const state = {
    services: new Map(initialRows.map((r) => [r.stop_id, { ...r }])),
    rowVersions: new Map(),
    applied: new Map(),
    outbox: [],
    nextSeq: 1,
    locks: new Map(),
  }

  async function acquireLock(stopId, heldLocks) {
    if (heldLocks.has(stopId)) return
    while (state.locks.has(stopId)) {
      await state.locks.get(stopId)
    }
    let release
    const promise = new Promise((resolve) => { release = resolve })
    state.locks.set(stopId, promise)
    heldLocks.set(stopId, () => {
      if (state.locks.get(stopId) === promise) state.locks.delete(stopId)
      release()
    })
  }

  function cloneState() {
    return {
      services: new Map([...state.services.entries()].map(([k, v]) => [k, { ...v }])),
      rowVersions: new Map([...state.rowVersions.entries()].map(([k, v]) => [k, { ...v }])),
      applied: new Map([...state.applied.entries()].map(([k, v]) => [k, { ...v }])),
      outbox: state.outbox.map((o) => ({ ...o })),
      nextSeq: state.nextSeq,
    }
  }

  function restoreState(snap) {
    state.services = snap.services
    state.rowVersions = snap.rowVersions
    state.applied = snap.applied
    state.outbox = snap.outbox
    state.nextSeq = snap.nextSeq
  }

  async function execSql(sql, params = [], heldLocks = new Map()) {
    const q = sql.replace(/\s+/g, ' ').trim()

    if (q === 'SELECT 1') return [[{ 1: 1 }], []]
    if (q === 'SELECT COUNT(*) AS recordCount FROM services') return [[{ recordCount: state.services.size }], []]

    if (q.startsWith('SELECT stop_id, service_date, service_type, station_code, departure_delay FROM services WHERE stop_id = ? FOR UPDATE')) {
      await acquireLock(Number(params[0]), heldLocks)
      const row = state.services.get(Number(params[0]))
      return [row ? [{ ...row }] : [], []]
    }

    if (q.startsWith('SELECT stop_id, service_date, service_type, station_code, departure_delay FROM services WHERE stop_id = ?')) {
      const row = state.services.get(Number(params[0]))
      return [row ? [{ ...row }] : [], []]
    }

    if (q.startsWith('SELECT stop_id FROM services WHERE stop_id = ? FOR UPDATE')) {
      await acquireLock(Number(params[0]), heldLocks)
      const row = state.services.get(Number(params[0]))
      return [row ? [{ stop_id: row.stop_id }] : [], []]
    }

    if (q.startsWith('INSERT INTO services (stop_id, service_date, service_type, station_code, departure_delay) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE')) {
      const row = {
        stop_id: Number(params[0]),
        service_date: String(params[1]),
        service_type: params[2],
        station_code: params[3],
        departure_delay: Number(params[4]),
      }
      state.services.set(row.stop_id, row)
      return [{ affectedRows: 1 }, []]
    }

    if (q.startsWith('INSERT INTO services (stop_id, service_date, service_type, station_code, departure_delay) VALUES (?, ?, ?, ?, ?)')) {
      const stopId = Number(params[0])
      if (state.services.has(stopId)) {
        const err = new Error('Duplicate entry')
        err.errno = 1062
        throw err
      }
      state.services.set(stopId, {
        stop_id: stopId,
        service_date: String(params[1]),
        service_type: params[2],
        station_code: params[3],
        departure_delay: Number(params[4]),
      })
      return [{ affectedRows: 1 }, []]
    }

    if (q.startsWith('UPDATE services SET departure_delay = ? WHERE stop_id = ?')) {
      const row = state.services.get(Number(params[1]))
      if (row) row.departure_delay = Number(params[0])
      return [{ affectedRows: row ? 1 : 0 }, []]
    }

    if (q.startsWith('DELETE FROM services WHERE stop_id = ?')) {
      const deleted = state.services.delete(Number(params[0]))
      return [{ affectedRows: deleted ? 1 : 0 }, []]
    }

    if (q.startsWith('SELECT last_version_ts, last_op_id FROM row_versions WHERE stop_id = ? FOR UPDATE')) {
      await acquireLock(Number(params[0]), heldLocks)
      const v = state.rowVersions.get(Number(params[0]))
      return [v ? [{ ...v }] : [], []]
    }

    if (q.startsWith('SELECT last_version_ts FROM row_versions WHERE stop_id = ? FOR UPDATE')) {
      await acquireLock(Number(params[0]), heldLocks)
      const v = state.rowVersions.get(Number(params[0]))
      return [v ? [{ last_version_ts: v.last_version_ts }] : [], []]
    }

    if (q.startsWith('INSERT INTO row_versions')) {
      state.rowVersions.set(Number(params[0]), {
        last_version_ts: Number(params[1]),
        last_op_id: params[2],
      })
      return [{ affectedRows: 1 }, []]
    }

    if (q.startsWith('SELECT op_id FROM replication_applied WHERE op_id = ?')) {
      const hit = state.applied.get(params[0])
      return [hit ? [{ op_id: hit.op_id }] : [], []]
    }

    if (q.startsWith('INSERT IGNORE INTO replication_applied')) {
      if (!state.applied.has(params[0])) {
        state.applied.set(params[0], {
          op_id: params[0],
          source_node: Number(params[1]),
          stop_id: Number(params[2]),
          op_type: params[3],
          version_ts: Number(params[4]),
        })
      }
      return [{ affectedRows: 1 }, []]
    }

    if (q.startsWith('INSERT INTO replication_applied')) {
      if (state.applied.has(params[0])) {
        const err = new Error('Duplicate applied op')
        err.errno = 1062
        throw err
      }
      state.applied.set(params[0], {
        op_id: params[0],
        source_node: Number(params[1]),
        stop_id: Number(params[2]),
        op_type: params[3],
        version_ts: Number(params[4]),
      })
      return [{ affectedRows: 1 }, []]
    }

    if (q.startsWith('INSERT INTO replication_outbox')) {
      const entry = {
        seq: state.nextSeq++,
        op_id: params[0],
        source_node: Number(params[1]),
        dest_node: Number(params[2]),
        op_type: params[3],
        stop_id: Number(params[4]),
        service_date: params[5],
        service_type: params[6],
        station_code: params[7],
        departure_delay: params[8] === null ? null : Number(params[8]),
        version_ts: Number(params[9]),
        created_at: new Date().toISOString(),
        acked_at: null,
        attempts: 0,
        last_error: null,
      }
      state.outbox.push(entry)
      return [{ affectedRows: 1 }, []]
    }

    if (q.startsWith('UPDATE replication_outbox SET acked_at = CURRENT_TIMESTAMP(6)')) {
      const entry = state.outbox.find((o) => o.op_id === params[0])
      if (entry) {
        entry.acked_at = new Date().toISOString()
        entry.attempts += 1
        entry.last_error = null
      }
      return [{ affectedRows: entry ? 1 : 0 }, []]
    }

    if (q.startsWith('UPDATE replication_outbox SET attempts = attempts + 1')) {
      const entry = state.outbox.find((o) => o.op_id === params[1])
      if (entry) {
        entry.attempts += 1
        entry.last_error = params[0]
      }
      return [{ affectedRows: entry ? 1 : 0 }, []]
    }

    if (q.includes('FROM replication_outbox WHERE dest_node = ? AND acked_at IS NULL')) {
      const destNode = Number(params[0])
      const limit = Number(params[1])
      const rows = state.outbox
        .filter((o) => o.dest_node === destNode && o.acked_at === null)
        .sort((a, b) => a.seq - b.seq)
        .slice(0, limit)
        .map((o) => ({ ...o }))
      return [rows, []]
    }

    if (q.includes('FROM replication_outbox WHERE acked_at IS NULL GROUP BY dest_node')) {
      const grouped = new Map()
      for (const o of state.outbox) {
        if (o.acked_at !== null) continue
        const cur = grouped.get(o.dest_node) ?? { dest_node: o.dest_node, pending_count: 0, oldest_at: o.created_at }
        cur.pending_count += 1
        grouped.set(o.dest_node, cur)
      }
      return [[...grouped.values()], []]
    }

    throw new Error(`Unsupported fake SQL on node ${nodeId}: ${q}`)
  }

  let txnQueue = Promise.resolve()

  return {
    state,
    reset(rows) {
      state.services = new Map(rows.map((r) => [r.stop_id, { ...r }]))
      state.rowVersions.clear()
      state.applied.clear()
      state.outbox.length = 0
      state.nextSeq = 1
      state.locks.clear()
    },
    pool: {
      query(sql, params) {
        return execSql(sql, params)
      },
    },
    async withTxn(label, fn, options = {}) {
      const { readOnly = false, isolation = 'REPEATABLE READ', hold = defaultHoldMs, meta = {} } = options
      const heldLocks = new Map()
      const startedAt = new Date()
      const conn = {
        query(sql, params) {
          return execSql(sql, params, heldLocks)
        },
      }
      // Snapshot rollback only when writing; row locks serialize concurrent writers per stop_id.
      const snap = readOnly ? null : cloneState()
      try {
        const result = await fn(conn)
        if (hold > 0) await new Promise((r) => setTimeout(r, hold))
        const committedAt = new Date()
        txnLog.record({
          label,
          ...meta,
          isolation,
          readOnly,
          retries: 0,
          deadlocks: 0,
          outcome: 'committed',
          startedAt: startedAt.toISOString(),
          committedAt: committedAt.toISOString(),
          durationMs: committedAt - startedAt,
        })
        return result
      } catch (err) {
        if (snap) restoreState(snap)
        txnLog.record({
          label,
          ...meta,
          isolation,
          readOnly,
          retries: 0,
          deadlocks: 0,
          outcome: 'rolled_back',
          error: err.code ?? err.message,
          startedAt: startedAt.toISOString(),
          committedAt: null,
          durationMs: Date.now() - startedAt,
        })
        throw err
      } finally {
        for (const release of heldLocks.values()) release()
        void txnQueue
      }
    },
    async ping() {
      return true
    },
    async close() {},
  }
}

describe('unit: topology, config, validate, txnlog', () => {
  it('routes Sprinter case-insensitively to Node 2 and others to Node 3', () => {
    assert.equal(isSprinter('Sprinter'), true)
    assert.equal(isSprinter('SPRINTER'), true)
    assert.equal(isSprinter('Intercity'), false)
    assert.equal(ownerShardOf('sprinter'), SPRINTER_SHARD)
    assert.equal(ownerShardOf('Intercity'), OTHER_SHARD)
    assert.equal(otherShard(SPRINTER_SHARD), OTHER_SHARD)
    assert.equal(otherShard(OTHER_SHARD), SPRINTER_SHARD)
  })

  it('normalizes isolation levels and rejects READ UNCOMMITTED', () => {
    assert.equal(normalizeIsolation('repeatable_read'), 'REPEATABLE READ')
    assert.equal(normalizeIsolation('read-committed'), 'READ COMMITTED')
    assert.equal(normalizeIsolation('serializable'), 'SERIALIZABLE')
    assert.throws(() => normalizeIsolation('READ UNCOMMITTED'), /DB_ISOLATION_LEVEL/)
  })

  it('loads cluster and non-cluster config properly', () => {
    const cfg = loadConfig({
      NODE_ID: '1',
      DB_USER: 'app',
      PEER_2_URL: 'http://127.0.0.1:3001/',
      PEER_3_URL: 'http://127.0.0.1:3002',
      REPLICATION_TOKEN: 'secret-token-123',
    })
    assert.equal(cfg.nodeId, 1)
    assert.equal(cfg.peers[2], 'http://127.0.0.1:3001')
    assert.equal(cfg.peers[3], 'http://127.0.0.1:3002')

    const benchCfg = loadConfig({ NODE_ID: '2', DB_USER: 'app' }, { cluster: false })
    assert.deepEqual(benchCfg.peers, {})
  })

  it('validates service rows, write requests, and replication messages', () => {
    assert.equal(parseStopId('169557224'), 169557224)
    assert.throws(() => parseStopId('abc'), /stop_id/)
    assert.equal(parseDelay(0), 0)
    assert.throws(() => parseDelay(-1), /departure_delay/)

    const row = parseServiceRow({
      stop_id: 169557224,
      service_date: '2026-07-08',
      service_type: 'Sprinter',
      station_code: 'UT',
      departure_delay: 1,
    })
    assert.equal(row.station_code, 'UT')
    assert.throws(() => parseServiceRow({ ...row, service_date: '2026-02-30' }), /calendar date/)

    const req = parseWriteRequest({ kind: 'patch', stopId: 169557224, delay: 4 })
    assert.equal(req.delay, 4)

    const opId = parseOpId('11111111-2222-3333-4444-555555555555')
    const msg = parseReplicationMessage({
      op_id: opId,
      source_node: 1,
      dest_node: 2,
      op_type: 'upsert',
      stop_id: 169557224,
      version_ts: 1000,
      row,
    })
    assert.equal(msg.dest_node, 2)
    assert.throws(
      () => parseReplicationMessage({ ...msg, dest_node: 3 }),
      /wrong_shard|belongs on shard 2/,
    )
  })

  it('records, filters, and clears txnLog', () => {
    const log = createTxnLog({ nodeId: 1, capacity: 3 })
    log.record({ stopId: 1, startedAt: '2026-12-01T00:00:00.000Z' })
    log.record({ stopId: 2, startedAt: '2026-12-01T00:00:01.000Z' })
    log.record({ stopId: 1, startedAt: '2026-12-01T00:00:02.000Z' })
    log.record({ stopId: 1, startedAt: '2026-12-01T00:00:03.000Z' })
    assert.equal(log.list().length, 3)
    assert.equal(log.list({ stopId: 1 }).length, 2)
    log.clear()
    assert.equal(log.list().length, 0)
  })
})

describe('integration: 3-node HTTP cluster (C1-C3, F1-F4, transparency)', () => {
  const SPRINTER_ROW = {
    stop_id: 169557224,
    service_date: '2026-07-08',
    service_type: 'Sprinter',
    station_code: 'UT',
    departure_delay: 1,
  }
  const INTERCITY_ROW = {
    stop_id: 169557087,
    service_date: '2026-07-08',
    service_type: 'Intercity',
    station_code: 'ASD',
    departure_delay: 2,
  }
  const TOKEN = 'test-cluster-token-123'

  const nodes = {}
  const configs = {}

  async function startNode(nodeId) {
    const n = nodes[nodeId]
    await new Promise((resolve) => {
      n.server = n.app.listen(0, '127.0.0.1', () => {
        const { port } = n.server.address()
        n.origin = `http://127.0.0.1:${port}`
        resolve()
      })
    })
  }

  async function restartNodeOnSamePort(nodeId) {
    const n = nodes[nodeId]
    const port = Number(new URL(n.origin).port)
    await new Promise((resolve) => {
      n.server = n.app.listen(port, '127.0.0.1', resolve)
    })
  }

  async function stopNode(nodeId) {
    const n = nodes[nodeId]
    if (!n.server?.listening) return
    await new Promise((resolve) => n.server.close(resolve))
  }

  // Boot 3 nodes once, bind ephemeral ports, then populate peer URLs.
  const bootPromise = (async () => {
    for (const nodeId of [CENTRAL, SPRINTER_SHARD, OTHER_SHARD]) {
      const txnLog = createTxnLog({ nodeId })
      const db = createFakeDb(nodeId, [], txnLog)
      const cfg = {
        nodeId,
        port: 0,
        isolation: 'REPEATABLE READ',
        txnHoldMs: 15,
        peers: {},
        token: TOKEN,
        peerTimeoutMs: 1000,
        coordinateTimeoutMs: 3000,
        replayIntervalMs: 60_000,
        replayBatchSize: 50,
        appVersion: 'test-1.0.0',
      }
      configs[nodeId] = cfg
      const peers = createPeers(cfg)
      const recovery = createRecoveryAdapter({ config: cfg, db, peers })
      const services = createServices({ config: cfg, db, peers, recovery })
      const app = createApp({ config: cfg, db, services, recovery, txnLog })
      nodes[nodeId] = { nodeId, cfg, db, txnLog, peers, recovery, services, app, server: null, origin: '' }
      await startNode(nodeId)
    }

    for (const id of [CENTRAL, SPRINTER_SHARD, OTHER_SHARD]) {
      for (const peerId of [CENTRAL, SPRINTER_SHARD, OTHER_SHARD]) {
        if (id !== peerId) configs[id].peers[peerId] = nodes[peerId].origin
      }
    }
  })()

  beforeEach(async () => {
    await bootPromise
    for (const id of [CENTRAL, SPRINTER_SHARD, OTHER_SHARD]) {
      if (!nodes[id].server.listening) await restartNodeOnSamePort(id)
      nodes[id].txnLog.clear()
    }
    nodes[1].db.reset([SPRINTER_ROW, INTERCITY_ROW])
    nodes[2].db.reset([SPRINTER_ROW])
    nodes[3].db.reset([INTERCITY_ROW])
  })

  after(async () => {
    for (const id of [CENTRAL, SPRINTER_SHARD, OTHER_SHARD]) {
      await stopNode(id)
    }
  })

  async function api(nodeId, method, path, body) {
    const res = await fetch(`${nodes[nodeId].origin}${path}`, {
      method,
      headers: {
        ...(body !== undefined && { 'content-type': 'application/json' }),
        ...(path.startsWith('/api/internal') || path === '/api/replicate' ? { 'x-replication-token': TOKEN } : {}),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    })
    return { status: res.status, body: await res.json() }
  }

  it('provides data transparency across shards and supports POST + DELETE', async () => {
    for (const [nodeId, recordCount] of [[1, 2], [2, 1], [3, 1]]) {
      const health = await api(nodeId, 'GET', '/api/health')
      assert.equal(health.status, 200)
      assert.equal(health.body.recordCount, recordCount)
    }

    const readSprinterFromNode3 = await api(3, 'GET', `/api/services/${SPRINTER_ROW.stop_id}`)
    assert.equal(readSprinterFromNode3.status, 200)
    assert.equal(readSprinterFromNode3.body.service_type, 'Sprinter')

    const readIntercityFromNode2 = await api(2, 'GET', `/api/services/${INTERCITY_ROW.stop_id}`)
    assert.equal(readIntercityFromNode2.status, 200)
    assert.equal(readIntercityFromNode2.body.station_code, 'ASD')

    const newSprinter = {
      stop_id: 999000111,
      service_date: '2026-07-09',
      service_type: 'Sprinter',
      station_code: 'RTD',
      departure_delay: 4,
    }
    const created = await api(3, 'POST', '/api/services', newSprinter)
    assert.equal(created.status, 201)
    assert.equal(created.body.replication_status, 'confirmed')
    assert.equal(nodes[1].db.state.services.get(999000111)?.departure_delay, 4)
    assert.equal(nodes[2].db.state.services.get(999000111)?.departure_delay, 4)
    assert.equal(nodes[3].db.state.services.has(999000111), false)

    const removed = await api(3, 'DELETE', '/api/services/999000111')
    assert.equal(removed.status, 200)
    assert.equal(removed.body.deleted, true)
    assert.equal(removed.body.replication_status, 'confirmed')
    assert.equal(nodes[1].db.state.services.has(999000111), false)
    assert.equal(nodes[2].db.state.services.has(999000111), false)
  })

  it('C1: handles concurrent reads across Node 1 and Node 2', async () => {
    const [r1, r2] = await Promise.all([
      api(1, 'GET', `/api/services/${SPRINTER_ROW.stop_id}`),
      api(2, 'GET', `/api/services/${SPRINTER_ROW.stop_id}`),
    ])
    assert.equal(r1.status, 200)
    assert.equal(r2.status, 200)
    assert.equal(r1.body.departure_delay, 1)
    assert.equal(r2.body.departure_delay, 1)
    assert.equal(nodes[1].txnLog.list({ stopId: SPRINTER_ROW.stop_id }).length >= 1, true)
    assert.equal(nodes[2].txnLog.list({ stopId: SPRINTER_ROW.stop_id }).length >= 1, true)
  })

  it('C2: concurrent write on Node 1 and read on Node 2 converge', async () => {
    const [w, r] = await Promise.all([
      api(1, 'PATCH', `/api/services/${SPRINTER_ROW.stop_id}`, { departure_delay: 3 }),
      api(2, 'GET', `/api/services/${SPRINTER_ROW.stop_id}`),
    ])
    assert.equal(w.status, 200)
    assert.equal(w.body.replication_status, 'confirmed')
    assert.equal([1, 3].includes(r.body.departure_delay), true)

    const after1 = await api(1, 'GET', `/api/services/${SPRINTER_ROW.stop_id}`)
    const after2 = await api(2, 'GET', `/api/services/${SPRINTER_ROW.stop_id}`)
    assert.equal(after1.body.departure_delay, 3)
    assert.equal(after2.body.departure_delay, 3)
  })

  it('C3: concurrent conflicting writes from Node 1 and Node 2 converge with zero divergence', async () => {
    const [w1, w2] = await Promise.all([
      api(1, 'PATCH', `/api/services/${SPRINTER_ROW.stop_id}`, { departure_delay: 3 }),
      api(2, 'PATCH', `/api/services/${SPRINTER_ROW.stop_id}`, { departure_delay: 5 }),
    ])
    assert.equal(w1.status, 200)
    assert.equal(w2.status, 200)
    assert.equal(w1.body.replication_status, 'confirmed')
    assert.equal(w2.body.replication_status, 'confirmed')

    const d1 = nodes[1].db.state.services.get(SPRINTER_ROW.stop_id).departure_delay
    const d2 = nodes[2].db.state.services.get(SPRINTER_ROW.stop_id).departure_delay
    assert.equal(d1, d2)
    assert.equal([3, 5].includes(d1), true)
  })

  it('F1-F2: queues shard writes when Node 1 is offline, serves read fallback, and recovers idempotently', async () => {
    await stopNode(1)

    const w1 = await api(2, 'PATCH', `/api/services/${SPRINTER_ROW.stop_id}`, { departure_delay: 3 })
    assert.equal(w1.status, 200)
    assert.equal(w1.body.replication_status, 'pending')

    const w2 = await api(2, 'PATCH', `/api/services/${SPRINTER_ROW.stop_id}`, { departure_delay: 5 })
    assert.equal(w2.status, 200)
    assert.equal(w2.body.replication_status, 'pending')
    assert.equal(nodes[2].db.state.services.get(SPRINTER_ROW.stop_id).departure_delay, 5)
    assert.equal(nodes[1].db.state.services.get(SPRINTER_ROW.stop_id).departure_delay, 1)

    // Read transparency fallback to Node 3 while Node 1 is down.
    const intercityViaNode2 = await api(2, 'GET', `/api/services/${INTERCITY_ROW.stop_id}`)
    assert.equal(intercityViaNode2.status, 200)
    assert.equal(intercityViaNode2.body.departure_delay, 2)

    await restartNodeOnSamePort(1)
    const replayRes = await api(2, 'POST', '/api/internal/replay', { targetNodeId: 1 })
    assert.equal(replayRes.status, 200)
    assert.equal(replayRes.body.byDestination[1].replayed, 2)
    assert.equal(nodes[1].db.state.services.get(SPRINTER_ROW.stop_id).departure_delay, 5)
    assert.equal((await nodes[2].recovery.pendingSummary()).length, 0)

    // Re-delivering the first operation must be ignored as duplicate.
    const dupRes = await api(1, 'POST', '/api/replicate', {
      op_id: w1.body.op_id,
      source_node: 2,
      dest_node: 1,
      op_type: 'upsert',
      stop_id: SPRINTER_ROW.stop_id,
      version_ts: w1.body.version_ts,
      row: { ...SPRINTER_ROW, departure_delay: 3 },
    })
    assert.equal(dupRes.status, 200)
    assert.equal(dupRes.body.status, 'duplicate')
    assert.equal(nodes[1].db.state.services.get(SPRINTER_ROW.stop_id).departure_delay, 5)

    // Delivering a brand-new op with an older version_ts must be rejected as stale.
    const staleRes = await api(1, 'POST', '/api/replicate', {
      op_id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      source_node: 2,
      dest_node: 1,
      op_type: 'upsert',
      stop_id: SPRINTER_ROW.stop_id,
      version_ts: w1.body.version_ts - 1,
      row: { ...SPRINTER_ROW, departure_delay: 99 },
    })
    assert.equal(staleRes.status, 200)
    assert.equal(staleRes.body.status, 'stale')
    assert.equal(nodes[1].db.state.services.get(SPRINTER_ROW.stop_id).departure_delay, 5)
  })

  it('F3-F4: queues central writes when Shard 2 is offline and catches up on recovery', async () => {
    await stopNode(2)

    const w1 = await api(1, 'PATCH', `/api/services/${SPRINTER_ROW.stop_id}`, { departure_delay: 7 })
    assert.equal(w1.status, 200)
    assert.equal(w1.body.replication_status, 'pending')

    const w2 = await api(1, 'PATCH', `/api/services/${SPRINTER_ROW.stop_id}`, { departure_delay: 9 })
    assert.equal(w2.status, 200)
    assert.equal(w2.body.replication_status, 'pending')
    assert.equal(nodes[1].db.state.services.get(SPRINTER_ROW.stop_id).departure_delay, 9)
    assert.equal(nodes[2].db.state.services.get(SPRINTER_ROW.stop_id).departure_delay, 1)

    await restartNodeOnSamePort(2)
    const replayRes = await api(1, 'POST', '/api/internal/replay', { targetNodeId: 2 })
    assert.equal(replayRes.status, 200)
    assert.equal(replayRes.body.byDestination[2].replayed, 2)
    assert.equal(nodes[2].db.state.services.get(SPRINTER_ROW.stop_id).departure_delay, 9)
    assert.equal((await nodes[1].recovery.pendingSummary()).length, 0)
  })
})
