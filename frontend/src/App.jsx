import { ArrowLeftRight, Database, FlaskConical, Network, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import Transactions from './Transactions.jsx'
import { usesSampleData } from './services.js'
import TestRuns, { RunList } from './TestRuns.jsx'

const nodes = [
  { id: 1, coverage: 'Full dataset', role: 'Central node' },
  { id: 2, coverage: 'Sprinter', role: 'Shard' },
  { id: 3, coverage: 'Other service types', role: 'Shard' },
]
const pages = {
  overview: 'Cluster Overview',
  transactions: 'Transactions',
  replication: 'Replication',
  recovery: 'Recovery',
  tests: 'Test Runs',
}

const pageIcons = {
  overview: Network,
  transactions: Database,
  replication: ArrowLeftRight,
  recovery: RotateCcw,
  tests: FlaskConical,
}

function currentPage() {
  const hash = window.location.hash.slice(1)
  return Object.hasOwn(pages, hash) ? hash : 'overview'
}

async function readHealth(id) {
  try {
    const response = await fetch(`/api/nodes/${id}/health`, {
      signal: AbortSignal.timeout(3500),
      cache: 'no-store',
    })
    const data = await response.json().catch(() => null)
    if (data?.nodeId !== id) return { label: 'Unknown' }
    if (response.status === 503 && data.error === 'db_unavailable') return { label: 'Database unavailable' }
    if (response.ok && data.status === 'ok' && Array.isArray(data.pendingOutbox)) {
      return { label: 'Healthy', outbox: data.pendingOutbox, isolation: data.isolation }
    }
    return { label: 'Unknown' }
  } catch {
    return { label: 'Unreachable' }
  }
}

function useHealth() {
  const [health, setHealth] = useState({})
  useEffect(() => {
    if (usesSampleData) return
    let active = true
    let polling = false
    async function refresh() {
      if (document.hidden || polling) return
      polling = true
      await Promise.all(nodes.map(async ({ id }) => {
        const result = await readHealth(id)
        if (active) setHealth((previous) => ({
          ...previous,
          [id]: { ...result, previousOutbox: previous[id]?.outbox },
        }))
      }))
      polling = false
    }
    refresh()
    const timer = window.setInterval(refresh, 5000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  return health
}

function Status({ health }) {
  const label = usesSampleData ? 'Sample' : health?.label ?? 'Unknown'
  return <span className={`node-status ${label === 'Healthy' ? 'healthy' : ''}`}>{label}</span>
}

function NodeCard({ node, health }) {
  return (
    <article className="map-node">
      <div className="node-header"><h2>Node {node.id}</h2><Status health={health} /></div>
      <p>{node.coverage}</p>
      <small>{node.role}</small>
    </article>
  )
}

function ClusterMap({ health }) {
  return (
    <section className="cluster-map" aria-label="Node 1 connects to Nodes 2 and 3">
      <NodeCard node={nodes[0]} health={health[1]} />
      <div className="map-lines" aria-hidden="true"><span /><span /></div>
      <div className="map-shards">
        {nodes.slice(1).map((node) => <NodeCard key={node.id} node={node} health={health[node.id]} />)}
      </div>
    </section>
  )
}

const routes = [[1, 2], [2, 1], [1, 3], [3, 1]]
const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function QueueList({ health, showChanges = false }) {
  return (
    <ul className="data-list">
      {routes.map(([source, destination]) => {
        const outbox = health[source]?.outbox
        const queue = outbox?.find((item) => item.dest_node === destination)
        const previousOutbox = health[source]?.previousOutbox
        const previousCount = previousOutbox?.find((item) => item.dest_node === destination)?.pending_count ?? 0
        const count = queue?.pending_count ?? 0
        const change = showChanges && outbox && previousOutbox ? count - previousCount : 0
        const oldest = queue?.oldest_at && new Date(queue.oldest_at)
        return (
          <li key={`${source}-${destination}`}>
            <strong>Node {source} → Node {destination}</strong>
            <span>{outbox ? `${count} pending` : 'Unknown'}
              {change !== 0 && ` · ${Math.abs(change)} ${change > 0 ? 'added to queue' : 'left queue'} since last check`}
              {oldest && !Number.isNaN(oldest.getTime()) && ` · Oldest ${timeFormat.format(oldest)}`}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

export default function App() {
  const [page, setPage] = useState(currentPage)
  const [writes, setWrites] = useState([])
  const [runs, setRuns] = useState([])
  const heading = useRef(null)
  const health = useHealth()
  useEffect(() => {
    function navigate() {
      setPage(currentPage())
      requestAnimationFrame(() => heading.current?.focus())
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])

  function recordWrite(record) {
    if (usesSampleData) return
    setWrites((previous) => [record, ...previous].slice(0, 20))
  }

  return (
    <div className="workspace">
      <aside className="sidebar">
        <a className="app-name" href="#overview"><span aria-hidden="true" className="rail-mark" />STADVDB MCO2</a>
        <nav aria-label="Workspace">
          {Object.entries(pages).map(([id, label]) => {
            const Icon = pageIcons[id]
            return (
              <a key={id} href={`#${id}`} aria-current={page === id ? 'page' : undefined}>
                <Icon size={17} aria-hidden="true" />{label}
              </a>
            )
          })}
        </nav>
        <span className="mode-label">{usesSampleData ? 'Sample data' : 'API mode'}</span>
      </aside>
      <main className="workspace-main">
        <h1 ref={heading} tabIndex={-1}>{pages[page]}</h1>
        {page === 'overview' && <ClusterMap health={health} />}
        <div hidden={page !== 'transactions'}><Transactions onWrite={recordWrite} /></div>
        {page === 'replication' && (
          <>
            <section className="workspace-section"><h2>Replication queues</h2><QueueList health={health} /></section>
            <section className="workspace-section">
              <h2>Recent write acknowledgments</h2>
              {writes.length ? (
                <ul className="data-list">{writes.map((write, index) => (
                  <li key={write.op_id ?? index}>
                    <strong>{write.deleted ? 'Deleted' : 'Edited'} stop {write.stop_id}</strong>
                    <span className="verdict">{write.replication_status ?? 'Unknown'}</span>
                  </li>
                ))}</ul>
              ) : <p className="muted">No live writes recorded in this session.</p>}
            </section>
          </>
        )}
        {page === 'recovery' && (
          <>
            <section className="workspace-section">
              <h2>Node health</h2>
              <ul className="data-list">{nodes.map(({ id }) => (
                <li key={id}><strong>Node {id}</strong><Status health={health[id]} /></li>
              ))}</ul>
            </section>
            <section className="workspace-section"><h2>Pending replay</h2><QueueList health={health} showChanges /></section>
            <section className="workspace-section">
              <h2>Recovery evidence</h2>
              {runs.some((run) => run.caseId.startsWith('F'))
                ? <RunList runs={runs.filter((run) => run.caseId.startsWith('F'))} />
                : <p className="muted">Import F1–F4 results from <a href="#tests">Test Runs</a> to see recovery evidence.</p>}
            </section>
          </>
        )}
        <div hidden={page !== 'tests'}><TestRuns runs={runs} onImport={setRuns} /></div>
      </main>
    </div>
  )
}
