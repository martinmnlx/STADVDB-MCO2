// Server-side transaction timing evidence. The runner's client timings only show that HTTP requests were
// in flight together; these entries show when each database transaction really began and committed.
import { appendFile } from 'node:fs/promises'

export function createTxnLog({ nodeId, file = '', capacity = 5000 } = {}) {
  const entries = []
  return {
    record(entry) {
      const full = { nodeId, ...entry }
      entries.push(full)
      if (entries.length > capacity) entries.shift()
      if (file) appendFile(file, JSON.stringify(full) + '\n').catch(() => {})
    },
    list({ stopId, since, limit = 500 } = {}) {
      return entries
        .filter((e) => (stopId === undefined || e.stopId === stopId) && (!since || e.startedAt >= since))
        .slice(-limit)
    },
    clear() {
      entries.length = 0
    },
  }
}
