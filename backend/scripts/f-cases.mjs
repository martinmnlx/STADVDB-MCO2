// F1-F4 recovery test script (AI-generated test script; declare it in the AI log).
// Usage, from backend/:  node scripts/f-cases.mjs <trial number>
// Run from a node that is NOT being stopped (Node 3).
import { createInterface } from 'node:readline/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import mysql from 'mysql2/promise'

const STOP_ID = 169557224 // Sprinter row, stored on Nodes 1 and 2
const [BASELINE, FIRST, SECOND] = [1, 3, 5]

function required(name) {
  if (!process.env[name]) throw new Error(`Set the ${name} environment variable.`)
  return process.env[name]
}

const trial = Number(process.argv[2])
if (!Number.isInteger(trial) || trial < 1) throw new Error('Usage: node scripts/f-cases.mjs <trial number>')

const nodes = {
  1: { url: required('N1_URL'), dbHost: required('N1_DB_HOST') },
  2: { url: required('N2_URL'), dbHost: required('N2_DB_HOST') },
}
const dbUser = required('DB_USER')
const dbPassword = required('DB_PASSWORD')
const terminal = createInterface({ input: process.stdin, output: process.stdout })
let failures = 0

function check(caseId, description, expected, actual) {
  const passed = JSON.stringify(expected) === JSON.stringify(actual)
  if (!passed) failures++
  console.log(`[${passed ? 'PASS' : 'FAIL'}] ${caseId} | ${description} | expected: ${JSON.stringify(expected)} | actual: ${JSON.stringify(actual)}`)
}

async function api(node, method, path, body) {
  const response = await fetch(new URL(path, nodes[node].url), {
    method,
    signal: AbortSignal.timeout(10_000),
    ...(body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  })
  return { status: response.status, body: await response.json() }
}

async function query(node, sql, params) {
  const connection = await mysql.createConnection({
    host: nodes[node].dbHost,
    port: Number(process.env.DB_PORT ?? 3306),
    user: dbUser,
    password: dbPassword,
    database: 'stadvdb_mco2',
    allowPublicKeyRetrieval: true,
  })
  try {
    const [rows] = await connection.query(sql, params)
    return rows
  } finally {
    await connection.end()
  }
}

async function rowDelay(node) {
  const rows = await query(node, 'SELECT departure_delay FROM services WHERE stop_id = ?', [STOP_ID])
  return rows.length ? Number(rows[0].departure_delay) : null
}

function outbox(source, opIds) {
  return query(source, `SELECT seq, op_id, dest_node, departure_delay, attempts, last_error, acked_at
    FROM replication_outbox WHERE op_id IN (?) ORDER BY seq`, [opIds])
}

function receipts(destination, opIds) {
  return query(destination, `SELECT op_id, source_node, stop_id, applied_at
    FROM replication_applied WHERE op_id IN (?) ORDER BY applied_at`, [opIds])
}

async function isUp(node) {
  try {
    return (await api(node, 'GET', '/api/health')).status === 200
  } catch {
    return false
  }
}

async function resetBaseline() {
  for (const node of [1, 2]) {
    const health = await api(node, 'GET', '/api/health')
    if (health.status !== 200) throw new Error(`Node ${node} is not healthy (HTTP ${health.status}).`)
    if (health.body.pendingOutbox.length) throw new Error(`Node ${node} still has pending writes. Wait, then rerun.`)
    console.log(`Node ${node} health: isolation=${health.body.isolation}, version=${health.body.appVersion}`)
  }
  const reset = await api(1, 'PATCH', `/api/services/${STOP_ID}`, { departure_delay: BASELINE })
  if (reset.body.replication_status !== 'confirmed') throw new Error(`Baseline reset failed: ${JSON.stringify(reset.body)}`)
  const delays = [await rowDelay(1), await rowDelay(2)]
  if (delays.some((delay) => delay !== BASELINE)) throw new Error(`Baseline not on both nodes: ${delays}`)
  console.log(`Baseline: stop ${STOP_ID} delay = ${BASELINE} on Nodes 1 and 2`)
}

async function write(source, delay) {
  const result = await api(source, 'PATCH', `/api/services/${STOP_ID}`, { departure_delay: delay })
  console.log(`\nPATCH on Node ${source}, delay ${delay} -> HTTP ${result.status} ${JSON.stringify(result.body)}`)
  return result
}

async function failureCase(caseId, source, destination) {
  console.log(`\n=== ${caseId}: Node ${source} writes while the Node ${destination} backend is down ===`)
  await terminal.question(`>>> STOP the Node ${destination} backend (Ctrl+C), then press Enter `)
  if (await isUp(destination)) throw new Error(`Node ${destination} is still answering. It was not stopped.`)

  const result = await write(source, FIRST)
  check(caseId, 'write accepted', 200, result.status)
  check(caseId, 'replication status', 'pending', result.body.replication_status)
  check(caseId, 'coordinator node', source, result.body.coordinator_node)
  const read = await api(source, 'GET', `/api/services/${STOP_ID}`)
  check(caseId, `Node ${source} still serves reads`, FIRST, read.body.departure_delay)
  check(caseId, `Node ${source} row (SQL)`, FIRST, await rowDelay(source))
  check(caseId, `Node ${destination} row not yet updated (SQL)`, BASELINE, await rowDelay(destination))

  const pending = await outbox(source, [result.body.op_id])
  console.table(pending)
  check(caseId, 'write queued, not acknowledged', [null], pending.map((row) => row.acked_at))
  return result.body.op_id
}

async function waitForAcks(source, opIds) {
  for (let second = 0; second < 30; second++) {
    const rows = await outbox(source, opIds)
    if (rows.every((row) => row.acked_at !== null)) return rows
    await sleep(1000)
  }
  return outbox(source, opIds)
}

async function recoveryCase(caseId, source, destination, firstOpId) {
  console.log(`\n=== ${caseId}: Node ${destination} returns and catches up ===`)
  const result = await write(source, SECOND)
  check(caseId, 'second write while still down', 'pending', result.body.replication_status)
  const opIds = [firstOpId, result.body.op_id]
  const pending = await outbox(source, opIds)
  console.table(pending)
  check(caseId, 'two queued writes, in order', [FIRST, SECOND], pending.map((row) => row.departure_delay))
  check(caseId, 'both unacknowledged', [null, null], pending.map((row) => row.acked_at))

  await terminal.question(`>>> START the Node ${destination} backend, wait until it is listening, then press Enter `)
  if (!(await isUp(destination))) throw new Error(`Node ${destination} is not back online.`)

  const replayed = await waitForAcks(source, opIds)
  console.table(replayed)
  check(caseId, 'both writes acknowledged', [true, true], replayed.map((row) => row.acked_at !== null))
  const applied = await receipts(destination, opIds)
  console.table(applied)
  check(caseId, 'applied on recovered node, in order', opIds, applied.map((row) => row.op_id))
  check(caseId, `Node ${source} final row (SQL)`, SECOND, await rowDelay(source))
  check(caseId, `Node ${destination} final row (SQL)`, SECOND, await rowDelay(destination))
  const health = await api(source, 'GET', '/api/health')
  check(caseId, 'pending queue is empty', [], health.body.pendingOutbox)
}

async function pair(failureId, recoveryId, source, destination) {
  await resetBaseline()
  const firstOpId = await failureCase(failureId, source, destination)
  await recoveryCase(recoveryId, source, destination, firstOpId)
}

try {
  console.log(`MCO2 recovery tests | trial ${trial} | started ${new Date().toISOString()}`)
  await pair('F1', 'F2', 2, 1)
  await pair('F3', 'F4', 1, 2)
  await resetBaseline()
  console.log(`\nTrial ${trial} finished ${new Date().toISOString()} | failed checks: ${failures}`)
  if (failures) process.exitCode = 1
} catch (error) {
  console.log(`\nABORTED: ${error.message}`)
  console.log('Check that all backends are running again before the next trial.')
  process.exitCode = 1
} finally {
  terminal.close()
}
