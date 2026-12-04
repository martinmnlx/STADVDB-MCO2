// HTTP client for node-to-node calls. Nodes never open MySQL connections to each other.
import { HttpError, PeerError } from './errors.js'

// The peer was reachable but refused the request (validation error, wrong shard, ...).
export class PeerHttpError extends Error {
  constructor(nodeId, status, body) {
    super(`Node ${nodeId} answered HTTP ${status}: ${body?.message ?? body?.error ?? 'no detail'}`)
    this.nodeId = nodeId
    this.status = status
    this.body = body
  }
}

const UNAVAILABLE = new Set([502, 503, 504])

export function createPeers(config, fetchImpl = fetch) {
  async function call(nodeId, method, path, { body, timeoutMs = config.peerTimeoutMs } = {}) {
    const origin = config.peers[nodeId]
    if (!origin) throw new Error(`No URL configured for node ${nodeId}.`)
    let response
    let data = null
    try {
      response = await fetchImpl(new URL(path, origin), {
        method,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          'x-replication-token': config.token,
          ...(body !== undefined && { 'content-type': 'application/json' }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      })
      const text = await response.text()
      try { data = text ? JSON.parse(text) : null } catch { data = null }
    } catch (error) {
      throw new PeerError(nodeId, `Node ${nodeId} unreachable (${error.cause?.code ?? error.name}).`, error)
    }
    // 502/503/504 mean "the node (or its proxy or database) is down", which is the same as unreachable.
    if (UNAVAILABLE.has(response.status)) {
      throw new PeerError(nodeId, `Node ${nodeId} unavailable (HTTP ${response.status}).`)
    }
    return { status: response.status, ok: response.ok, data }
  }

  return {
    // Push one replicated operation. Resolves on any 2xx (applied, stale and duplicate are all acknowledgements).
    async replicate(nodeId, message) {
      const result = await call(nodeId, 'POST', '/api/replicate', { body: message })
      if (!result.ok) throw new PeerHttpError(nodeId, result.status, result.data)
      return result.data
    },

    // Ask Node 1 to take the row lock, run the write and push it to the owning shard.
    async coordinate(request, entryNode) {
      const result = await call(1, 'POST', '/api/internal/coordinate', {
        body: { request, entryNode },
        timeoutMs: config.coordinateTimeoutMs,
      })
      if (result.ok) return result.data
      if (result.status === 401 || result.status === 403) {
        throw new HttpError(502, 'peer_auth_failed', 'REPLICATION_TOKEN does not match the one on node 1.')
      }
      throw new HttpError(result.status, result.data?.error ?? 'coordinator_error', result.data?.message ?? 'Node 1 rejected the write.')
    },

    // Forward a write to the other shard when Node 1 is down and the entry shard does not own the row.
    async forwardWrite(nodeId, request, entryNode) {
      const result = await call(nodeId, 'POST', '/api/internal/forward', {
        body: { request, entryNode },
        timeoutMs: config.coordinateTimeoutMs,
      })
      if (result.ok) return result.data
      if (result.status === 401 || result.status === 403) {
        throw new HttpError(502, 'peer_auth_failed', `REPLICATION_TOKEN does not match the one on node ${nodeId}.`)
      }
      throw new HttpError(result.status, result.data?.error ?? 'forward_error', result.data?.message ?? `Node ${nodeId} rejected the write.`)
    },

    // Read a row stored on another node. Resolves null when that node answers 404.
    async readRemote(nodeId, stopId) {
      const result = await call(nodeId, 'GET', `/api/internal/services/${stopId}`)
      if (result.ok) return result.data
      if (result.status === 404) return null
      throw new HttpError(502, 'peer_error', `Node ${nodeId} answered HTTP ${result.status}.`)
    },
  }
}
