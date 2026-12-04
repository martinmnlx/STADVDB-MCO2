// MySQL-backed outbox, idempotent receiver, and catch-up replay adapter.
import { randomUUID } from 'node:crypto'
import { HttpError, PeerError } from './errors.js'
import { PeerHttpError } from './peers.js'

export function createRecoveryAdapter({ config, db, peers }) {
  const replaying = new Set()
  let replayTimer = null

  function buildMessage(record) {
    return {
      op_id: record.op_id,
      source_node: Number(record.source_node),
      dest_node: Number(record.dest_node),
      op_type: record.op_type,
      stop_id: Number(record.stop_id),
      version_ts: Number(record.version_ts),
      row: record.op_type === 'upsert'
        ? {
            stop_id: Number(record.stop_id),
            service_date: String(record.service_date),
            service_type: record.service_type,
            station_code: record.station_code,
            departure_delay: Number(record.departure_delay),
          }
        : null,
    }
  }

  async function enqueueOutbox(conn, { opId, sourceNode, destNode, opType, stopId, row, versionTs }) {
    await conn.query(
      `INSERT INTO replication_outbox
        (op_id, source_node, dest_node, op_type, stop_id, service_date, service_type, station_code, departure_delay, version_ts)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        opId,
        sourceNode,
        destNode,
        opType,
        stopId,
        row ? row.service_date : null,
        row ? row.service_type : null,
        row ? row.station_code : null,
        row ? row.departure_delay : null,
        versionTs,
      ],
    )
    return buildMessage({
      op_id: opId,
      source_node: sourceNode,
      dest_node: destNode,
      op_type: opType,
      stop_id: stopId,
      service_date: row?.service_date ?? null,
      service_type: row?.service_type ?? null,
      station_code: row?.station_code ?? null,
      departure_delay: row?.departure_delay ?? null,
      version_ts: versionTs,
    })
  }

  async function markAcked(opId) {
    await db.pool.query(
      `UPDATE replication_outbox
          SET acked_at = CURRENT_TIMESTAMP(6),
              attempts = attempts + 1,
              last_error = NULL
        WHERE op_id = ?`,
      [opId],
    )
  }

  async function recordAttemptError(opId, errorMessage) {
    const truncated = String(errorMessage ?? 'unknown error').slice(0, 255)
    await db.pool.query(
      `UPDATE replication_outbox
          SET attempts = attempts + 1,
              last_error = ?
        WHERE op_id = ?`,
      [truncated, opId],
    )
  }

  async function deliverNow(message) {
    try {
      const ack = await peers.replicate(message.dest_node, message)
      await markAcked(message.op_id)
      return { status: 'confirmed', ack }
    } catch (error) {
      if (error instanceof PeerError) {
        await recordAttemptError(message.op_id, error.message)
        return { status: 'pending', error: error.message }
      }
      if (error instanceof PeerHttpError) {
        await recordAttemptError(message.op_id, error.message)
        throw new HttpError(502, 'replication_rejected', error.message)
      }
      throw error
    }
  }

  async function receive(rawMessage) {
    if (rawMessage.dest_node !== config.nodeId) {
      throw new HttpError(400, 'wrong_destination', `Message is for node ${rawMessage.dest_node}, not node ${config.nodeId}.`)
    }

    return db.withTxn('replicate_receive', async (conn) => {
      const [appliedRows] = await conn.query(
        'SELECT op_id FROM replication_applied WHERE op_id = ?',
        [rawMessage.op_id],
      )
      if (appliedRows.length > 0) {
        return { status: 'duplicate', op_id: rawMessage.op_id, stop_id: rawMessage.stop_id }
      }

      const [versionRows] = await conn.query(
        'SELECT last_version_ts, last_op_id FROM row_versions WHERE stop_id = ? FOR UPDATE',
        [rawMessage.stop_id],
      )
      await conn.query('SELECT stop_id FROM services WHERE stop_id = ? FOR UPDATE', [rawMessage.stop_id])

      if (versionRows.length > 0) {
        const existingVersion = Number(versionRows[0].last_version_ts)
        const existingOpId = versionRows[0].last_op_id
        if (
          existingVersion > rawMessage.version_ts
          || (existingVersion === rawMessage.version_ts && existingOpId > rawMessage.op_id)
        ) {
          await conn.query(
            `INSERT IGNORE INTO replication_applied (op_id, source_node, stop_id, op_type, version_ts)
             VALUES (?, ?, ?, ?, ?)`,
            [rawMessage.op_id, rawMessage.source_node, rawMessage.stop_id, rawMessage.op_type, rawMessage.version_ts],
          )
          return {
            status: 'stale',
            op_id: rawMessage.op_id,
            stop_id: rawMessage.stop_id,
            version_ts: existingVersion,
          }
        }
      }

      if (rawMessage.op_type === 'upsert') {
        const { row } = rawMessage
        await conn.query(
          `INSERT INTO services (stop_id, service_date, service_type, station_code, departure_delay)
           VALUES (?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             service_date = VALUES(service_date),
             service_type = VALUES(service_type),
             station_code = VALUES(station_code),
             departure_delay = VALUES(departure_delay)`,
          [row.stop_id, row.service_date, row.service_type, row.station_code, row.departure_delay],
        )
      } else {
        await conn.query('DELETE FROM services WHERE stop_id = ?', [rawMessage.stop_id])
      }

      await conn.query(
        `INSERT INTO row_versions (stop_id, last_version_ts, last_op_id)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE
           last_version_ts = VALUES(last_version_ts),
           last_op_id = VALUES(last_op_id)`,
        [rawMessage.stop_id, rawMessage.version_ts, rawMessage.op_id],
      )

      await conn.query(
        `INSERT INTO replication_applied (op_id, source_node, stop_id, op_type, version_ts)
         VALUES (?, ?, ?, ?, ?)`,
        [rawMessage.op_id, rawMessage.source_node, rawMessage.stop_id, rawMessage.op_type, rawMessage.version_ts],
      )

      return {
        status: 'applied',
        op_id: rawMessage.op_id,
        stop_id: rawMessage.stop_id,
        version_ts: rawMessage.version_ts,
      }
    }, { meta: { stopId: rawMessage.stop_id, opId: rawMessage.op_id } })
  }

  async function replayDestination(destNode) {
    if (replaying.has(destNode)) {
      return { replayed: 0, stoppedOnError: null, skippedInProgress: true }
    }
    replaying.add(destNode)
    let replayed = 0
    let stoppedOnError = null
    try {
      const [rows] = await db.pool.query(
        `SELECT seq, op_id, source_node, dest_node, op_type, stop_id,
                service_date, service_type, station_code, departure_delay, version_ts
           FROM replication_outbox
          WHERE dest_node = ? AND acked_at IS NULL
          ORDER BY seq ASC
          LIMIT ?`,
        [destNode, config.replayBatchSize],
      )
      for (const row of rows) {
        const message = buildMessage(row)
        try {
          await peers.replicate(destNode, message)
          await markAcked(message.op_id)
          replayed++
        } catch (error) {
          if (error instanceof PeerError || error instanceof PeerHttpError) {
            await recordAttemptError(message.op_id, error.message)
            stoppedOnError = error.message
            break
          }
          throw error
        }
      }
      return { replayed, stoppedOnError }
    } finally {
      replaying.delete(destNode)
    }
  }

  async function replay(targetNodeId = null) {
    const destNodes = targetNodeId !== null && targetNodeId !== undefined
      ? [Number(targetNodeId)]
      : Object.keys(config.peers).map(Number)
    const byDestination = {}
    for (const destNode of destNodes) {
      byDestination[destNode] = await replayDestination(destNode)
    }
    return { byDestination }
  }

  // Compatibility wrapper matching RecoveryNode.update(stopId, delay, destination).
  async function update(stopId, delay, destination) {
    const destNode = typeof destination === 'object' ? Number(destination.id) : Number(destination)
    const opId = randomUUID()
    const message = await db.withTxn('recovery_update', async (conn) => {
      const [versionRows] = await conn.query(
        'SELECT last_version_ts FROM row_versions WHERE stop_id = ? FOR UPDATE',
        [stopId],
      )
      const [rows] = await conn.query(
        'SELECT stop_id, service_date, service_type, station_code, departure_delay FROM services WHERE stop_id = ? FOR UPDATE',
        [stopId],
      )
      if (rows.length === 0) {
        throw new HttpError(404, 'not_found', `Service ${stopId} not found.`)
      }
      const prevVersion = versionRows.length > 0 ? Number(versionRows[0].last_version_ts) : 0
      const versionTs = Math.max(Date.now(), prevVersion + 1)
      await conn.query('UPDATE services SET departure_delay = ? WHERE stop_id = ?', [delay, stopId])
      await conn.query(
        `INSERT INTO row_versions (stop_id, last_version_ts, last_op_id)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE
           last_version_ts = VALUES(last_version_ts),
           last_op_id = VALUES(last_op_id)`,
        [stopId, versionTs, opId],
      )
      const updatedRow = { ...rows[0], stop_id: Number(rows[0].stop_id), departure_delay: delay }
      return enqueueOutbox(conn, {
        opId,
        sourceNode: config.nodeId,
        destNode,
        opType: 'upsert',
        stopId,
        row: updatedRow,
        versionTs,
      })
    }, { meta: { stopId, opId } })
    const delivery = await deliverNow(message)
    return { ...message, delivery }
  }

  async function pendingSummary() {
    const [rows] = await db.pool.query(
      `SELECT dest_node, COUNT(*) AS pending_count, MIN(created_at) AS oldest_at
         FROM replication_outbox
        WHERE acked_at IS NULL
        GROUP BY dest_node`,
    )
    return rows.map((r) => ({
      dest_node: Number(r.dest_node),
      pending_count: Number(r.pending_count),
      oldest_at: r.oldest_at,
    }))
  }

  function startReplayLoop() {
    if (replayTimer) return
    replayTimer = setInterval(() => {
      replay().catch(() => {})
    }, config.replayIntervalMs)
    replayTimer.unref?.()
  }

  function stopReplayLoop() {
    if (!replayTimer) return
    clearInterval(replayTimer)
    replayTimer = null
  }

  return {
    enqueueOutbox,
    deliverNow,
    update,
    receive,
    replay,
    pendingSummary,
    startReplayLoop,
    stopReplayLoop,
  }
}
