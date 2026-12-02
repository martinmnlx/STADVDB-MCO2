const fixtures = [
  { stop_id: 169557224, service_date: '2026-07-08', service_type: 'Sprinter', station_code: 'UT', departure_delay: 1 },
  { stop_id: 169557087, service_date: '2026-07-08', service_type: 'Intercity', station_code: 'ASD', departure_delay: 2 },
]

export const usesSampleData = import.meta.env.VITE_SERVICES_MODE !== 'api'

async function requestService(stopId, options) {
  const response = await fetch(`/api/services/${encodeURIComponent(stopId)}`, options)
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('The records API did not return JSON.')
  }
  if (!options && response.status === 404) return null
  if (!response.ok) throw new Error(`The records API returned HTTP ${response.status}.`)
  const service = await response.json()
  if (String(service?.stop_id) !== String(stopId) || !Number.isInteger(service.departure_delay)) {
    throw new Error('The records API returned an invalid record.')
  }
  return service
}

export function createServicesStore() {
  const records = new Map(fixtures.map((record) => [String(record.stop_id), { ...record }]))

  return {
    listSamples() {
      return usesSampleData ? [...records.values()] : []
    },
    async find(stopId) {
      return usesSampleData ? records.get(stopId) ?? null : requestService(stopId)
    },
    async updateDelay(stopId, delay) {
      if (!usesSampleData) {
        return requestService(stopId, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ departure_delay: delay }),
        })
      }
      const record = records.get(stopId)
      if (!record) throw new Error('This sample record is no longer available.')
      const updated = { ...record, departure_delay: delay }
      records.set(stopId, updated)
      return updated
    },
  }
}
