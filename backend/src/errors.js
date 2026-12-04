// Error types shared by the API, the replication layer and the peer client.

export class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message ?? code)
    this.status = status
    this.code = code
    this.extra = extra
  }

  toBody() {
    return { error: this.code, message: this.message, ...this.extra }
  }
}

// Thrown when a peer node cannot be reached at all (refused, timed out, DNS).
// An HTTP error response from a reachable peer is NOT a PeerError.
export class PeerError extends Error {
  constructor(nodeId, message, cause) {
    super(message)
    this.nodeId = nodeId
    this.cause = cause
  }
}

const MYSQL_DEADLOCK = 1213
const MYSQL_LOCK_WAIT_TIMEOUT = 1205

export const isDeadlock = (error) => error?.errno === MYSQL_DEADLOCK
export const isLockWaitTimeout = (error) => error?.errno === MYSQL_LOCK_WAIT_TIMEOUT
export const isRetryableDbError = (error) => isDeadlock(error) || isLockWaitTimeout(error)
