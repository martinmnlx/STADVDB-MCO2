// DEMO OF PROTOTYPE ONLY

import assert from 'node:assert/strict'
import { RecoveryNode } from '../src/recovery.js'

const stop = 169557224 // Sprinter, owned by Node 2
for (const [sourceId, destinationId, outage, recovery] of [[2, 1, 'F1', 'F2'], [1, 2, 'F3', 'F4']]) {
  const source = new RecoveryNode(sourceId)
  const destination = new RecoveryNode(destinationId)
  source.rows.set(stop, 1)
  destination.rows.set(stop, 1)
  destination.online = false
  const first = source.update(stop, 3, destination)
  assert.equal(source.pending.size, 1)
  assert.equal(source.rows.get(stop), 3)
  assert.equal(destination.rows.get(stop), 1)
  console.log(outage, 'Node', destinationId, 'offline. Source delay = 3. Pending writes =', source.pending.size)

  source.update(stop, 5, destination)
  destination.online = true
  source.replay(destination)
  assert.equal(destination.rows.get(stop), 5)
  assert.equal(source.pending.size, 0)
  assert.equal(destination.applied.size, 2)
  destination.receive(first)
  assert.equal(destination.rows.get(stop), 5)
  assert.equal(destination.applied.size, 2)
  console.log(recovery, 'Replayed both writes. Final delay =', destination.rows.get(stop), 'Pending writes =', source.pending.size)
  console.log('Retrying the first write preserved the final delay.')
}
