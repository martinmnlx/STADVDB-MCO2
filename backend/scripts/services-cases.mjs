export const cases = {
  C1: 'Both transactions read the baseline. Both copies retain it.',
  C2: 'The writer saves the new delay. The reader sees an allowed value and both copies converge to the update.',
  C3: 'Both updates follow the agreed conflict policy. Both copies converge to the same committed value.',
  F1: 'The shard saves the update while replication to Node 1 fails. The update remains pending.',
  F2: 'Node 1 recovers and applies both missed updates. Both copies end at the second delay.',
  F3: 'Node 1 saves the update while replication to the shard fails. The update remains pending.',
  F4: 'The shard recovers and applies both missed updates. Both copies end at the second delay.',
}

export const evidenceNeeded = {
  C1: 'database isolation, transaction overlap, and unchanged rows on both nodes',
  C2: 'database isolation, transaction overlap, reader value allowed by the commit order, and matching final rows',
  C3: 'database isolation, transaction overlap, both write outcomes under the conflict policy, and matching final rows',
  F1: 'failed write to Node 1, surviving shard row, and queued first update',
  F2: 'second queued update, both replays in order, drained queue, and matching recovered rows',
  F3: 'failed write to the shard, surviving central row, and queued first update',
  F4: 'second queued update, both replays in order, drained queue, and matching recovered rows',
}

export function checkConcurrency(caseId, { before, delays, observed, finalDelay, writeRejected }) {
  const [first, second] = observed
  switch (caseId) {
    case 'C1':
      return { expectedOperationValues: first === before && second === before, expectedFinalDelay: finalDelay === before }
    case 'C2':
      return {
        expectedOperationValues: first === delays[0] && [before, delays[0]].includes(second),
        expectedFinalDelay: finalDelay === delays[0],
      }
    case 'C3': {
      const writeAccepted = observed.map((value, index) => value === delays[index])
      return {
        expectedWriteOutcomes: writeAccepted.every((accepted, index) => accepted || writeRejected[index]),
        winningWriteAcknowledged: writeAccepted.some((accepted, index) => accepted && finalDelay === delays[index]),
      }
    }
  }
}
