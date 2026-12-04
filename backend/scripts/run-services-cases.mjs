import { appendFile } from 'node:fs/promises'
import { createInterface } from 'node:readline/promises'
import { performance } from 'node:perf_hooks'
import { parseArgs } from 'node:util'
import { randomUUID } from 'node:crypto'
import { cases, checkConcurrency, evidenceNeeded } from './services-cases.mjs'

const { values: args } = parseArgs({
  options: {
    case: { type: 'string' },
    trial: { type: 'string' },
    central: { type: 'string' },
    shard: { type: 'string' },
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

const caseId = args.case
const outage = caseId === 'F1-F2' || caseId === 'F3-F4'
const selectedCases = outage ? caseId.split('-') : [caseId]
const trial = Number(args.trial)
const stopId = args['stop-id']
const delays = [args.delay, args['second-delay']].map(Number)
const levels = ['READ UNCOMMITTED', 'READ COMMITTED', 'REPEATABLE READ', 'SERIALIZABLE']
const isolationLevel = args['isolation-level']?.trim().toUpperCase()
const conflictStatus = args['conflict-status']
if (
  !['C1', 'C2', 'C3', 'F1-F2', 'F3-F4'].includes(caseId)
  || !Number.isSafeInteger(trial) || trial < 1 || !/^\d+$/.test(stopId ?? '')
  || !['2', '3'].includes(args['shard-id']) || !args.central || !args.shard
  || !args.out || !['central', 'shard'].includes(args.writer)
  || (args.writer === 'shard' && caseId !== 'C2')
  || (isolationLevel && !levels.includes(isolationLevel))
  || (conflictStatus !== undefined && (caseId !== 'C3' || !/^4\d\d$/.test(conflictStatus)))
  || (args.formal && (!isolationLevel || !args['app-version']?.trim()))
  || [args.delay, args['second-delay']].some((delay) => !/^\d+$/.test(delay))
  || delays.some((delay) => delay > 4_294_967_295)
) {
  throw new Error('Invalid options. See the Records evaluation section in the README.')
}

const nodes = [
  { id: 1, url: new URL(args.central) },
  { id: Number(args['shard-id']), url: new URL(args.shard) },
]
if (nodes.some(({ url }) => !['http:', 'https:'].includes(url.protocol) || url.username || url.password)
  || nodes[0].url.origin === nodes[1].url.origin) {
  throw new Error('Provide two distinct HTTP(S) node origins without credentials.')
}

if ((outage || args.formal) && !process.stdin.isTTY) {
  throw new Error('Run outage cases and formal trials in an interactive terminal.')
}

await appendFile(args.out, '')
const runId = randomUUID()
const terminal = outage || args.formal
  ? createInterface({ input: process.stdin, output: process.stdout })
  : null

async function request(node, delay) {
  const method = delay === undefined ? 'GET' : 'PATCH'
  const startedAt = new Date().toISOString()
  const startedMs = performance.now()
  const result = { nodeId: node.id, method, requestedDelay: delay, startedAt, startedMs }
  try {
    const response = await fetch(new URL(`/api/services/${stopId}`, node.url), {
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

async function finish(caseId, before, operations, after, checks, notes = {}) {
  const automatedPassed = Object.values(checks).every(Boolean)
  const expectation = caseId === selectedCases[0] ? args.expected : args['expected-recovery']
  const expected = expectation?.trim() || cases[caseId]
  let review = null
  if (args.formal && !notes.blockedReason) {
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
    runId, caseId, trial, stopId, nodes: nodes.map(({ id, url }) => ({ id, origin: url.origin })),
    recordedAt: new Date().toISOString(), formal: args.formal, appVersion: args['app-version'] ?? null,
    isolationLevel: isolationLevel || null,
    expected,
    before, operations, after, checks, notes, review, verdict,
    passedRunnerChecks: automatedPassed,
  }
  await appendFile(args.out, JSON.stringify(evidence) + '\n')
  recordedCases.add(caseId)
  console.log(JSON.stringify({
    caseId, trial, verdict, passedRunnerChecks: automatedPassed, output: args.out,
  }))
  if (!automatedPassed || (args.formal && verdict !== 'pass')) process.exitCode = 1
}

const [central, shard] = nodes

async function runConcurrency(before, baseline) {
  const [first, second] = args.writer === 'shard' ? [shard, central] : nodes
  const operations = await Promise.all([
    request(first, caseId === 'C1' ? undefined : delays[0]),
    request(second, caseId === 'C3' ? delays[1] : undefined),
  ])
  if (args.formal) {
    console.log(JSON.stringify({ runId, caseId, trial, operations }, null, 2))
    await terminal.question('Capture the transaction traces and wait for the configured replication outcome. Press Enter to check both copies: ')
  }
  const after = await snapshot()
  const finalDelay = delayFrom(after[0])
  await finish(caseId, before, operations, after, {
    clientRequestsOverlapped: overlapped(operations),
    finalApiReadsAgree: finalDelay !== null && finalDelay === delayFrom(after[1]),
    ...checkConcurrency(caseId, {
      before: baseline, delays, observed: operations.map(delayFrom), finalDelay,
      writeRejected: operations.map((result) => !result.error && String(result.httpStatus) === conflictStatus),
    }),
  }, { conflictStatus: conflictStatus ?? null })
}

async function runOutage(before, baseline) {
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
    if (args.formal) console.log(JSON.stringify({ runId, caseId: failureId, trial, operations, duringOutage }, null, 2))
    await finish(failureId, before, operations, duringOutage, failureChecks, { destinationNodeId: destination.id, outageNote })

    const secondWrite = await request(source, delays[1])
    const secondSourceRead = await request(source)
    if (args.formal) {
      console.log(JSON.stringify({
        runId, sourceNode: source.id, destinationNode: destination.id,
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
    if (args.formal) console.log(JSON.stringify({ runId, caseId: recoveryId, trial, secondWrite, secondSourceRead, after }, null, 2))
    await finish(recoveryId, duringOutage, [secondWrite, secondSourceRead], after, {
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

let before = []
try {
  before = await snapshot()
  const baseline = delayFrom(before[0])
  if (baseline === null || delayFrom(before[1]) !== baseline) {
    throw new Error('Both nodes must return the same valid record before the run. Verify the API and reset the test row.')
  }
  if ((caseId !== 'C1' && delays[0] === baseline)
    || ((caseId === 'C3' || outage) && new Set([baseline, ...delays]).size !== 3)) {
    throw new Error('Use distinct test delays that differ from the baseline where the case writes.')
  }
  await (outage ? runOutage(before, baseline) : runConcurrency(before, baseline))
} catch (error) {
  for (const selectedCase of selectedCases.filter((id) => !recordedCases.has(id))) {
    await finish(selectedCase, before, [], [], { completed: false }, { blockedReason: error.message })
  }
  console.error(error.message)
  process.exitCode = 1
} finally {
  terminal?.close()
}
