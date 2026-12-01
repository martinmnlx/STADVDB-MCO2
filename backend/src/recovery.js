import { randomUUID } from 'node:crypto'

// In-memory model. A database adapter must commit each row and its log entry together.
export class RecoveryNode {
  constructor(id) {
    this.id = id
    this.online = true
    this.rows = new Map()
    this.pending = new Map()
    this.applied = new Set()
  }

  update(stopId, delay, destination) {
    if (!this.online || !this.rows.has(stopId)) throw new Error('Source row unavailable')
    const operation = { id: randomUUID(), stopId, delay, destination: destination.id }
    this.rows.set(stopId, delay)
    this.pending.set(operation.id, operation)
    this.replay(destination)
    return operation
  }

  receive(operation) {
    if (!this.online || operation.destination !== this.id) throw new Error('Destination unavailable')
    if (!this.applied.has(operation.id)) {
      this.rows.set(operation.stopId, operation.delay)
      this.applied.add(operation.id)
    }
    return operation.id
  }

  replay(destination) {
    if (!this.online || !destination.online) return
    // Map iteration preserves the order of writes from this source.
    for (const operation of this.pending.values()) {
      if (operation.destination !== destination.id) continue
      const acknowledgement = destination.receive(operation)
      if (acknowledgement !== operation.id) break
      this.pending.delete(operation.id)
    }
  }
}
