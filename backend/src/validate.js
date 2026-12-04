// Input validation shared by the public API, the internal API and the replication receiver.
import { HttpError } from './errors.js'
import { ALL_NODES, ownerShardOf } from './topology.js'

export const MAX_DELAY = 4_294_967_295 // INT UNSIGNED
export const MAX_STOP_ID = 2_147_483_647 // INT

export function parseStopId(raw) {
  if (typeof raw === 'number') raw = String(raw)
  if (typeof raw !== 'string' || !/^\d{1,10}$/.test(raw) || Number(raw) > MAX_STOP_ID) {
    throw new HttpError(400, 'invalid_stop_id', 'stop_id must be a whole number from 0 to 2,147,483,647.')
  }
  return Number(raw)
}

export function parseDelay(value) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > MAX_DELAY) {
    throw new HttpError(400, 'invalid_departure_delay', 'departure_delay must be an integer from 0 to 4,294,967,295.')
  }
  return value
}

function parseDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new HttpError(400, 'invalid_service_date', 'service_date must be YYYY-MM-DD.')
  }
  const parsed = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new HttpError(400, 'invalid_service_date', 'service_date is not a real calendar date.')
  }
  return value
}

function parseText(value, name, max) {
  if (typeof value !== 'string' || value.length < 1 || value.length > max || value !== value.trim()) {
    throw new HttpError(400, `invalid_${name}`, `${name} must be 1 to ${max} characters without leading or trailing spaces.`)
  }
  return value
}

// Full row, used by POST /api/services and by replicated upserts.
export function parseServiceRow(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'invalid_body', 'Expected a JSON object.')
  }
  return {
    stop_id: parseStopId(body.stop_id),
    service_date: parseDate(body.service_date),
    service_type: parseText(body.service_type, 'service_type', 20),
    station_code: parseText(body.station_code, 'station_code', 10),
    departure_delay: parseDelay(body.departure_delay),
  }
}

// A write request as it travels from an entry node to the coordinator.
export function parseWriteRequest(raw) {
  if (raw === null || typeof raw !== 'object') throw new HttpError(400, 'invalid_request', 'Missing write request.')
  const stopId = parseStopId(raw.stopId)
  if (raw.kind === 'patch') return { kind: 'patch', stopId, delay: parseDelay(raw.delay) }
  if (raw.kind === 'delete') return { kind: 'delete', stopId }
  if (raw.kind === 'insert') {
    const row = parseServiceRow(raw.row)
    if (row.stop_id !== stopId) throw new HttpError(400, 'invalid_request', 'stopId does not match row.stop_id.')
    return { kind: 'insert', stopId, row }
  }
  throw new HttpError(400, 'invalid_request', `Unknown write kind "${raw.kind}".`)
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function parseOpId(value) {
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw new HttpError(400, 'invalid_op_id', 'opId must be a UUID.')
  }
  return value.toLowerCase()
}

export function parseReplicationMessage(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'invalid_body', 'Expected a JSON object.')
  }
  const op_id = parseOpId(body.op_id)
  const source_node = body.source_node
  const dest_node = body.dest_node
  if (!Number.isInteger(source_node) || !ALL_NODES.includes(source_node)) {
    throw new HttpError(400, 'invalid_source_node', 'source_node must be 1, 2 or 3.')
  }
  if (!Number.isInteger(dest_node) || !ALL_NODES.includes(dest_node)) {
    throw new HttpError(400, 'invalid_dest_node', 'dest_node must be 1, 2 or 3.')
  }
  if (source_node === dest_node) {
    throw new HttpError(400, 'invalid_route', 'source_node and dest_node must differ.')
  }
  const op_type = body.op_type
  if (op_type !== 'upsert' && op_type !== 'delete') {
    throw new HttpError(400, 'invalid_op_type', 'op_type must be "upsert" or "delete".')
  }
  const stop_id = parseStopId(body.stop_id)
  const version_ts = body.version_ts
  if (typeof version_ts !== 'number' || !Number.isSafeInteger(version_ts) || version_ts <= 0) {
    throw new HttpError(400, 'invalid_version_ts', 'version_ts must be a positive integer.')
  }

  let row = null
  if (op_type === 'upsert') {
    row = parseServiceRow(body.row)
    if (row.stop_id !== stop_id) {
      throw new HttpError(400, 'invalid_request', 'stop_id does not match row.stop_id.')
    }
    if (dest_node !== 1 && ownerShardOf(row.service_type) !== dest_node) {
      throw new HttpError(400, 'wrong_shard', `Row belongs on shard ${ownerShardOf(row.service_type)}, not node ${dest_node}.`)
    }
  }

  return { op_id, source_node, dest_node, op_type, stop_id, version_ts, row }
}
