import { appendFile } from 'node:fs/promises'
import { createInterface } from 'node:readline/promises'
import { performance } from 'node:perf_hooks'
import { parseArgs } from 'node:util'

const { values: args } = parseArgs({
  options: {
    case: { type: 'string' },
    trial: { type: 'string' },
    central: { type: 'string' },
    shard: { type: 'string' },
    'shard-id': { type: 'string' },
    'stop-id': { type: 'string' },
    'isolation-level': { type: 'string' },
    delay: { type: 'string', default: '3' },
    'second-delay': { type: 'string', default: '5' },
    'expected': { type: 'string' },
    'expected-recovery': { type: 'string' },
    out: { type: 'string' },
  },
})

const caseId = args.case
const outage = caseId === 'F1-F2' || caseId === 'F3-F4'
const trial = Number(args.trial)
const stopId = args['stop-id']
const delays = [args.delay, args['second-delay']].map(Number)
if (
  !['C1', 'C2', 'C3', 'F1-F2', 'F3-F4'].includes(caseId)
  || !Number.isSafeInteger(trial) || trial < 1 || !/^\d+$/.test(stopId ?? '')
  || !['2', '3'].includes(args['shard-id']) || !args.central || !args.shard
  || !args.expected?.trim() || !args.out || (outage && !args['expected-recovery']?.trim())
  || delays.some((delay) => !Number.isInteger(delay) || delay < 0 || delay > 4_294_967_295)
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

async function request(node, delay) {
  const method = delay === undefined ? 'GET' : 'PATCH'
  const startedAt = new Date().toISOString()
  const startedMs = performance.now()
  const result = { nodeId: node.id, method, startedAt, startedMs }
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

function finish(caseId, expected, before, operations, after, checks, notes = {}) {
  const evidence = {
    caseId, trial, stopId, nodes: nodes.map(({ id, url }) => ({ id, origin: url.origin })),
    isolationLevel: args['isolation-level'] ?? null,
    expected, before, operations, after, checks, notes,
    passedRunnerChecks: Object.values(checks).every(Boolean),
  }
  console.log(JSON.stringify({
    caseId, trial, passedRunnerChecks: evidence.passedRunnerChecks, output: args.out,
  }))
  if (!evidence.passedRunnerChecks) process.exitCode = 1
  return appendFile(args.out, JSON.stringify(evidence) + '\n')
}

await appendFile(args.out, '')
const before = await snapshot()
const baseline = delayFrom(before[0])
if (baseline === null || delayFrom(before[1]) !== baseline) {
  throw new Error('Both nodes must return the same valid record before the run. Verify the API and reset the test row.')
}
if ((caseId !== 'C1' && delays[0] === baseline)
  || (caseId !== 'C1' && caseId !== 'C2' && new Set([baseline, ...delays]).size !== 3)) {
  throw new Error('Use distinct test delays that differ from the baseline where the case writes.')
}

const [central, shard] = nodes
if (!outage) {
  const operations = await Promise.all([
    request(central, caseId === 'C1' ? undefined : delays[0]),
    request(shard, caseId === 'C3' ? delays[1] : undefined),
  ])
  const after = await snapshot()
  const finalDelay = delayFrom(after[0])
  const observed = operations.map(delayFrom)
  const allowedFinal = caseId === 'C1' ? [baseline] : caseId === 'C2' ? [delays[0]] : delays
  const checks = {
    clientRequestsOverlapped: operations[0].startedMs < operations[1].endedMs
      && operations[1].startedMs < operations[0].endedMs,
    finalApiReadsAgree: allowedFinal.includes(finalDelay) && finalDelay === delayFrom(after[1]),
    expectedOperationValues: caseId === 'C1' ? observed.every((delay) => delay === baseline)
      : caseId === 'C2' ? observed[0] === delays[0] && [baseline, delays[0]].includes(observed[1])
        : [0, 1].some((index) => observed[index] === delays[index] && finalDelay === delays[index]),
  }
  await finish(caseId, args.expected, before, operations, after, checks)
} else {
  if (!process.stdin.isTTY) throw new Error('Run outage cases in an interactive terminal.')
  const fromShard = caseId === 'F1-F2'
  const [source, destination] = fromShard ? [shard, central] : [central, shard]
  const [failureId, recoveryId] = caseId.split('-')
  const terminal = createInterface({ input: process.stdin, output: process.stdout })
  let outageStarted = false
  try {
    outageStarted = true
    const outageNote = await terminal.question(
      `Take Node ${destination.id} offline using the agreed procedure. Enter an outage evidence reference or press Enter: `,
    )
    const firstWrite = await request(source, delays[0])
    const duringOutage = await snapshot()
    await finish(failureId, args.expected, before, [firstWrite], duringOutage, {
      sourceWriteSaved: writeMatches(firstWrite, delays[0]),
      pendingReplicationReported: firstWrite.body?.replication_status === 'pending',
    }, { destinationNodeId: destination.id, outageNote })

    const secondWrite = await request(source, delays[1])
    const recoveryNote = await terminal.question(
      `Bring Node ${destination.id} back online and wait for catch-up. Enter a recovery evidence reference or press Enter: `,
    )
    outageStarted = false
    const after = await snapshot()
    await finish(recoveryId, args['expected-recovery'], duringOutage, [secondWrite], after, {
      sourceWriteSaved: writeMatches(secondWrite, delays[1]),
      recoveredApiReadsAgree: after.every((result) => delayFrom(result) === delays[1]),
    }, { destinationNodeId: destination.id, recoveryNote })
  } finally {
    terminal.close()
    if (outageStarted) console.error(`Check that Node ${destination.id} has been restored using the agreed procedure.`)
  }
}
