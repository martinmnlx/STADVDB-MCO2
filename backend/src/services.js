// Distributed read/write routing and Node 1 coordinator logic.
import { randomUUID } from 'node:crypto'
import { HttpError, PeerError } from './errors.js'
import { CENTRAL, otherShard, ownerShardOf } from './topology.js'

function formatRow(row) {
  return {
    stop_id: Number(row.stop_id),
    service_date: String(row.service_date),
    service_type: row.service_type,
    station_code: row.station_code,
    departure_delay: Number(row.departure_delay),
  }
}

export function createServices({ config, db, peers, recovery }) {
  async function readService(stopId, { localOnly = false } = {}) {
    const localRow = await db.withTxn('read_service', async (conn) => {
      const [rows] = await conn.query(
        'SELECT stop_id, service_date, service_type, station_code, departure_delay FROM services WHERE stop_id = ?',
        [stopId],
      )
      return rows.length > 0 ? formatRow(rows[0]) : null
    }, { readOnly: true, hold: config.txnHoldMs, meta: { stopId } })

    if (localRow !== null) return localRow
    if (localOnly || config.nodeId === CENTRAL) return null

    try {
      return await peers.readRemote(CENTRAL, stopId)
    } catch (error) {
      if (!(error instanceof PeerError)) throw error
      try {
        return await peers.readRemote(otherShard(config.nodeId), stopId)
      } catch (fallbackError) {
        if (fallbackError instanceof PeerError) {
          throw new HttpError(503, 'peers_unavailable', 'Unable to reach Node 1 or the other shard.')
        }
        throw fallbackError
      }
    }
  }

  async function applyLocalWrite({ request, entryNode, destNode, hold }) {
    const opId = randomUUID()
    const txnResult = await db.withTxn(`write_${request.kind}`, async (conn) => {
      const [versionRows] = await conn.query(
        'SELECT last_version_ts FROM row_versions WHERE stop_id = ? FOR UPDATE',
        [request.stopId],
      )
      const [rows] = await conn.query(
        'SELECT stop_id, service_date, service_type, station_code, departure_delay FROM services WHERE stop_id = ? FOR UPDATE',
        [request.stopId],
      )

      const existing = rows.length > 0 ? formatRow(rows[0]) : null
      const prevVersion = versionRows.length > 0 ? Number(versionRows[0].last_version_ts) : 0
      const versionTs = Math.max(Date.now(), prevVersion + 1)

      let savedRow = null
      let deletedRow = null
      let opType

      if (request.kind === 'insert') {
        if (existing) {
          throw new HttpError(409, 'already_exists', `Service ${request.stopId} already exists.`)
        }
        if (config.nodeId !== CENTRAL && ownerShardOf(request.row.service_type) !== config.nodeId) {
          throw new HttpError(
            400,
            'wrong_shard',
            `Row belongs on shard ${ownerShardOf(request.row.service_type)}, not node ${config.nodeId}.`,
          )
        }
        await conn.query(
          'INSERT INTO services (stop_id, service_date, service_type, station_code, departure_delay) VALUES (?, ?, ?, ?, ?)',
          [
            request.row.stop_id,
            request.row.service_date,
            request.row.service_type,
            request.row.station_code,
            request.row.departure_delay,
          ],
        )
        savedRow = { ...request.row }
        opType = 'upsert'
      } else if (request.kind === 'patch') {
        if (!existing) {
          throw new HttpError(404, 'not_found', `Service ${request.stopId} not found.`)
        }
        await conn.query('UPDATE services SET departure_delay = ? WHERE stop_id = ?', [request.delay, request.stopId])
        savedRow = { ...existing, departure_delay: request.delay }
        opType = 'upsert'
      } else if (request.kind === 'delete') {
        if (!existing) {
          throw new HttpError(404, 'not_found', `Service ${request.stopId} not found.`)
        }
        await conn.query('DELETE FROM services WHERE stop_id = ?', [request.stopId])
        deletedRow = existing
        opType = 'delete'
      } else {
        throw new HttpError(400, 'invalid_request', `Unknown write kind "${request.kind}".`)
      }

      await conn.query(
        `INSERT INTO row_versions (stop_id, last_version_ts, last_op_id)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE
           last_version_ts = VALUES(last_version_ts),
           last_op_id = VALUES(last_op_id)`,
        [request.stopId, versionTs, opId],
      )

      const effectiveServiceType = (savedRow ?? deletedRow).service_type
      const targetNode = destNode ?? (config.nodeId === CENTRAL ? ownerShardOf(effectiveServiceType) : CENTRAL)

      const message = await recovery.enqueueOutbox(conn, {
        opId,
        sourceNode: config.nodeId,
        destNode: targetNode,
        opType,
        stopId: request.stopId,
        row: savedRow,
        versionTs,
      })

      return { savedRow, deletedRow, effectiveServiceType, versionTs, opId, message }
    }, { readOnly: false, hold, meta: { stopId: request.stopId, entryNode, opId } })

    const delivery = await recovery.deliverNow(txnResult.message)
    const ownerShard = ownerShardOf(txnResult.effectiveServiceType)

    if (request.kind === 'delete') {
      return {
        deleted: true,
        stop_id: request.stopId,
        service_type: txnResult.effectiveServiceType,
        replication_status: delivery.status,
        op_id: txnResult.opId,
        version_ts: txnResult.versionTs,
        coordinator_node: config.nodeId,
        owner_shard: ownerShard,
      }
    }

    return {
      ...txnResult.savedRow,
      replication_status: delivery.status,
      op_id: txnResult.opId,
      version_ts: txnResult.versionTs,
      coordinator_node: config.nodeId,
      owner_shard: ownerShard,
    }
  }

  async function forwardToOtherShard(request, entryNode) {
    try {
      return await peers.forwardWrite(otherShard(config.nodeId), request, entryNode)
    } catch (error) {
      if (error instanceof PeerError) {
        throw new HttpError(503, 'peers_unavailable', 'Unable to reach Node 1 or the owning shard.')
      }
      throw error
    }
  }

  async function writeService(request, { entryNode = config.nodeId, forwarded = false } = {}) {
    if (config.nodeId === CENTRAL) {
      return applyLocalWrite({ request, entryNode, hold: config.txnHoldMs })
    }

    if (!forwarded) {
      try {
        return await peers.coordinate(request, entryNode)
      } catch (error) {
        if (!(error instanceof PeerError)) throw error
        // Node 1 is offline: fall back to owning shard direct execution + outbox to Node 1.
        if (request.kind === 'insert') {
          if (ownerShardOf(request.row.service_type) === config.nodeId) {
            return applyLocalWrite({ request, entryNode, destNode: CENTRAL, hold: config.txnHoldMs })
          }
          return forwardToOtherShard(request, entryNode)
        }

        try {
          return await applyLocalWrite({ request, entryNode, destNode: CENTRAL, hold: config.txnHoldMs })
        } catch (localError) {
          if (localError instanceof HttpError && localError.status === 404) {
            return forwardToOtherShard(request, entryNode)
          }
          throw localError
        }
      }
    }

    return applyLocalWrite({ request, entryNode, destNode: CENTRAL, hold: config.txnHoldMs })
  }

  return { readService, writeService }
}
