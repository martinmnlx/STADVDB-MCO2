import { Badge } from './components/ui/badge.jsx'
import { Card } from './components/ui/card.jsx'
import { Input } from './components/ui/input.jsx'
import { useState } from 'react'

const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const cases = /^(C[1-3]|F[1-4])$/
const verdicts = ['pass', 'fail', 'blocked', 'unverified']

function parseEvidence(text) {
  const rows = new Map()
  const invalid = []
  text.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return
    try {
      const run = JSON.parse(line)
      if (!run || !cases.test(run.caseId) || !Number.isInteger(run.trial) || run.trial < 1
        || typeof run.runId !== 'string' || !verdicts.includes(run.verdict)
        || typeof run.recordedAt !== 'string' || Number.isNaN(Date.parse(run.recordedAt))) {
        throw new Error('Invalid evidence record')
      }
      rows.set(JSON.stringify([run.caseId, run.trial, run.runId]), run)
    } catch {
      invalid.push(index + 1)
    }
  })
  const runs = [...rows.values()].sort((a, b) => a.caseId.localeCompare(b.caseId) || a.trial - b.trial
    || Date.parse(b.recordedAt) - Date.parse(a.recordedAt))
  return { runs, invalid }
}

export function RunList({ runs }) {
  return (
    <ul className="data-list evidence-list">
      {runs.map((run) => (
        <li key={JSON.stringify([run.caseId, run.trial, run.runId])}>
          <details>
            <summary>
              <strong>{run.caseId} · Trial {run.trial}</strong>
              <span>Stop {run.stopId ?? '—'} · {run.isolationLevel ?? 'Isolation unrecorded'}</span>
              <time dateTime={run.recordedAt}>{timeFormat.format(new Date(run.recordedAt))}</time>
              <Badge variant={run.verdict === 'fail' ? 'destructive' : 'outline'} className={{
                pass: 'capitalize bg-green-50 text-green-800',
                blocked: 'capitalize bg-amber-50 text-amber-900',
              }[run.verdict] ?? 'capitalize'}>{run.verdict}</Badge>
            </summary>
            <dl className="evidence-details">
              {[
                ['Operations', run.operations],
                ['Checks', run.checks],
                ['Evidence and observations', { notes: run.notes, review: run.review }],
              ].map(([label, value]) => (
                <div key={label}><dt>{label}</dt><dd><pre>{JSON.stringify(value ?? 'Unavailable', null, 2)}</pre></dd></div>
              ))}
            </dl>
          </details>
        </li>
      ))}
    </ul>
  )
}

export default function TestRuns({ runs, onImport }) {
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function importFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setLoading(true)
    setError('')
    setMessage('')
    try {
      const result = parseEvidence(await file.text())
      if (result.runs.length) {
        onImport(result.runs)
        setMessage(`Imported ${result.runs.length} results from ${file.name}.`)
      }
      if (result.invalid.length) setError(`Invalid evidence on lines ${result.invalid.join(', ')}.`)
      else if (!result.runs.length) setError('The file contains no test results.')
    } catch {
      setError('Could not read the evidence file.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <Card className="workspace-section">
        <label htmlFor="evidence-file">Import runner evidence (.jsonl)</label>
        <Input id="evidence-file" type="file" accept=".jsonl,.ndjson" onChange={importFile} disabled={loading} />
        <p role="status">{loading ? 'Reading evidence…' : message}</p>
        {error && <p role="alert" className="error">{error}</p>}
      </Card>
      <Card className="workspace-section">
        <h2>Case results</h2>
        {runs.length ? <RunList runs={runs} /> : <p className="muted">Choose a JSONL evidence file from the services case runner.</p>}
      </Card>
    </>
  )
}
