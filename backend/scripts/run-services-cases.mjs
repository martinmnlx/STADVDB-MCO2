import { appendFile, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline/promises'
import { performance } from 'node:perf_hooks'
import { parseArgs } from 'node:util'
import { randomUUID } from 'node:crypto'
import { cases, checkConcurrency, evidenceNeeded } from './services-cases.mjs'
import { ownerShardOf } from '../src/topology.js'

const { values: args } = parseArgs({
  options: {
    all: { type: 'boolean', default: false },
    trials: { type: 'string', default: '3' },
    case: { type: 'string' },
    trial: { type: 'string' },
    central: { type: 'string' },
    shard: { type: 'string' },
    gateway: { type: 'string' },
    'shard-id': { type: 'string' },
    'stop-id': { type: 'string' },
    'isolation-level': { type: 'string' },
    'app-version': { type: 'string' },
    'conflict-status': { type: 'string' },
    writer: { type: 'string', default: 'central' },
    formal: { type: 'boolean', default: false },
    delay: { type: 'string', default: '3' },
    'second-delay': { type: 'string', default: '5' },
    'expected': { type: 'string' },
    'expected-recovery': { type: 'string' },
    out: { type: 'string' },
  },
})

const invocations = ['C1', 'C2', 'C3', 'F1-F2', 'F3-F4']
const formal = args.all || args.formal
const stopId = args['stop-id']
const delays = [args.delay, args['second-delay']].map(Number)
const levels = ['READ UNCOMMITTED', 'READ COMMITTED', 'REPEATABLE READ', 'SERIALIZABLE']
let isolationLevel = args['isolation-level']?.trim().toUpperCase()
let appVersion = args['app-version']?.trim()
const conflictStatus = args['conflict-status']
const trials = Number(args.trials)
const trial = Number(args.trial)
if (
  (args.all
    ? args.case !== undefined || args.trial !== undefined || !Number.isSafeInteger(trials) || trials < 1
      || args.expected !== undefined || args['expected-recovery'] !== undefined
    : !invocations.includes(args.case) || !Number.isSafeInteger(trial) || trial < 1)
  || !/^\d+$/.test(stopId ?? '')
  || !['2', '3'].includes(args['shard-id'])
  || (args.gateway ? args.central || args.shard : !args.central || !args.shard)
  || !args.out || !['central', 'shard'].includes(args.writer)
  || (args.writer === 'shard' && !args.all && args.case !== 'C2')
  || (isolationLevel && !levels.includes(isolationLevel))
  || (conflictStatus !== undefined && ((!args.all && args.case !== 'C3') || !/^4\d\d$/.test(conflictStatus)))
  || (args.formal && !args.all && (!isolationLevel || !appVersion))
  || [args.delay, args['second-delay']].some((delay) => !/^\d+$/.test(delay))
  || delays.some((delay) => delay > 4_294_967_295)
) {
  throw new Error('Invalid options. See the Records evaluation section in the README.')
}

const nodes = [
  { id: 1, url: new URL(args.gateway || args.central) },
  { id: Number(args['shard-id']), url: new URL(args.gateway || args.shard) },
]
if (nodes.some(({ url }) => !['http:', 'https:'].includes(url.protocol) || url.username || url.password)
  || (!args.gateway && nodes[0].url.origin === nodes[1].url.origin)) {
  throw new Error('Provide an HTTP(S) gateway or two distinct HTTP(S) node origins without credentials.')
}

if ((formal || args.case.includes('-')) && !process.stdin.isTTY) {
  throw new Error('Run outage cases and formal trials in an interactive terminal.')
}

const terminal = formal || args.case?.includes('-')
  ? createInterface({ input: process.stdin, output: process.stdout })
  : null
const totals = { pass: 0, fail: 0, blocked: 0, unverified: 0 }

function endpoint(node, path) {
  const prefix = args.gateway ? `/api/nodes/${node.id}` : '/api'
  return new URL(`${prefix}/${path}`, node.url)
}

async function request(node, delay) {
  const method = delay === undefined ? 'GET' : 'PATCH'
  const startedAt = new Date().toISOString()
  const startedMs = performance.now()
  const result = { nodeId: node.id, method, requestedDelay: delay, startedAt, startedMs }
  try {
    const response = await fetch(endpoint(node, `services/${stopId}`), {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      ...(method === 'PATCH' && {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ departure_delay: delay }),
      }),
    })
    result.httpStatus = response.status
    const body = await response.text()
    result.body = response.headers.get('content-type')?.includes('application/json')
      ? JSON.parse(body) : body
  } catch (error) {
    result.error = error.message
  }
  return { ...result, endedAt: new Date().toISOString(), endedMs: performance.now() }
}

const snapshot = () => Promise.all(nodes.map((node) => request(node)))

function delayFrom(result) {
  if (result.httpStatus >= 200 && result.httpStatus < 300 && !result.error
    && String(result.body?.stop_id) === stopId && Number.isInteger(result.body.departure_delay)) {
    return result.body.departure_delay
  }
  return null
}

function writeMatches(result, delay) {
  return delayFrom(result) === delay
}

function overlapped([first, second]) {
  return first.startedMs < second.endedMs && second.startedMs < first.endedMs
}

const recordedCases = new Set()

async function finish(run, caseId, before, operations, after, checks, notes = {}) {
  const { runId, trial, selectedCases, recordedCases } = run
  const automatedPassed = Object.values(checks).every(Boolean)
  const expectation = caseId === selectedCases[0] ? args.expected : args['expected-recovery']
  const expected = expectation?.trim() || cases[caseId]
  let review = null
  if (formal && !notes.blockedReason) {
    console.log(`${caseId} expected result. ${expected}`)
    const reference = (await terminal.question(
      `${caseId} evidence references (${evidenceNeeded[caseId]}) or Enter if unavailable: `,
    )).trim()
    const verdict = reference
      ? (await terminal.question('Does this evidence meet the expected result? [pass/fail]: ')).trim().toLowerCase()
      : ''
    review = { reference, verdict: ['pass', 'fail'].includes(verdict) ? verdict : 'unverified' }
  }
  const verdict = notes.blockedReason ? 'blocked'
    : !automatedPassed || review?.verdict === 'fail' ? 'fail'
      : review?.verdict === 'pass' ? 'pass' : 'unverified'
  const evidence = {
    runId, caseId, trial, stopId, nodes: nodes.map((node) => ({
      id: node.id, origin: node.url.origin, serviceUrl: endpoint(node, `services/${stopId}`).href,
    })),
    recordedAt: new Date().toISOString(), formal, appVersion: appVersion ?? null,
    isolationLevel: isolationLevel || null,
    expected,
    before, operations, after, checks, notes, review, verdict,
    passedRunnerChecks: automatedPassed,
  }
  await appendFile(args.out, JSON.stringify(evidence) + '\n')
  recordedCases.add(caseId)
  totals[verdict]++
  console.log(JSON.stringify({
    caseId, trial, verdict, passedRunnerChecks: automatedPassed, output: args.out,
  }))
  if (!automatedPassed || (formal && verdict !== 'pass')) process.exitCode = 1
}

const [central, shard] = nodes

async function runConcurrency(run, before, baseline) {
  const { caseId, runId, trial } = run
  const [first, second] = caseId === 'C2' && args.writer === 'shard' ? [shard, central] : nodes
  const operations = await Promise.all([
    request(first, caseId === 'C1' ? undefined : delays[0]),
    request(second, caseId === 'C3' ? delays[1] : undefined),
  ])
  if (formal) {
    console.log(JSON.stringify({ runId, caseId, trial, operations }, null, 2))
    await terminal.question('Capture the transaction traces and wait for the configured replication outcome. Press Enter to check both copies: ')
  }
  const after = await snapshot()
  const finalDelay = delayFrom(after[0])
  await finish(run, caseId, before, operations, after, {
    clientRequestsOverlapped: overlapped(operations),
    finalApiReadsAgree: finalDelay !== null && finalDelay === delayFrom(after[1]),
    ...checkConcurrency(caseId, {
      before: baseline, delays, observed: operations.map(delayFrom), finalDelay,
      writeRejected: operations.map((result) => !result.error && String(result.httpStatus) === conflictStatus),
    }),
  }, { conflictStatus: caseId === 'C3' ? conflictStatus ?? null : null })
}

async function runOutage(run, before, baseline) {
  const { caseId, runId, trial, selectedCases } = run
  const fromShard = caseId === 'F1-F2'
  const [source, destination] = fromShard ? [shard, central] : [central, shard]
  const [failureId, recoveryId] = selectedCases
  let restoringNode = true
  try {
    const outageNote = await terminal.question(
      `Take Node ${destination.id} offline using the agreed procedure. Enter an outage evidence reference or press Enter: `,
    )
    const operations = await Promise.all([request(source, delays[0]), request(source)])
    const [firstWrite, concurrentRead] = operations
    const duringOutage = await snapshot()
    const sourceRead = duringOutage.find((result) => result.nodeId === source.id)
    const failureChecks = {
      sourceWriteSaved: writeMatches(firstWrite, delays[0]),
      pendingReplicationReported: firstWrite.body?.replication_status === 'pending',
      clientRequestsOverlapped: overlapped(operations),
      sourceConcurrentReadSucceeded: [baseline, delays[0]].includes(delayFrom(concurrentRead)),
      sourceReadBackFirstWrite: delayFrom(sourceRead) === delays[0],
    }
    if (formal) console.log(JSON.stringify({ runId, caseId: failureId, trial, operations, duringOutage }, null, 2))
    await finish(run, failureId, before, operations, duringOutage, failureChecks, { destinationNodeId: destination.id, outageNote })

    const secondWrite = await request(source, delays[1])
    const secondSourceRead = await request(source)
    if (formal) {
      console.log(JSON.stringify({
        runId, caseId: recoveryId, trial, sourceNode: source.id, destinationNode: destination.id,
        firstOperation: firstWrite.body?.op_id, secondOperation: secondWrite.body?.op_id,
        secondWrite, secondSourceRead,
      }, null, 2))
      console.log('Capture both pending outbox entries on the source before restoring the destination.')
    }
    const recoveryNote = await terminal.question(
      `Bring Node ${destination.id} back online and wait for catch-up. Enter a recovery evidence reference or press Enter: `,
    )
    restoringNode = false
    const after = await snapshot()
    if (formal) console.log(JSON.stringify({ runId, caseId: recoveryId, trial, after }, null, 2))
    await finish(run, recoveryId, duringOutage, [secondWrite, secondSourceRead], after, {
      firstMissedWriteVerified: failureChecks.sourceWriteSaved && failureChecks.pendingReplicationReported,
      sourceWriteSaved: writeMatches(secondWrite, delays[1]),
      secondPendingReplicationReported: secondWrite.body?.replication_status === 'pending',
      sourceReadBackSecondWrite: delayFrom(secondSourceRead) === delays[1],
      recoveredApiReadsAgree: after.every((result) => delayFrom(result) === delays[1]),
    }, { destinationNodeId: destination.id, recoveryNote })
  } finally {
    if (restoringNode) console.error(`Check that Node ${destination.id} has been restored using the agreed procedure.`)
  }
}

function matchingBaseline(rows) {
  const baseline = delayFrom(rows[0])
  if (baseline === null || delayFrom(rows[1]) !== baseline) {
    throw new Error('Both nodes must return the same valid test row and delay. Verify the API and replica state.')
  }
  return baseline
}

async function runCase(caseId, trial) {
  const selectedCases = caseId.split('-')
  const outage = selectedCases.length === 2
  const run = { caseId, trial, selectedCases, runId: randomUUID(), recordedCases: new Set() }
  let before = []
  try {
    before = await snapshot()
    const baseline = matchingBaseline(before)
    if ((caseId !== 'C1' && delays[0] === baseline)
      || ((caseId === 'C3' || outage) && new Set([baseline, ...delays]).size !== 3)) {
      throw new Error('Use distinct test delays that differ from the baseline where the case writes.')
    }
    await (outage ? runOutage(run, before, baseline) : runConcurrency(run, before, baseline))
  } catch (error) {
    for (const selectedCase of selectedCases.filter((id) => !run.recordedCases.has(id))) {
      await finish(run, selectedCase, before, [], [], { completed: false }, { blockedReason: error.message })
    }
    console.error(error.message)
    process.exitCode = 1
  }
}

async function checkSuiteHealth() {
  const health = await Promise.all(nodes.map(async (node) => {
    const url = endpoint(node, 'health')
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10_000) })
    if (!response.ok) throw new Error(`${url.href} returned HTTP ${response.status}.`)
    const status = await response.json()
    if (status.nodeId !== node.id || status.status !== 'ok') {
      throw new Error(`${url.href} must report healthy Node ${node.id}.`)
    }
    const peerId = node.id === central.id ? shard.id : central.id
    if (!Array.isArray(status.pendingOutbox)) {
      throw new Error(`Node ${node.id} did not report its outbox status.`)
    }
    if (status.pendingOutbox.some((entry) => entry.dest_node === peerId && entry.pending_count > 0)) {
      throw new Error(`Wait for Node ${node.id}'s outbox to Node ${peerId} to drain before continuing.`)
    }
    return status
  }))
  const [primary, secondary] = health
  if (!levels.includes(primary.isolation) || primary.isolation !== secondary.isolation
    || typeof primary.appVersion !== 'string' || !primary.appVersion.trim()
    || primary.appVersion !== secondary.appVersion) {
    throw new Error('Both nodes must report the same valid isolation level and app version.')
  }
  if ((isolationLevel && isolationLevel !== primary.isolation)
    || (appVersion && appVersion !== primary.appVersion)) {
    throw new Error('The nodes do not match the selected isolation level or app version.')
  }
  isolationLevel = primary.isolation
  appVersion = primary.appVersion
}

async function restoreBaseline(baseline) {
  await checkSuiteHealth()
  if ((await snapshot()).every((row) => delayFrom(row) === baseline)) return
  const write = await request(central, baseline)
  if (!writeMatches(write, baseline) || write.body.replication_status !== 'confirmed'
    || !(await snapshot()).every((row) => delayFrom(row) === baseline)) {
    throw new Error(`Could not restore stop ${stopId} to delay ${baseline} on both nodes. Check the replicas before rerunning.`)
  }
}

async function runSuite() {
  await checkSuiteHealth()
  const rows = await snapshot()
  const baseline = matchingBaseline(rows)
  const serviceType = rows[0].body.service_type
  if (!serviceType || rows[1].body.service_type !== serviceType || shard.id !== ownerShardOf(serviceType)) {
    throw new Error(`Choose the shard that owns stop ${stopId}.`)
  }
  if (new Set([baseline, ...delays]).size !== 3) {
    throw new Error('Choose two distinct test delays that differ from the initial baseline.')
  }
  await writeFile(args.out, '', { flag: 'wx' })
  console.log(`Stop ${stopId} starts at delay ${baseline}. Running ${trials} trial(s) at ${isolationLevel}.`)
  try {
    for (let trial = 1; trial <= trials; trial++) {
      for (const caseId of invocations) {
        await restoreBaseline(baseline)
        console.log(`\nTrial ${trial} of ${trials} · ${caseId} · baseline ${baseline}`)
        await runCase(caseId, trial)
      }
    }
    await restoreBaseline(baseline)
    console.log(`Restored stop ${stopId} to delay ${baseline} on both nodes.`)
  } finally {
    const recorded = Object.values(totals).reduce((sum, count) => sum + count, 0)
    console.log(JSON.stringify({ ...totals, recorded, planned: trials * Object.keys(cases).length, output: args.out }))
  }
}

try {
  if (args.all) {
    await runSuite()
  } else {
    await appendFile(args.out, '')
    await runCase(args.case, trial)
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  terminal?.close()
}
