import { useRef, useState } from 'react'
import { createServicesStore, usesSampleData } from './services.js'

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
})

function formatDate(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : dateFormat.format(date)
}

function saveMessage(record) {
  const saved = `Departure delay saved as ${record.departure_delay} min.`
  if (usesSampleData) return `${saved} Sample data updated for this session.`
  if (record.replication_status === 'confirmed') return `${saved} Replication confirmed.`
  if (record.replication_status === 'pending') return `${saved} Replication pending.`
  return saved
}

export default function App() {
  const [services] = useState(createServicesStore)
  const [records, setRecords] = useState(services.listSamples)
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [queryError, setQueryError] = useState('')
  const [activeQuery, setActiveQuery] = useState('')
  const [editing, setEditing] = useState(null)
  const [delay, setDelay] = useState('')
  const [saving, setSaving] = useState(false)
  const [editError, setEditError] = useState('')
  const [delayError, setDelayError] = useState('')
  const [notice, setNotice] = useState(null)
  const searchInput = useRef(null)
  const delayInput = useRef(null)
  const editButton = useRef(null)
  const searchBlocked = Boolean(editing) || searching
  const recordCount = `${records.length} ${records.length === 1 ? 'record' : 'records'}`

  async function search(event) {
    event.preventDefault()
    if (searchBlocked) return
    const stopId = query.trim()
    setQueryError('')
    setSearchError('')
    setNotice(null)
    if (!/^\d+$/.test(stopId)) {
      setQueryError('Enter a stop ID using digits only.')
      searchInput.current.focus()
      return
    }

    setSearching(true)
    setActiveQuery(stopId)
    setRecords([])
    try {
      const record = await services.find(stopId)
      setRecords(record ? [record] : [])
    } catch (error) {
      setSearchError(error.message)
    } finally {
      setSearching(false)
    }
  }

  function resetSearch() {
    setQuery('')
    setActiveQuery('')
    setSearchError('')
    setQueryError('')
    setNotice(null)
    setRecords(services.listSamples())
    searchInput.current.focus()
  }

  function startEdit(record, button) {
    editButton.current = button
    setEditing(record)
    setDelay(String(record.departure_delay))
    setEditError('')
    setDelayError('')
    setNotice(null)
  }

  function closeEdit() {
    setEditing(null)
    requestAnimationFrame(() => editButton.current?.focus())
  }

  async function save(event) {
    event.preventDefault()
    if (saving) return
    const value = delay.trim()
    const minutes = Number(value)
    setEditError('')
    setDelayError('')
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(minutes) || minutes > 4_294_967_295) {
      setDelayError('Enter a whole number from 0 to 4,294,967,295.')
      delayInput.current.focus()
      return
    }

    setSaving(true)
    try {
      const updated = await services.updateDelay(String(editing.stop_id), minutes)
      setRecords((current) => current.map((record) =>
        String(record.stop_id) === String(editing.stop_id) ? updated : record,
      ))
      setNotice({
        message: saveMessage(updated),
        pending: !usesSampleData && updated.replication_status === 'pending',
      })
      closeEdit()
    } catch (error) {
      setEditError(error.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <header className="app-header">
        <div className="page-width header-content">
          <span className="app-name"><span aria-hidden="true" className="rail-mark" />STADVDB MCO2</span>
          <span className="mode-label">{usesSampleData ? 'Sample data' : 'API mode'}</span>
        </div>
      </header>

      <main className="page-width">
        <h1>Service records</h1>
        <p className="intro">Look up a train stop and update its departure delay.</p>

        <section className="records-panel" aria-label="Service lookup">
          <form className="search-form" onSubmit={search} noValidate>
            <label htmlFor="stop-id">Stop ID</label>
            <div className="search-actions">
              <input
                id="stop-id" ref={searchInput} inputMode="numeric" value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  setQueryError('')
                }}
                placeholder="e.g., 169557224" disabled={searchBlocked}
                aria-invalid={Boolean(queryError) || undefined}
                aria-describedby={queryError ? 'query-error' : undefined}
              />
              <button type="submit" className="primary" disabled={searchBlocked}>
                {searching ? 'Searching…' : 'Search'}
              </button>
              {(activeQuery || query) && (
                <button type="button" className="subtle" onClick={resetSearch} disabled={searchBlocked}>Clear</button>
              )}
            </div>
            {queryError && <p id="query-error" className="error" role="alert">{queryError}</p>}
          </form>

          <div className="results-bar">
            <h2>Results</h2>
            <span role="status">{searching ? 'Searching…' : recordCount}</span>
          </div>

          {notice && (
            <p role="status" className={notice.pending ? 'notice notice-pending' : 'notice'}>{notice.message}</p>
          )}

          {searchError && (
            <div className="result-state" role="alert">
              <p>Couldn’t load the service record</p>
              <p>{searchError} Try searching again.</p>
            </div>
          )}

          {!searchError && records.length === 0 && (
            <div className="result-state" role="status">
              <p>{searching ? 'Looking up the stop…' :
                activeQuery ? `No record found for stop ${activeQuery}.` : 'Find a stop to get started'}</p>
              {!searching && <p>{activeQuery ? 'Check the stop ID or try another one.' : 'Enter the full stop ID in the search field.'}</p>}
            </div>
          )}

          {records.length > 0 && (
            <table role="table" aria-label="Service records">
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader" scope="col">Stop ID</th>
                  <th role="columnheader" scope="col">Service date</th>
                  <th role="columnheader" scope="col">Service type</th>
                  <th role="columnheader" scope="col">Station code</th>
                  <th role="columnheader" scope="col" className="numeric">Departure delay</th>
                  <th role="columnheader" scope="col" className="align-end">Actions</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {records.map((record) => (
                  <tr role="row" key={record.stop_id} className={editing?.stop_id === record.stop_id ? 'editing-row' : undefined}>
                    <th role="rowheader" scope="row" className="stop-cell">
                      <span className="mobile-label" aria-hidden="true">Stop ID</span>
                      {record.stop_id}
                    </th>
                    <td role="cell">
                      <span className="mobile-label" aria-hidden="true">Service date</span>
                      <time dateTime={record.service_date}>{formatDate(record.service_date)}</time>
                    </td>
                    <td role="cell">
                      <span className="mobile-label" aria-hidden="true">Service type</span><span>{record.service_type}</span>
                    </td>
                    <td role="cell">
                      <span className="mobile-label" aria-hidden="true">Station code</span><span>{record.station_code}</span>
                    </td>
                    <td role="cell" className="numeric">
                      <span className="mobile-label" aria-hidden="true">Departure delay</span><span>{record.departure_delay} min</span>
                    </td>
                    <td role="cell" className="align-end action-cell">
                      <button
                        type="button" className="edit-button" aria-label={`Edit stop ${record.stop_id}`}
                        aria-expanded={editing?.stop_id === record.stop_id}
                        aria-controls={editing?.stop_id === record.stop_id ? 'departure-editor' : undefined}
                        onClick={(event) => startEdit(record, event.currentTarget)}
                        disabled={searchBlocked}
                      >
                        {editing?.stop_id === record.stop_id ? 'Editing' : 'Edit'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {editing && (
            <section id="departure-editor" className="edit-panel" aria-labelledby="edit-heading">
              <div>
                <h2 id="edit-heading">Edit stop {editing.stop_id}</h2>
                <p className="edit-context">{editing.service_type} · {editing.station_code} · {formatDate(editing.service_date)}</p>
                <p className="current-delay">Current delay <strong>{editing.departure_delay} min</strong></p>
              </div>
              <form onSubmit={save} noValidate onKeyDown={(event) => {
                if (event.key === 'Escape' && !saving) {
                  event.preventDefault()
                  closeEdit()
                }
              }}>
                <label htmlFor="departure-delay">Departure delay in minutes</label>
                <input
                  id="departure-delay" ref={delayInput} inputMode="numeric" autoFocus value={delay}
                  onChange={(event) => {
                    setDelay(event.target.value)
                    setDelayError('')
                  }}
                  disabled={saving} aria-invalid={Boolean(delayError) || undefined}
                  aria-describedby={delayError ? 'delay-error' : undefined}
                />
                {delayError && <p className="error" id="delay-error" role="alert">{delayError}</p>}
                {editError && <p className="error" role="alert">{editError}</p>}
                <div className="edit-actions">
                  <button type="submit" className="primary" disabled={saving}>{saving ? 'Saving…' : 'Save delay'}</button>
                  <button type="button" onClick={closeEdit} disabled={saving}>Cancel</button>
                </div>
              </form>
            </section>
          )}
        </section>

        {usesSampleData && <p className="sample-note">Sample edits reset when you reload the page.</p>}
      </main>
    </>
  )
}
