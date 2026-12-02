import { useRef, useState } from 'react'
import { createServicesStore, usesSampleData } from './services.js'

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
  const [activeQuery, setActiveQuery] = useState('')
  const [editing, setEditing] = useState(null)
  const [delay, setDelay] = useState('')
  const [saving, setSaving] = useState(false)
  const [editError, setEditError] = useState('')
  const [message, setMessage] = useState('')
  const searchInput = useRef(null)
  const editButton = useRef(null)

  async function search(event) {
    event.preventDefault()
    if (editing || searching) return
    const stopId = query.trim()
    setSearchError('')
    setMessage('')
    if (!/^\d+$/.test(stopId)) {
      setSearchError('Enter a stop ID using digits only.')
      searchInput.current.focus()
      return
    }

    setSearching(true)
    setActiveQuery(stopId)
    try {
      const record = await services.find(stopId)
      setRecords(record ? [record] : [])
    } catch (error) {
      setRecords([])
      setSearchError(error.message)
    } finally {
      setSearching(false)
    }
  }

  function resetSearch() {
    setQuery('')
    setActiveQuery('')
    setSearchError('')
    setMessage('')
    setRecords(services.listSamples())
    searchInput.current.focus()
  }

  function startEdit(record, button) {
    editButton.current = button
    setEditing(record)
    setDelay(String(record.departure_delay))
    setEditError('')
    setMessage('')
  }

  function closeEdit() {
    setEditing(null)
    setEditError('')
    requestAnimationFrame(() => editButton.current?.focus())
  }

  async function save(event) {
    event.preventDefault()
    if (saving) return
    const value = delay.trim()
    const minutes = Number(value)
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(minutes) || minutes > 4_294_967_295) {
      setEditError('Enter a whole number from 0 to 4,294,967,295.')
      return
    }

    setSaving(true)
    setEditError('')
    try {
      const updated = await services.updateDelay(String(editing.stop_id), minutes)
      setRecords((current) => current.map((record) => record.stop_id === editing.stop_id ? updated : record))
      setMessage(saveMessage(updated))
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
        <div className="header-content">
          <span className="app-name">STADVDB MCO2</span>
          {usesSampleData && <span className="sample-label">Sample data</span>}
        </div>
      </header>
      <main>
        <h1>Service records</h1>
        <form className="search-form" onSubmit={search} noValidate>
          <label htmlFor="stop-id">Stop ID</label>
          <div className="search-actions">
            <input
              id="stop-id" ref={searchInput} inputMode="numeric" value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="e.g., 169557224" disabled={Boolean(editing) || searching}
              aria-invalid={Boolean(searchError) || undefined}
              aria-describedby={searchError ? 'search-error' : undefined}
            />
            <button type="submit" className="primary" disabled={Boolean(editing) || searching}>
              {searching ? 'Searching…' : 'Search'}
            </button>
            {(activeQuery || query) && (
              <button type="button" onClick={resetSearch} disabled={Boolean(editing) || searching}>Clear</button>
            )}
          </div>
          {searchError && <p id="search-error" className="error" role="alert">{searchError}</p>}
        </form>

        {message && <p role="status" className="save-message">{message}</p>}

        <div className="table-scroll" role="region" aria-label="Service records table" tabIndex={0} aria-busy={searching}>
          <table>
            <thead>
              <tr>
                <th scope="col">Stop ID</th>
                <th scope="col">Service date</th>
                <th scope="col">Service type</th>
                <th scope="col">Station code</th>
                <th scope="col" className="numeric">Departure delay</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {records.map((record) => (
                <tr key={record.stop_id}>
                  <th scope="row">{record.stop_id}</th>
                  <td>{record.service_date}</td>
                  <td>{record.service_type}</td>
                  <td>{record.station_code}</td>
                  <td className="numeric">{record.departure_delay} min</td>
                  <td>
                    <button
                      type="button" className="edit-button" aria-label={`Edit stop ${record.stop_id}`}
                      onClick={(event) => startEdit(record, event.currentTarget)}
                      disabled={Boolean(editing) || searching}
                    >
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
              {records.length === 0 && (
                <tr><td className="empty" colSpan={6} aria-live="polite">
                  {searching ? 'Searching for a service record…' : searchError ? 'No result to display.' :
                    activeQuery ? `No record found for stop ${activeQuery}.` : 'Search by stop ID to view a record.'}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>

        {editing && (
          <section className="edit-panel" aria-labelledby="edit-heading">
            <h2 id="edit-heading">Edit stop {editing.stop_id}</h2>
            <form onSubmit={save} noValidate>
              <label htmlFor="departure-delay">Departure delay in minutes</label>
              <input
                id="departure-delay" type="text" inputMode="numeric" autoFocus value={delay}
                onChange={(event) => setDelay(event.target.value)} disabled={saving}
                aria-invalid={Boolean(editError) || undefined}
                aria-describedby={editError ? 'edit-error' : undefined}
              />
              {editError && <p className="error" id="edit-error" role="alert">{editError}</p>}
              <div className="edit-actions">
                <button type="submit" className="primary" disabled={saving}>{saving ? 'Saving…' : 'Save delay'}</button>
                <button type="button" onClick={closeEdit} disabled={saving}>Cancel</button>
              </div>
            </form>
          </section>
        )}
      </main>
    </>
  )
}
