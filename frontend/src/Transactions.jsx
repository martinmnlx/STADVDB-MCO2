import { NativeSelect, NativeSelectOption } from './components/ui/native-select.jsx'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './components/ui/table.jsx'
import { Button } from './components/ui/button.jsx'
import { Input } from './components/ui/input.jsx'
import { useRef, useState } from 'react'
import { createServicesStore, usesSampleData } from './services.js'

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
})
const entryNodes = [1, 2, 3]

const insertFields = [
  { name: 'stop_id', label: 'Stop ID', inputMode: 'numeric', pattern: '[0-9]{1,10}', maxLength: 10 },
  { name: 'service_date', label: 'Service date', type: 'date' },
  { name: 'service_type', label: 'Service type', maxLength: 20 },
  { name: 'station_code', label: 'Station code', maxLength: 10 },
  { name: 'departure_delay', label: 'Departure delay in minutes', inputMode: 'numeric', pattern: '[0-9]{1,10}', maxLength: 10, defaultValue: '0' },
]

function readNewRecord(form) {
  const fields = Object.fromEntries([...new FormData(form)].map(([name, value]) => [name, value.trim()]))
  const { stop_id, departure_delay, service_date, service_type, station_code } = fields
  if (!/^\d{1,10}$/.test(stop_id) || Number(stop_id) > 2_147_483_647) {
    throw new Error('Enter a whole-number stop ID from 0 to 2,147,483,647.')
  }
  if (!/^\d{1,10}$/.test(departure_delay) || Number(departure_delay) > 4_294_967_295) {
    throw new Error('Enter a whole-number delay from 0 to 4,294,967,295.')
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(service_date)) throw new Error('Enter a date with a four-digit year.')
  if (!service_type || !station_code) throw new Error('Enter a service type and station code.')
  return { ...fields, stop_id: Number(stop_id), departure_delay: Number(departure_delay) }
}

function formatDate(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : dateFormat.format(date)
}

function writeDetails(record) {
  const replication = record.replication_status ? `Replication ${record.replication_status}.` : ''
  const coordinator = record.coordinator_node ? `Coordinator Node ${record.coordinator_node}.` : ''
  const shard = record.owner_shard ? `Owning shard Node ${record.owner_shard}.` : ''
  return [replication, coordinator, shard].filter(Boolean).join(' ')
}

function saveMessage(record) {
  const saved = `Departure delay saved as ${record.departure_delay} min.`
  if (usesSampleData) return `${saved} Sample data updated for this session.`
  return [saved, writeDetails(record)].filter(Boolean).join(' ')
}

export default function Transactions({ onWrite }) {
  const [services] = useState(createServicesStore)
  const [records, setRecords] = useState(services.listSamples)
  const [query, setQuery] = useState('')
  const [entryNode, setEntryNode] = useState('all')
  const [nodeResults, setNodeResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [queryError, setQueryError] = useState('')
  const [activeQuery, setActiveQuery] = useState('')
  const [editing, setEditing] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [deleteError, setDeleteError] = useState('')
  const [delay, setDelay] = useState('')
  const [inserting, setInserting] = useState(false)
  const [insertError, setInsertError] = useState('')
  const insertButton = useRef(null)
  const [saving, setSaving] = useState(false)
  const [editError, setEditError] = useState('')
  const [delayError, setDelayError] = useState('')
  const [notice, setNotice] = useState(null)
  const searchInput = useRef(null)
  const delayInput = useRef(null)
  const editButton = useRef(null)
  const searchBlocked = Boolean(editing || deleting || inserting) || searching
  const recordCount = `${records.length} ${records.length === 1 ? 'record' : 'records'}`
  const isEditing = (record) => editing?.stop_id === record.stop_id && editing.entryNode === record.entryNode

  async function loadRecords(stopId) {
    if (usesSampleData) {
      const record = await services.find(stopId)
      setRecords(record ? [record] : [])
      return
    }

    const targets = entryNode === 'all' ? entryNodes : [Number(entryNode)]
    const responses = await Promise.allSettled(targets.map((id) => services.find(stopId, id)))
    const found = []
    const otherResults = []
    responses.forEach((response, index) => {
      const id = targets[index]
      if (response.status === 'rejected') {
        otherResults.push({ id, failed: true, message: response.reason.message })
      } else if (response.value) {
        found.push({ ...response.value, entryNode: id })
      } else {
        otherResults.push({ id, failed: false, message: 'Record unavailable.' })
      }
    })
    setRecords(found)
    setNodeResults(otherResults)
  }

  async function search(event) {
    event.preventDefault()
    if (searchBlocked) return
    const stopId = query.trim()
    setQueryError('')
    setSearchError('')
    setNotice(null)
    if (!/^\d{1,10}$/.test(stopId) || Number(stopId) > 2_147_483_647) {
      setQueryError('Enter a whole-number stop ID from 0 to 2,147,483,647.')
      searchInput.current.focus()
      return
    }

    setSearching(true)
    setActiveQuery(stopId)
    setRecords([])
    setNodeResults([])
    try {
      await loadRecords(String(Number(stopId)))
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
    setNodeResults([])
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
      const stopId = String(editing.stop_id)
      const updated = await services.updateDelay(stopId, minutes, editing.entryNode)
      onWrite(updated, editing.entryNode)
      if (usesSampleData) {
        setRecords((current) => current.map((record) => record.stop_id === updated.stop_id ? updated : record))
      } else {
        await loadRecords(stopId)
      }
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

  function closeInsert() {
    setInserting(false)
    requestAnimationFrame(() => insertButton.current?.focus())
  }

  async function insert(event) {
    event.preventDefault()
    if (saving) return
    setInsertError('')
    const target = usesSampleData ? undefined : entryNode === 'all' ? 1 : Number(entryNode)
    let record
    try {
      record = readNewRecord(event.currentTarget)
    } catch (error) {
      setInsertError(error.message)
      return
    }

    setSaving(true)
    try {
      const created = await services.insert(record, target)
      onWrite({ ...created, inserted: true }, target)
      const stopId = String(created.stop_id)
      setQuery(stopId)
      setActiveQuery(stopId)
      setNodeResults([])
      setRecords([{ ...created, entryNode: target }])
      setNotice({
        message: [`Stop ${stopId} added.`, writeDetails(created)].filter(Boolean).join(' '),
        pending: created.replication_status === 'pending',
      })
      closeInsert()
    } catch (error) {
      setInsertError(error.message)
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    setSaving(true)
    setDeleteError('')
    try {
      const stopId = String(deleting.stop_id)
      const result = await services.remove(stopId, deleting.entryNode)
      onWrite(result, deleting.entryNode)
      if (usesSampleData) {
        setRecords((current) => current.filter((record) => record.stop_id !== deleting.stop_id))
      } else {
        await loadRecords(stopId)
      }
      setNotice({
        message: [`Stop ${deleting.stop_id} deleted.`, writeDetails(result)].filter(Boolean).join(' '),
        pending: result.replication_status === 'pending',
      })
      setDeleting(null)
      requestAnimationFrame(() => searchInput.current?.focus())
    } catch (error) {
      setDeleteError(error.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="mb-4 flex justify-end">
        <Button ref={insertButton} disabled={searchBlocked} onClick={() => {
          setNotice(null)
          setSearchError('')
          setQueryError('')
          setInsertError('')
          setInserting(true)
        }}>Add service record</Button>
      </div>
      {inserting && (
        <section className="records-panel mb-4 p-5" aria-labelledby="insert-heading">
          <h2 id="insert-heading" className="mb-3 text-base font-semibold">Add service record</h2>
          {!usesSampleData && (
            <p className="muted mb-4 text-sm">Submit this insert through Node {entryNode === 'all' ? 1 : entryNode}.</p>
          )}
          <form onSubmit={insert}>
            <div className="grid gap-4 sm:grid-cols-2">
              {insertFields.map(({ name, label, ...props }, index) => (
                <div key={name}>
                  <label htmlFor={`new-${name}`}>{label}</label>
                  <Input id={`new-${name}`} name={name} required disabled={saving} autoFocus={index === 0} {...props} />
                </div>
              ))}
            </div>
            {insertError && <p className="error" role="alert">{insertError}</p>}
            <div className="edit-actions">
              <Button type="submit" disabled={saving}>{saving ? 'Adding…' : 'Save record'}</Button>
              <Button type="button" variant="outline" onClick={closeInsert} disabled={saving}>Cancel</Button>
            </div>
          </form>
        </section>
      )}
      <section className="records-panel" aria-label="Service lookup">
        <form className="search-form" onSubmit={search} noValidate>
          <div className="search-fields">
            {!usesSampleData && (
              <div className="node-picker">
                <label htmlFor="entry-node">API node</label>
                <NativeSelect
                  id="entry-node"
                  value={entryNode}
                  disabled={searchBlocked}
                  onChange={(event) => {
                    setEntryNode(event.target.value)
                    setActiveQuery('')
                    setRecords([])
                    setNodeResults([])
                    setSearchError('')
                    setNotice(null)
                  }}
                >
                  <NativeSelectOption value="all">All nodes</NativeSelectOption>
                  {entryNodes.map((id) => <NativeSelectOption key={id} value={id}>Node {id}</NativeSelectOption>)}
                </NativeSelect>
              </div>
            )}
            <div className="stop-search">
              <label htmlFor="stop-id">Stop ID</label>
              <div className="search-actions">
                <Input
                  id="stop-id" ref={searchInput} inputMode="numeric" value={query}
                  onChange={(event) => {
                    setQuery(event.target.value)
                    setQueryError('')
                  }}
                  placeholder="e.g., 169557224" disabled={searchBlocked}
                  aria-invalid={Boolean(queryError) || undefined}
                  aria-describedby={queryError ? 'query-error' : undefined}
                />
                <Button type="submit" variant="default" disabled={searchBlocked}>
                  {searching ? 'Searching…' : 'Search'}
                </Button>
                {(activeQuery || query) && (
                  <Button type="button" variant="ghost" onClick={resetSearch} disabled={searchBlocked}>Clear</Button>
                )}
              </div>
            </div>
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

        {nodeResults.length > 0 && (
          <ul className="node-results" aria-label="Node lookup results" aria-live="polite">
            {nodeResults.map(({ id, failed, message }) => (
              <li key={id} className={failed ? 'error' : undefined}>Node {id} · {message}</li>
            ))}
          </ul>
        )}

        {!searchError && nodeResults.length === 0 && records.length === 0 && (
          <div className="result-state" role="status">
            <p>{searching ? 'Looking up the stop…' :
              activeQuery ? `No record found for stop ${activeQuery}.` : 'Find a stop to get started'}</p>
            {!searching && <p>{activeQuery ? 'Check the stop ID or try another one.' : 'Enter the full stop ID in the search field.'}</p>}
          </div>
        )}

        {records.length > 0 && (
          <Table role="table" aria-label="Service records">
            <TableHeader role="rowgroup">
              <TableRow role="row">
                <TableHead role="columnheader" scope="col">Stop ID</TableHead>
                {!usesSampleData && <TableHead role="columnheader" scope="col">API node</TableHead>}
                <TableHead role="columnheader" scope="col">Service date</TableHead>
                <TableHead role="columnheader" scope="col">Service type</TableHead>
                <TableHead role="columnheader" scope="col">Station code</TableHead>
                <TableHead role="columnheader" scope="col" className="numeric">Departure delay</TableHead>
                <TableHead role="columnheader" scope="col" className="align-end">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody role="rowgroup">
              {records.map((record) => (
                <TableRow role="row" key={record.entryNode ?? record.stop_id} className={isEditing(record) ? 'editing-row' : undefined}>
                  <th role="rowheader" scope="row" className="stop-cell">
                    <span className="mobile-label" aria-hidden="true">Stop ID</span>
                    {record.stop_id}
                  </th>
                  {!usesSampleData && (
                    <TableCell role="cell"><span className="mobile-label" aria-hidden="true">API node</span>Node {record.entryNode}</TableCell>
                  )}
                  <TableCell role="cell">
                    <span className="mobile-label" aria-hidden="true">Service date</span>
                    <time dateTime={record.service_date}>{formatDate(record.service_date)}</time>
                  </TableCell>
                  <TableCell role="cell">
                    <span className="mobile-label" aria-hidden="true">Service type</span><span>{record.service_type}</span>
                  </TableCell>
                  <TableCell role="cell">
                    <span className="mobile-label" aria-hidden="true">Station code</span><span>{record.station_code}</span>
                  </TableCell>
                  <TableCell role="cell" className="numeric">
                    <span className="mobile-label" aria-hidden="true">Departure delay</span><span>{record.departure_delay} min</span>
                  </TableCell>
                  <TableCell role="cell" className="align-end action-cell">
                    <Button
                      type="button" variant="outline" size="sm" aria-label={`Edit stop ${record.stop_id}${record.entryNode ? ` via Node ${record.entryNode}` : ''}`}
                      aria-expanded={isEditing(record)}
                      aria-controls={isEditing(record) ? 'departure-editor' : undefined}
                      onClick={(event) => startEdit(record, event.currentTarget)}
                      disabled={searchBlocked}
                    >
                      {isEditing(record) ? 'Editing' : 'Edit'}
                    </Button>
                    <Button type="button" variant="destructive" size="sm" disabled={searchBlocked}
                      aria-label={`Delete stop ${record.stop_id}${record.entryNode ? ` via Node ${record.entryNode}` : ''}`}
                      onClick={(event) => {
                        editButton.current = event.currentTarget
                        setNotice(null)
                        setDeleteError('')
                        setDeleting(record)
                      }}>Delete</Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        {deleting && (
          <section className="edit-panel" aria-labelledby="delete-heading">
            <div>
              <h2 id="delete-heading">Delete stop {deleting.stop_id}?</h2>
              <p className="edit-context">{deleting.entryNode ? `Submit this delete through Node ${deleting.entryNode}.` : 'This removes the service record from the dataset.'}</p>
            </div>
            <div>
              <div className="edit-actions">
                <Button type="button" autoFocus disabled={saving} onClick={() => {
                  setDeleting(null)
                  requestAnimationFrame(() => editButton.current?.focus())
                }} variant="outline">Cancel</Button>
                <Button type="button" variant="destructive" onClick={remove} disabled={saving}>
                  {saving ? 'Deleting…' : 'Delete record'}
                </Button>
              </div>
              {deleteError && <p className="error" role="alert">{deleteError}</p>}
            </div>
          </section>
        )}

        {editing && (
          <section id="departure-editor" className="edit-panel" aria-labelledby="edit-heading">
            <div>
              <h2 id="edit-heading">Edit stop {editing.stop_id}</h2>
              <p className="edit-context">
                {editing.service_type} · {editing.station_code} · {formatDate(editing.service_date)}
                {editing.entryNode && ` · Via Node ${editing.entryNode}`}
              </p>
              <p className="current-delay">Current delay <strong>{editing.departure_delay} min</strong></p>
            </div>
            <form onSubmit={save} noValidate onKeyDown={(event) => {
              if (event.key === 'Escape' && !saving) {
                event.preventDefault()
                closeEdit()
              }
            }}>
              <label htmlFor="departure-delay">Departure delay in minutes</label>
              <Input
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
                <Button type="submit" variant="default" disabled={saving}>{saving ? 'Saving…' : 'Save delay'}</Button>
                <Button type="button" onClick={closeEdit} disabled={saving} variant="outline">Cancel</Button>
              </div>
            </form>
          </section>
        )}
      </section>

      {usesSampleData && <p className="sample-note">Sample changes reset when you reload the page.</p>}
    </>
  )
}
