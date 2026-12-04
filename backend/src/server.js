import { loadConfig } from './config.js'
import { createDb } from './db.js'
import { createPeers } from './peers.js'
import { createRecoveryAdapter } from './recovery-db.js'
import { createApp } from './routes.js'
import { createServices } from './services.js'
import { createTxnLog } from './txnlog.js'

const config = loadConfig(process.env)
const txnLog = createTxnLog({ nodeId: config.nodeId, file: config.txnLogFile })
const db = createDb(config, txnLog)
const peers = createPeers(config)
const recovery = createRecoveryAdapter({ config, db, peers })
const services = createServices({ config, db, peers, recovery })
const app = createApp({ config, db, services, recovery, txnLog })

recovery.startReplayLoop()

const server = app.listen(config.port, () => {
  console.log(
    `Node ${config.nodeId} API listening on port ${config.port} (isolation=${config.isolation}, version=${config.appVersion})`,
  )
})

let shuttingDown = false
async function shutdown(signal) {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`Node ${config.nodeId} received ${signal}, shutting down...`)
  recovery.stopReplayLoop()
  await new Promise((resolve) => server.close(resolve))
  await db.close()
  process.exit(0)
}

process.on('SIGINT', () => {
  shutdown('SIGINT').catch((err) => {
    console.error(err)
    process.exit(1)
  })
})

process.on('SIGTERM', () => {
  shutdown('SIGTERM').catch((err) => {
    console.error(err)
    process.exit(1)
  })
})
