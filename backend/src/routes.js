// Express app wiring public service routes, internal coordination routes, and error handling.
import { timingSafeEqual } from 'node:crypto'
import express from 'express'
import { HttpError, PeerError } from './errors.js'
import { CENTRAL } from './topology.js'
import {
  parseDelay,
  parseReplicationMessage,
  parseServiceRow,
  parseStopId,
  parseWriteRequest,
} from './validate.js'

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next)
  }
}

function tokensEqual(provided, expected) {
  if (typeof provided !== 'string' || !expected) return false
  const a = Buffer.from(provided, 'utf8')
  const b = Buffer.from(expected, 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

export function createApp({ config, db, services, recovery, txnLog }) {
  const app = express()
  app.use(express.json({ limit: '1mb' }))

  function requireToken(req, _res, next) {
    const provided = req.get('x-replication-token')
    if (!tokensEqual(provided, config.token)) {
      return next(new HttpError(401, 'unauthorized', 'Missing or invalid x-replication-token.'))
    }
    return next()
  }

  app.get('/api/health', asyncHandler(async (_req, res) => {
    try {
      const [[{ recordCount }]] = await db.pool.query('SELECT COUNT(*) AS recordCount FROM services')
      const pendingOutbox = await recovery.pendingSummary()
      res.json({
        status: 'ok',
        nodeId: config.nodeId,
        isolation: config.isolation,
        appVersion: config.appVersion,
        recordCount: Number(recordCount),
        pendingOutbox,
      })
    } catch {
      res.status(503).json({
        status: 'error',
        nodeId: config.nodeId,
        error: 'db_unavailable',
      })
    }
  }))

  app.get('/api/services/:stopId', asyncHandler(async (req, res) => {
    const stopId = parseStopId(req.params.stopId)
    const row = await services.readService(stopId)
    if (!row) {
      throw new HttpError(404, 'not_found', `Service ${stopId} not found.`)
    }
    res.json(row)
  }))

  app.post('/api/services', asyncHandler(async (req, res) => {
    const row = parseServiceRow(req.body)
    const saved = await services.writeService({ kind: 'insert', stopId: row.stop_id, row })
    res.status(201).json(saved)
  }))

  app.patch('/api/services/:stopId', asyncHandler(async (req, res) => {
    const stopId = parseStopId(req.params.stopId)
    const delay = parseDelay(req.body?.departure_delay)
    const saved = await services.writeService({ kind: 'patch', stopId, delay })
    res.json(saved)
  }))

  app.delete('/api/services/:stopId', asyncHandler(async (req, res) => {
    const stopId = parseStopId(req.params.stopId)
    const result = await services.writeService({ kind: 'delete', stopId })
    res.json(result)
  }))

  app.post('/api/replicate', requireToken, asyncHandler(async (req, res) => {
    const message = parseReplicationMessage(req.body)
    const outcome = await recovery.receive(message)
    res.json(outcome)
  }))

  app.post('/api/internal/coordinate', requireToken, asyncHandler(async (req, res) => {
    if (config.nodeId !== CENTRAL) {
      throw new HttpError(400, 'not_coordinator', 'Only Node 1 acts as coordinator.')
    }
    const request = parseWriteRequest(req.body?.request)
    const entryNode = Number.isInteger(req.body?.entryNode) ? req.body.entryNode : config.nodeId
    const result = await services.writeService(request, { entryNode })
    res.status(request.kind === 'insert' ? 201 : 200).json(result)
  }))

  app.post('/api/internal/forward', requireToken, asyncHandler(async (req, res) => {
    if (config.nodeId === CENTRAL) {
      throw new HttpError(400, 'invalid_forward', 'Node 1 does not accept shard forward calls.')
    }
    const request = parseWriteRequest(req.body?.request)
    const entryNode = Number.isInteger(req.body?.entryNode) ? req.body.entryNode : config.nodeId
    const result = await services.writeService(request, { entryNode, forwarded: true })
    res.status(request.kind === 'insert' ? 201 : 200).json(result)
  }))

  app.get('/api/internal/services/:stopId', requireToken, asyncHandler(async (req, res) => {
    const stopId = parseStopId(req.params.stopId)
    const row = await services.readService(stopId, { localOnly: true })
    if (!row) {
      throw new HttpError(404, 'not_found', `Service ${stopId} not found on node ${config.nodeId}.`)
    }
    res.json(row)
  }))

  app.post('/api/internal/replay', requireToken, asyncHandler(async (req, res) => {
    const target = req.body?.targetNodeId
    const result = await recovery.replay(target ?? null)
    res.json(result)
  }))

  app.get('/api/internal/status', requireToken, asyncHandler(async (req, res) => {
    const stopId = req.query.stopId !== undefined ? parseStopId(req.query.stopId) : undefined
    const since = typeof req.query.since === 'string' ? req.query.since : undefined
    const limit = req.query.limit !== undefined ? Math.min(Number(req.query.limit) || 500, 5000) : 500
    const pendingOutbox = await recovery.pendingSummary()
    res.json({
      nodeId: config.nodeId,
      isolation: config.isolation,
      appVersion: config.appVersion,
      pendingOutbox,
      txnLog: txnLog.list({ stopId, since, limit }),
    })
  }))

  app.delete('/api/internal/txn-log', requireToken, (_req, res) => {
    txnLog.clear()
    res.json({ cleared: true })
  })

  app.use((error, _req, res, _next) => {
    if (error instanceof HttpError) {
      return res.status(error.status).json(error.toBody())
    }
    if (error instanceof PeerError) {
      return res.status(503).json({ error: 'peer_unavailable', nodeId: error.nodeId, message: error.message })
    }
    if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
      return res.status(400).json({ error: 'invalid_json', message: 'Request body is not valid JSON.' })
    }
    console.error('[api-error]', error)
    return res.status(500).json({ error: 'internal_error', message: 'Internal server error.' })
  })

  return app
}
