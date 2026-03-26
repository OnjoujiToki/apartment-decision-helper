import {
  startTransition,
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react'
import './App.css'
import { fetchDirectionalCommuteSamples } from './lib/googleRoutes'
import {
  DEFAULT_FILTERS,
  DEFAULT_WEIGHTS,
  EMPTY_APARTMENT,
  SORT_LABELS,
  deriveApartment,
  formatCurrency,
  formatMiles,
  formatMinutes,
  getRecommendationSummary,
  passesFilters,
  recalculateApartment,
  sortApartments,
} from './lib/scoring'
import type {
  Apartment,
  CommuteApiSettings,
  FilterConfig,
  PersistedState,
  SortDirection,
  SortKey,
  WeightConfig,
} from './types'

const STORAGE_KEY = 'apartment-decision-helper/v1'
const ENV_GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim() ?? ''

const SCORE_OPTIONS = [1, 2, 3, 4, 5]

const WEIGHT_FIELDS: {
  key: keyof WeightConfig
  label: string
}[] = [
  { key: 'yourRushHourCommute', label: 'My commute to Stripe Oyster Point' },
  { key: 'theirRushHourCommute', label: 'Their commute to Google Sunnyvale' },
  { key: 'totalMonthlyCost', label: 'Total monthly cost' },
  { key: 'parkingDimension', label: 'Parking convenience + fee' },
  { key: 'bedroomFairness', label: 'Bedroom fairness / big room' },
  { key: 'hosting', label: 'Hosting 4-6 people' },
  { key: 'privacyLayout', label: 'Privacy / layout' },
  { key: 'neighborhood', label: 'Neighborhood convenience' },
  { key: 'noiseQuality', label: 'Noise / building quality' },
]

function getTomorrowLocalDate() {
  const date = new Date()
  date.setDate(date.getDate() + 1)
  return date.toLocaleDateString('en-CA')
}

function getDefaultCommuteApiSettings(): CommuteApiSettings {
  return {
    googleMapsApiKey: '',
    yourDestination: 'Stripe Oyster Point, South San Francisco, CA',
    theirDestination: 'Google Sunnyvale, Sunnyvale, CA',
    departureDate: getTomorrowLocalDate(),
    morningTimeSlots: '07:00,08:00,09:00,10:00,11:00,12:00',
    eveningTimeSlots: '15:00,16:00,17:00,18:00,19:00,20:00',
  }
}

function loadInitialState(): PersistedState {
  if (typeof window === 'undefined') {
    return {
      apartments: [],
      weights: DEFAULT_WEIGHTS,
      filters: DEFAULT_FILTERS,
      sortKey: 'weightedScore',
      sortDirection: 'desc',
      commuteApi: getDefaultCommuteApiSettings(),
    }
  }

  const stored = window.localStorage.getItem(STORAGE_KEY)
  if (!stored) {
    return {
      apartments: [],
      weights: DEFAULT_WEIGHTS,
      filters: DEFAULT_FILTERS,
      sortKey: 'weightedScore',
      sortDirection: 'desc',
      commuteApi: getDefaultCommuteApiSettings(),
    }
  }

  try {
    const parsed = JSON.parse(stored) as Partial<PersistedState>

    return {
      apartments:
        parsed.apartments?.map((apartment) => recalculateApartment(apartment)) ??
        [],
      weights: { ...DEFAULT_WEIGHTS, ...parsed.weights },
      filters: { ...DEFAULT_FILTERS, ...parsed.filters },
      sortKey: parsed.sortKey ?? 'weightedScore',
      sortDirection: parsed.sortDirection ?? 'desc',
      commuteApi: {
        ...getDefaultCommuteApiSettings(),
        ...parsed.commuteApi,
      },
    }
  } catch {
    return {
      apartments: [],
      weights: DEFAULT_WEIGHTS,
      filters: DEFAULT_FILTERS,
      sortKey: 'weightedScore',
      sortDirection: 'desc',
      commuteApi: getDefaultCommuteApiSettings(),
    }
  }
}

function App() {
  const [initialState] = useState(loadInitialState)
  const [apartments, setApartments] = useState<Apartment[]>(initialState.apartments)
  const [weights, setWeights] = useState<WeightConfig>(initialState.weights)
  const [filters, setFilters] = useState<FilterConfig>(initialState.filters)
  const [sortKey, setSortKey] = useState<SortKey>(initialState.sortKey)
  const [sortDirection, setSortDirection] = useState<SortDirection>(
    initialState.sortDirection,
  )
  const [commuteApi, setCommuteApi] = useState<CommuteApiSettings>(
    initialState.commuteApi,
  )
  const [selectedApartmentId, setSelectedApartmentId] = useState<string>(
    initialState.apartments[0]?.id ?? '',
  )
  const [compareIds, setCompareIds] = useState<string[]>([])
  const [detailsCollapsed, setDetailsCollapsed] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [importStatus, setImportStatus] = useState('')
  const [commuteStatus, setCommuteStatus] = useState('')
  const [commuteLoadingId, setCommuteLoadingId] = useState('')
  const [showCommuteGraphs, setShowCommuteGraphs] = useState(false)
  const importInputRef = useRef<HTMLInputElement | null>(null)

  const deferredApartments = useDeferredValue(apartments)

  const persistSnapshot = useEffectEvent((nextState: PersistedState) => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState))
  })

  useEffect(() => {
    persistSnapshot({
      apartments,
      weights,
      filters,
      sortKey,
      sortDirection,
      commuteApi,
    })
  }, [apartments, weights, filters, sortKey, sortDirection, commuteApi])

  const apartmentMetrics = deferredApartments.map((apartment) =>
    deriveApartment(apartment, weights, filters),
  )
  const filteredApartments = apartmentMetrics.filter((apartment) =>
    passesFilters(apartment, filters),
  )
  const sortedApartments = sortApartments(filteredApartments, sortKey, sortDirection)
  const selectedApartment =
    apartments.find((apartment) => apartment.id === selectedApartmentId) ?? apartments[0]
  const comparedApartments = apartmentMetrics.filter((apartment) =>
    compareIds.includes(apartment.apartment.id),
  )
  const bestOverall = sortedApartments[0]
  const bestBudget = [...filteredApartments].sort(
    (left, right) => left.apartment.costPerPerson - right.apartment.costPerPerson,
  )[0]
  const bestCommute = [...filteredApartments].sort(
    (left, right) => left.combinedCommute - right.combinedCommute,
  )[0]
  const bestHosting = [...filteredApartments].sort((left, right) => {
    return (
      right.apartment.hostingScore + right.apartment.privacyScore -
      (left.apartment.hostingScore + left.apartment.privacyScore)
    )
  })[0]
  const showInspectorColumn = !detailsCollapsed || showSettings
  const yourCommuteLabel = 'My commute to Stripe Oyster Point'
  const theirCommuteLabel = 'Their commute to Google Sunnyvale'
  const effectiveGoogleMapsApiKey =
    commuteApi.googleMapsApiKey.trim() || ENV_GOOGLE_MAPS_API_KEY

  function upsertApartment(nextApartment: Apartment) {
    const recalculated = recalculateApartment(nextApartment)
    setApartments((current) =>
      current.map((apartment) =>
        apartment.id === recalculated.id ? recalculated : apartment,
      ),
    )
  }

  function handleApartmentChange<K extends keyof Apartment>(
    key: K,
    value: Apartment[K],
  ) {
    if (!selectedApartment) {
      return
    }

    upsertApartment({
      ...selectedApartment,
      [key]: value,
    })
  }

  function handleQuickScoreChange(
    apartmentId: string,
    key:
      | 'parkingConvenienceScore'
      | 'bedroomScore'
      | 'hostingScore'
      | 'privacyScore',
    value: number,
  ) {
    setApartments((current) =>
      current.map((apartment) =>
        apartment.id === apartmentId
          ? recalculateApartment({
              ...apartment,
              [key]: value,
            })
          : apartment,
      ),
    )
  }

  function handleQuickCommuteChange(
    apartmentId: string,
    key: 'yourRushHourCommute' | 'theirRushHourCommute',
    value: number,
  ) {
    setApartments((current) =>
      current.map((apartment) =>
        apartment.id === apartmentId
          ? recalculateApartment({
              ...apartment,
              [key]: Math.max(0, value),
            })
          : apartment,
      ),
    )
  }

  function handleAddApartment() {
    const nextApartment = EMPTY_APARTMENT()
    setApartments((current) => [nextApartment, ...current])
    setSelectedApartmentId(nextApartment.id)
  }

  function handleDeleteApartment(apartmentId: string) {
    const remaining = apartments.filter((apartment) => apartment.id !== apartmentId)
    setApartments(remaining)
    setCompareIds((current) => current.filter((id) => id !== apartmentId))
    if (selectedApartmentId === apartmentId) {
      setSelectedApartmentId(remaining[0]?.id ?? '')
    }
  }

  function toggleCompare(apartmentId: string) {
    setCompareIds((current) => {
      if (current.includes(apartmentId)) {
        return current.filter((id) => id !== apartmentId)
      }

      if (current.length === 2) {
        return [current[1], apartmentId]
      }

      return [...current, apartmentId]
    })
  }

  function handleRowDoubleClick(apartmentId: string) {
    setSelectedApartmentId(apartmentId)
    setDetailsCollapsed(false)
  }

  function handleWeightChange(key: keyof WeightConfig, value: number) {
    setWeights((current) => ({
      ...current,
      [key]: value,
    }))
  }

  function handleFilterChange<K extends keyof FilterConfig>(
    key: K,
    value: FilterConfig[K],
  ) {
    setFilters((current) => ({
      ...current,
      [key]: value,
    }))
  }

  function handleCommuteApiChange<K extends keyof CommuteApiSettings>(
    key: K,
    value: CommuteApiSettings[K],
  ) {
    setCommuteApi((current) => ({
      ...current,
      [key]: value,
    }))
  }

  function handleExport() {
    const blob = new Blob(
      [
        JSON.stringify(
          {
            apartments,
            weights,
            filters,
            commuteApi: {
              ...commuteApi,
              googleMapsApiKey: '',
            },
          },
          null,
          2,
        ),
      ],
      { type: 'application/json' },
    )
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'apartment-decision-helper.json'
    link.click()
    URL.revokeObjectURL(url)
  }

  async function handleImport(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) {
      return
    }

    try {
      const text = await file.text()
      const parsed = JSON.parse(text) as
        | PersistedState
        | {
            apartments: Apartment[]
            weights?: WeightConfig
            filters?: FilterConfig
            commuteApi?: CommuteApiSettings
          }
        | Apartment[]
      const nextApartments = Array.isArray(parsed)
        ? parsed
        : parsed.apartments
      if (!nextApartments?.length) {
        throw new Error('No apartment records found in file.')
      }

      startTransition(() => {
        setApartments(nextApartments.map((apartment) => recalculateApartment(apartment)))
        if (!Array.isArray(parsed)) {
          if (parsed.weights) {
            setWeights({ ...DEFAULT_WEIGHTS, ...parsed.weights })
          }
          if (parsed.filters) {
            setFilters({ ...DEFAULT_FILTERS, ...parsed.filters })
          }
          if (parsed.commuteApi) {
            setCommuteApi({
              ...getDefaultCommuteApiSettings(),
              ...parsed.commuteApi,
            })
          }
        }
        setSelectedApartmentId(nextApartments[0].id)
        setCompareIds([])
        setImportStatus(`Imported ${nextApartments.length} apartment options.`)
      })
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to import the file.'
      setImportStatus(message)
    } finally {
      event.target.value = ''
    }
  }

  async function handleFetchCommuteSamples() {
    if (!selectedApartment) {
      return
    }

    if (!selectedApartment.address.trim()) {
      setCommuteStatus('Add an apartment address before fetching commute times.')
      return
    }

    if (!effectiveGoogleMapsApiKey) {
      setCommuteStatus(
        'Set VITE_GOOGLE_MAPS_API_KEY in .env.local or enter an override key in settings.',
      )
      return
    }

    const morningTimeSlots = commuteApi.morningTimeSlots
      .split(',')
      .map((slot) => slot.trim())
      .filter(Boolean)
    const eveningTimeSlots = commuteApi.eveningTimeSlots
      .split(',')
      .map((slot) => slot.trim())
      .filter(Boolean)

    if (!morningTimeSlots.length || !eveningTimeSlots.length) {
      setCommuteStatus(
        'Add morning slots like 07:00-12:00 and evening slots like 15:00-20:00.',
      )
      return
    }

    try {
      setCommuteLoadingId(selectedApartment.id)
      setCommuteStatus('Fetching morning and evening commute windows...')

      const [morningSamples, eveningSamples] = await Promise.all([
        fetchDirectionalCommuteSamples({
          apiKey: effectiveGoogleMapsApiKey,
          apartmentAddress: selectedApartment.address,
          yourDestination: commuteApi.yourDestination,
          theirDestination: commuteApi.theirDestination,
          departureDate: commuteApi.departureDate,
          timeSlots: morningTimeSlots,
          direction: 'fromHome',
        }),
        fetchDirectionalCommuteSamples({
          apiKey: effectiveGoogleMapsApiKey,
          apartmentAddress: selectedApartment.address,
          yourDestination: commuteApi.yourDestination,
          theirDestination: commuteApi.theirDestination,
          departureDate: commuteApi.departureDate,
          timeSlots: eveningTimeSlots,
          direction: 'toHome',
        }),
      ])

      const rushHourMorningSample =
        morningSamples.find((sample) => sample.time === '08:00') ?? morningSamples[0]
      const bestYour = morningSamples
        .map((sample) => sample.yourDurationMinutes)
        .filter((value): value is number => value !== null)
        .sort((left, right) => left - right)[0]
      const bestTheir = morningSamples
        .map((sample) => sample.theirDurationMinutes)
        .filter((value): value is number => value !== null)
        .sort((left, right) => left - right)[0]

      upsertApartment({
        ...selectedApartment,
        yourRushHourCommute:
          rushHourMorningSample?.yourDurationMinutes ??
          selectedApartment.yourRushHourCommute,
        theirRushHourCommute:
          rushHourMorningSample?.theirDurationMinutes ??
          selectedApartment.theirRushHourCommute,
        yourBestCaseCommute: bestYour ?? selectedApartment.yourBestCaseCommute,
        theirBestCaseCommute: bestTheir ?? selectedApartment.theirBestCaseCommute,
        morningCommuteSamples: morningSamples,
        eveningCommuteSamples: eveningSamples,
      })

      setCommuteStatus(
        `Fetched ${morningSamples.length} morning slots and ${eveningSamples.length} evening slots. 8:00 AM is used for the summary commute when available.`,
      )
    } catch (error) {
      setCommuteStatus(
        error instanceof Error ? error.message : 'Unable to fetch commute matrix.',
      )
    } finally {
      setCommuteLoadingId('')
    }
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="eyebrow">Apartment Decision Helper</div>
        <div className="header-grid">
          <div className="header-copy">
            <h1>Choose the best fit faster.</h1>
            <p>
              Compare 2-5 realistic options with shared costs, commute tradeoffs,
              weighted priorities, and hard-filter warnings in one place.
            </p>
          </div>
          <div className="header-actions">
            <button className="button button-primary" onClick={handleAddApartment}>
              Add apartment
            </button>
            <button className="button" onClick={() => setShowSettings((current) => !current)}>
              {showSettings ? 'Hide settings' : 'Open settings'}
            </button>
            <button className="button" onClick={handleExport}>
              Export JSON
            </button>
            <button
              className="button"
              onClick={() => importInputRef.current?.click()}
            >
              Import JSON
            </button>
            <input
              ref={importInputRef}
              className="hidden-input"
              type="file"
              accept="application/json"
              onChange={handleImport}
            />
          </div>
        </div>
        <div className="status-bar">
          <span>{filteredApartments.length} options visible</span>
          <span>{apartmentMetrics.filter((apartment) => apartment.warnings.length).length} with warnings</span>
          <span>{bestOverall ? `${bestOverall.apartment.name} currently leads` : 'Add an apartment to start'}</span>
        </div>
        {importStatus ? <p className="import-status">{importStatus}</p> : null}
      </header>

      <section className="control-strip">
        <div className="control-block">
          <label>
            Sort by
            <select
              value={sortKey}
              onChange={(event) => setSortKey(event.target.value as SortKey)}
            >
              {Object.entries(SORT_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <button
            className="button"
            onClick={() =>
              setSortDirection((current) => (current === 'desc' ? 'asc' : 'desc'))
            }
          >
            {sortDirection === 'desc' ? 'Descending' : 'Ascending'}
          </button>
        </div>
        <div className="control-block toggles">
          <label className="toggle">
            <input
              type="checkbox"
              checked={filters.underBudgetOnly}
              onChange={(event) =>
                handleFilterChange('underBudgetOnly', event.target.checked)
              }
            />
            Under budget only
          </label>
          <label className="toggle">
            <input
              type="checkbox"
              checked={filters.requireTwoParkingSpots}
              onChange={(event) =>
                handleFilterChange('requireTwoParkingSpots', event.target.checked)
              }
            />
            Need 2 parking spots
          </label>
          <label className="toggle">
            <input
              type="checkbox"
              checked={filters.requireCommutesUnderThreshold}
              onChange={(event) =>
                handleFilterChange(
                  'requireCommutesUnderThreshold',
                  event.target.checked,
                )
              }
            />
            Both commutes under threshold
          </label>
          <label className="toggle">
            <input
              type="checkbox"
              checked={filters.minimumScoreOnly}
              onChange={(event) =>
                handleFilterChange('minimumScoreOnly', event.target.checked)
              }
            />
            Above minimum total score
          </label>
        </div>
      </section>

      {detailsCollapsed && selectedApartment ? (
        <section
          className="collapsed-detail-strip"
          onDoubleClick={() => setDetailsCollapsed(false)}
        >
          <div className="collapsed-summary">
            <strong>{selectedApartment.name || 'Unnamed apartment'}</strong>
            <span>Detail editor folded. Expand to edit fields.</span>
          </div>
          <button className="button" onClick={() => setDetailsCollapsed(false)}>
            Expand details
          </button>
        </section>
      ) : null}

      <main className={`workspace ${showInspectorColumn ? '' : 'workspace-full'}`}>
        <section className="table-panel">
          <div className="panel-heading">
            <div>
              <h2>Comparison table</h2>
              <p>
                Click any row to edit details. Parking, bedroom, hosting, and privacy
                scores can be nudged inline for fast discussion.
              </p>
            </div>
            <div className="table-legend">
              <span className="legend-chip">Weighted score</span>
              <span className="legend-chip warning">Hard filter warning</span>
              <span className="legend-chip compare">Compare</span>
            </div>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Name</th>
                  <th>Cost/person</th>
                  <th>Stripe commute</th>
                  <th>Google commute</th>
                  <th>Combined</th>
                  <th>Parking</th>
                  <th>Bedroom</th>
                  <th>Hosting</th>
                  <th>Privacy</th>
                  <th>Weighted</th>
                  <th>Warnings</th>
                  <th>Compare</th>
                </tr>
              </thead>
              <tbody>
                {sortedApartments.map((entry, index) => (
                  <tr
                    key={entry.apartment.id}
                    className={entry.apartment.id === selectedApartmentId ? 'selected-row' : ''}
                    onClick={() => setSelectedApartmentId(entry.apartment.id)}
                    onDoubleClick={() => handleRowDoubleClick(entry.apartment.id)}
                  >
                    <td>{index + 1}</td>
                    <td>
                      <div className="name-cell">
                        <strong>{entry.apartment.name}</strong>
                        {entry.apartment.listingUrl ? (
                          <a
                            className="listing-link"
                            href={entry.apartment.listingUrl}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(event) => event.stopPropagation()}
                          >
                            Open listing
                          </a>
                        ) : null}
                      </div>
                    </td>
                    <td>{formatCurrency(entry.apartment.costPerPerson)}</td>
                    <td onClick={(event) => event.stopPropagation()}>
                      <InlineEditableMinutes
                        label={yourCommuteLabel}
                        value={entry.apartment.yourRushHourCommute}
                        onCommit={(value) =>
                          handleQuickCommuteChange(
                            entry.apartment.id,
                            'yourRushHourCommute',
                            value,
                          )
                        }
                      />
                    </td>
                    <td onClick={(event) => event.stopPropagation()}>
                      <InlineEditableMinutes
                        label={theirCommuteLabel}
                        value={entry.apartment.theirRushHourCommute}
                        onCommit={(value) =>
                          handleQuickCommuteChange(
                            entry.apartment.id,
                            'theirRushHourCommute',
                            value,
                          )
                        }
                      />
                    </td>
                    <td>{formatMinutes(entry.combinedCommute)}</td>
                    <td onClick={(event) => event.stopPropagation()}>
                      <InlineScoreSelect
                        label="Parking convenience"
                        value={entry.apartment.parkingConvenienceScore}
                        onChange={(value) =>
                          handleQuickScoreChange(
                            entry.apartment.id,
                            'parkingConvenienceScore',
                            value,
                          )
                        }
                      />
                    </td>
                    <td onClick={(event) => event.stopPropagation()}>
                      <InlineScoreSelect
                        label="Bedroom score"
                        value={entry.apartment.bedroomScore}
                        onChange={(value) =>
                          handleQuickScoreChange(entry.apartment.id, 'bedroomScore', value)
                        }
                      />
                    </td>
                    <td onClick={(event) => event.stopPropagation()}>
                      <InlineScoreSelect
                        label="Hosting score"
                        value={entry.apartment.hostingScore}
                        onChange={(value) =>
                          handleQuickScoreChange(entry.apartment.id, 'hostingScore', value)
                        }
                      />
                    </td>
                    <td onClick={(event) => event.stopPropagation()}>
                      <InlineScoreSelect
                        label="Privacy score"
                        value={entry.apartment.privacyScore}
                        onChange={(value) =>
                          handleQuickScoreChange(entry.apartment.id, 'privacyScore', value)
                        }
                      />
                    </td>
                    <td>
                      <div className="score-pill">{entry.weightedTotal}</div>
                    </td>
                    <td>
                      <div className="warning-list">
                        {entry.warnings.length ? (
                          entry.warnings.map((warning) => (
                            <span key={warning} className="warning-badge">
                              {warning}
                            </span>
                          ))
                        ) : (
                          <span className="ok-badge">Clear</span>
                        )}
                      </div>
                    </td>
                    <td onClick={(event) => event.stopPropagation()}>
                      <button
                        className={`compare-toggle ${
                          compareIds.includes(entry.apartment.id) ? 'active' : ''
                        }`}
                        onClick={() => toggleCompare(entry.apartment.id)}
                      >
                        {compareIds.includes(entry.apartment.id) ? 'Selected' : 'Compare'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {showInspectorColumn ? (
          <aside className="inspector">
            {!detailsCollapsed ? (
              <section className="inspector-panel">
                <div className="panel-heading sticky">
                  <div>
                    <h2>Apartment details</h2>
                    <p>Use the form to edit the selected option.</p>
                  </div>
                  <div className="panel-actions">
                    <button
                      className="button"
                      onClick={() => setDetailsCollapsed((current) => !current)}
                    >
                      Collapse
                    </button>
                    {selectedApartment ? (
                      <button
                        className="button danger"
                        onClick={() => handleDeleteApartment(selectedApartment.id)}
                      >
                        Delete
                      </button>
                    ) : null}
                  </div>
                </div>

                {selectedApartment ? (
                  <div className="form-grid">
                    <label>
                      Apartment name
                      <input
                        value={selectedApartment.name}
                        onChange={(event) =>
                          handleApartmentChange('name', event.target.value)
                        }
                      />
                    </label>
                    <label>
                      Address
                      <input
                        value={selectedApartment.address}
                        onChange={(event) =>
                          handleApartmentChange('address', event.target.value)
                        }
                      />
                    </label>
                    <label>
                      Optional start date
                      <input
                        type="date"
                        value={selectedApartment.startDate}
                        onChange={(event) =>
                          handleApartmentChange('startDate', event.target.value)
                        }
                      />
                    </label>
                    <label>
                      Flooring
                      <select
                        value={selectedApartment.flooring}
                        onChange={(event) =>
                          handleApartmentChange('flooring', event.target.value as '木地板' | '地毯')
                        }
                      >
                        <option value="木地板">木地板</option>
                        <option value="地毯">地毯</option>
                      </select>
                    </label>
                    <label>
                      Listing URL
                      <input
                        type="url"
                        placeholder="https://www.zillow.com/..."
                        value={selectedApartment.listingUrl}
                        onChange={(event) =>
                          handleApartmentChange('listingUrl', event.target.value)
                        }
                      />
                    </label>

                    <SectionLabel title="Costs" />
                    <NumberField
                      label="Base rent"
                      value={selectedApartment.baseRent}
                      onChange={(value) => handleApartmentChange('baseRent', value)}
                    />
                    <NumberField
                      label="Utilities"
                      value={selectedApartment.utilities}
                      onChange={(value) => handleApartmentChange('utilities', value)}
                    />
                    <NumberField
                      label="Internet"
                      value={selectedApartment.internet}
                      onChange={(value) => handleApartmentChange('internet', value)}
                    />
                    <NumberField
                      label="Parking fee"
                      value={selectedApartment.parkingFee}
                      onChange={(value) => handleApartmentChange('parkingFee', value)}
                    />
                    <NumberField
                      label="Other fees"
                      value={selectedApartment.otherFees}
                      onChange={(value) => handleApartmentChange('otherFees', value)}
                    />

                    <div className="computed-note">
                      <span>Total monthly cost</span>
                      <strong>{formatCurrency(selectedApartment.totalMonthlyCost)}</strong>
                    </div>
                    <div className="computed-note">
                      <span>Cost per person</span>
                      <strong>{formatCurrency(selectedApartment.costPerPerson)}</strong>
                    </div>

                    <SectionLabel title="Commute" />
                    <NumberField
                      label={yourCommuteLabel}
                      value={selectedApartment.yourRushHourCommute}
                      onChange={(value) =>
                        handleApartmentChange('yourRushHourCommute', value)
                      }
                    />
                    <NumberField
                      label={theirCommuteLabel}
                      value={selectedApartment.theirRushHourCommute}
                      onChange={(value) =>
                        handleApartmentChange('theirRushHourCommute', value)
                      }
                    />
                    <OptionalNumberField
                      label="Your best-case commute"
                      value={selectedApartment.yourBestCaseCommute}
                      onChange={(value) => handleApartmentChange('yourBestCaseCommute', value)}
                    />
                    <OptionalNumberField
                      label="Their best-case commute"
                      value={selectedApartment.theirBestCaseCommute}
                      onChange={(value) =>
                        handleApartmentChange('theirBestCaseCommute', value)
                      }
                    />
                    <div className="full-width commute-actions">
                      <button
                        className="button"
                        onClick={handleFetchCommuteSamples}
                        disabled={commuteLoadingId === selectedApartment.id}
                      >
                        {commuteLoadingId === selectedApartment.id
                          ? 'Fetching commute windows...'
                          : 'Fetch 7am-12pm and 3pm-8pm commute'}
                      </button>
                      <p className="helper-copy">
                        Uses the apartment address as home. Morning results are
                        apartment to work from 7am-12pm. Evening results are work back
                        to apartment from 3pm-8pm. The 8:00 AM morning sample is used
                        for the summary commute when available.
                      </p>
                      {commuteStatus ? (
                        <p className="helper-copy status-copy">{commuteStatus}</p>
                      ) : null}
                      <button
                        className="button"
                        type="button"
                        disabled={
                          !selectedApartment.morningCommuteSamples.length &&
                          !selectedApartment.eveningCommuteSamples.length
                        }
                        onClick={() => setShowCommuteGraphs((current) => !current)}
                      >
                        {showCommuteGraphs ? 'Hide commute graphs' : 'Generate commute graphs'}
                      </button>
                    </div>
                    <label className="full-width">
                      Commute reliability notes
                      <textarea
                        rows={3}
                        value={selectedApartment.commuteReliabilityNotes}
                        onChange={(event) =>
                          handleApartmentChange(
                            'commuteReliabilityNotes',
                            event.target.value,
                          )
                        }
                      />
                    </label>
                    {selectedApartment.morningCommuteSamples.length ? (
                      <div className="full-width commute-samples">
                        <div className="section-label">
                          Morning commute from home to work
                        </div>
                        <p className="helper-copy">
                          Every hour from 7:00 AM to 12:00 PM.
                        </p>
                        <div className="sample-grid">
                          <div className="sample-header">Time</div>
                          <div className="sample-header">Stripe Oyster Point</div>
                          <div className="sample-header">Google Sunnyvale</div>
                          {selectedApartment.morningCommuteSamples.map((sample) => (
                            <CommuteSampleRow
                              key={sample.departureIso}
                              time={sample.time}
                              yourLabel={`${formatMinutes(sample.yourDurationMinutes)} · ${formatMiles(sample.yourDistanceMiles)}`}
                              theirLabel={`${formatMinutes(sample.theirDurationMinutes)} · ${formatMiles(sample.theirDistanceMiles)}`}
                            />
                          ))}
                        </div>
                      </div>
                    ) : null}
                    {selectedApartment.eveningCommuteSamples.length ? (
                      <div className="full-width commute-samples">
                        <div className="section-label">
                          Afternoon/evening commute from work to home
                        </div>
                        <p className="helper-copy">
                          Every hour from 3:00 PM to 8:00 PM.
                        </p>
                        <div className="sample-grid">
                          <div className="sample-header">Time</div>
                          <div className="sample-header">Stripe Oyster Point</div>
                          <div className="sample-header">Google Sunnyvale</div>
                          {selectedApartment.eveningCommuteSamples.map((sample) => (
                            <CommuteSampleRow
                              key={sample.departureIso}
                              time={sample.time}
                              yourLabel={`${formatMinutes(sample.yourDurationMinutes)} · ${formatMiles(sample.yourDistanceMiles)}`}
                              theirLabel={`${formatMinutes(sample.theirDurationMinutes)} · ${formatMiles(sample.theirDistanceMiles)}`}
                            />
                          ))}
                        </div>
                      </div>
                    ) : null}
                    {showCommuteGraphs &&
                    (selectedApartment.morningCommuteSamples.length ||
                      selectedApartment.eveningCommuteSamples.length) ? (
                      <div className="full-width commute-graphs">
                        {selectedApartment.morningCommuteSamples.length ? (
                          <CommuteLineChart
                            title="Morning commute graph"
                            subtitle="Home to work, every hour from 7:00 AM to 12:00 PM"
                            samples={selectedApartment.morningCommuteSamples}
                          />
                        ) : null}
                        {selectedApartment.eveningCommuteSamples.length ? (
                          <CommuteLineChart
                            title="Afternoon/evening commute graph"
                            subtitle="Work to home, every hour from 3:00 PM to 8:00 PM"
                            samples={selectedApartment.eveningCommuteSamples}
                          />
                        ) : null}
                      </div>
                    ) : null}

                    <SectionLabel title="Qualitative scores" />
                    <NumberField
                      label="Parking spots"
                      value={selectedApartment.parkingSpots}
                      onChange={(value) => handleApartmentChange('parkingSpots', value)}
                    />
                    <ScoreField
                      label="Parking convenience"
                      value={selectedApartment.parkingConvenienceScore}
                      onChange={(value) =>
                        handleApartmentChange('parkingConvenienceScore', value)
                      }
                    />
                    <ScoreField
                      label="Big bedroom suitability"
                      value={selectedApartment.bedroomScore}
                      onChange={(value) => handleApartmentChange('bedroomScore', value)}
                    />
                    <ScoreField
                      label="Hosting 4-6 people"
                      value={selectedApartment.hostingScore}
                      onChange={(value) => handleApartmentChange('hostingScore', value)}
                    />
                    <ScoreField
                      label="Privacy / layout"
                      value={selectedApartment.privacyScore}
                      onChange={(value) => handleApartmentChange('privacyScore', value)}
                    />
                    <ScoreField
                      label="Neighborhood convenience"
                      value={selectedApartment.neighborhoodScore}
                      onChange={(value) => handleApartmentChange('neighborhoodScore', value)}
                    />
                    <ScoreField
                      label="Noise / building quality"
                      value={selectedApartment.noiseScore}
                      onChange={(value) => handleApartmentChange('noiseScore', value)}
                    />
                    <label className="full-width">
                      Notes
                      <textarea
                        rows={4}
                        value={selectedApartment.notes}
                        onChange={(event) => handleApartmentChange('notes', event.target.value)}
                      />
                    </label>
                  </div>
                ) : (
                  <p>No apartment selected.</p>
                )}
              </section>
            ) : null}

            {showSettings ? (
              <section className="inspector-panel settings-panel">
                <div className="panel-heading">
                  <div>
                    <h2>Weights and hard filters</h2>
                    <p>Tune the weighted score and the red-flag thresholds.</p>
                  </div>
                </div>

                <div className="settings-grid">
                  {WEIGHT_FIELDS.map((field) => (
                    <label key={field.key}>
                      {field.label}
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={weights[field.key]}
                        onChange={(event) =>
                          handleWeightChange(field.key, Number(event.target.value) || 0)
                        }
                      />
                    </label>
                  ))}

                  <SectionLabel title="Warning thresholds" />
                  <NumberField
                    label="Max cost per person"
                    value={filters.maxCostPerPerson}
                    onChange={(value) => handleFilterChange('maxCostPerPerson', value)}
                  />
                  <NumberField
                    label="Max single commute"
                    value={filters.maxCommute}
                    onChange={(value) => handleFilterChange('maxCommute', value)}
                  />
                  <NumberField
                    label="Required parking spots"
                    value={filters.requiredParkingSpots}
                    onChange={(value) =>
                      handleFilterChange('requiredParkingSpots', value)
                    }
                  />
                  <NumberField
                    label="Min bedroom score"
                    value={filters.minBedroomScore}
                    onChange={(value) => handleFilterChange('minBedroomScore', value)}
                  />
                  <NumberField
                    label="Min hosting score"
                    value={filters.minHostingScore}
                    onChange={(value) => handleFilterChange('minHostingScore', value)}
                  />
                  <NumberField
                    label="Min total score"
                    value={filters.minimumTotalScore}
                    onChange={(value) => handleFilterChange('minimumTotalScore', value)}
                  />

                  <SectionLabel title="Commute API" />
                  <label className="full-width">
                    Google Maps API key override
                    <input
                      type="password"
                      placeholder={
                        ENV_GOOGLE_MAPS_API_KEY
                          ? 'Using VITE_GOOGLE_MAPS_API_KEY from .env.local'
                          : 'AIza...'
                      }
                      value={commuteApi.googleMapsApiKey}
                      onChange={(event) =>
                        handleCommuteApiChange('googleMapsApiKey', event.target.value)
                      }
                    />
                  </label>
                  <div className="full-width helper-copy">
                    Global key source: use `.env.local` with
                    ` VITE_GOOGLE_MAPS_API_KEY=... `. Leave this field empty to use
                    that global key.
                  </div>
                  <label>
                    My destination
                    <input
                      value={commuteApi.yourDestination}
                      onChange={(event) =>
                        handleCommuteApiChange('yourDestination', event.target.value)
                      }
                    />
                  </label>
                  <label>
                    Their destination
                    <input
                      value={commuteApi.theirDestination}
                      onChange={(event) =>
                        handleCommuteApiChange('theirDestination', event.target.value)
                      }
                    />
                  </label>
                  <label>
                    Departure date
                    <input
                      type="date"
                      value={commuteApi.departureDate}
                      onChange={(event) =>
                        handleCommuteApiChange('departureDate', event.target.value)
                      }
                    />
                  </label>
                  <label>
                    Morning slots
                    <input
                      placeholder="07:00,08:00,09:00,10:00,11:00,12:00"
                      value={commuteApi.morningTimeSlots}
                      onChange={(event) =>
                        handleCommuteApiChange('morningTimeSlots', event.target.value)
                      }
                    />
                  </label>
                  <label>
                    Evening slots
                    <input
                      placeholder="15:00,16:00,17:00,18:00,19:00,20:00"
                      value={commuteApi.eveningTimeSlots}
                      onChange={(event) =>
                        handleCommuteApiChange('eveningTimeSlots', event.target.value)
                      }
                    />
                  </label>
                </div>
              </section>
            ) : null}
          </aside>
        ) : null}
      </main>

      <section className="summary-strip">
        <div className="summary-card">
          <span className="summary-label">Best overall</span>
          <h3>{bestOverall?.apartment.name ?? 'No match'}</h3>
          <p>{bestOverall?.reasons.join(' · ') ?? 'Add apartments to rank them.'}</p>
          {bestOverall?.warnings[0] ? (
            <span className="warning-badge">{bestOverall.warnings[0]}</span>
          ) : (
            <span className="ok-badge">No hard-filter flags</span>
          )}
        </div>
        <div className="summary-card">
          <span className="summary-label">Best budget</span>
          <h3>{bestBudget?.apartment.name ?? 'No match'}</h3>
          <p>
            {bestBudget
              ? `${formatCurrency(bestBudget.apartment.costPerPerson)} per person with a ${bestBudget.weightedTotal} weighted score.`
              : 'No apartments pass the current filters.'}
          </p>
        </div>
        <div className="summary-card">
          <span className="summary-label">Best commute balance</span>
          <h3>{bestCommute?.apartment.name ?? 'No match'}</h3>
          <p>
            {bestCommute
              ? `${formatMinutes(bestCommute.combinedCommute)} combined, ${formatMinutes(bestCommute.worstCommute)} worst case.`
              : 'No apartments pass the current filters.'}
          </p>
        </div>
        <div className="summary-card">
          <span className="summary-label">Best hosting layout</span>
          <h3>{bestHosting?.apartment.name ?? 'No match'}</h3>
          <p>
            {bestHosting
              ? `Hosting ${bestHosting.apartment.hostingScore}/5 and privacy ${bestHosting.apartment.privacyScore}/5.`
              : 'No apartments pass the current filters.'}
          </p>
        </div>
      </section>

      <section className="recommendation-panel">
        <div className="panel-heading">
          <div>
            <h2>Recommendation summary</h2>
            <p>Use the weighted score as a shortcut, not a replacement for judgment.</p>
          </div>
        </div>
        <p className="recommendation-copy">
          {getRecommendationSummary(sortedApartments)}
        </p>
      </section>

      <section className="compare-panel">
        <div className="panel-heading">
          <div>
            <h2>Tradeoff comparison</h2>
            <p>Select up to two apartments from the table to compare side by side.</p>
          </div>
        </div>

        {comparedApartments.length === 2 ? (
          <div className="compare-grid">
            {comparedApartments.map((entry) => (
              <div key={entry.apartment.id} className="compare-column">
                <span className="summary-label">{entry.apartment.name}</span>
                <h3>{formatCurrency(entry.apartment.costPerPerson)} / person</h3>
                <ul>
                  <li>Stripe Oyster Point: {formatMinutes(entry.apartment.yourRushHourCommute)}</li>
                  <li>Google Sunnyvale: {formatMinutes(entry.apartment.theirRushHourCommute)}</li>
                  <li>Worst commute: {formatMinutes(entry.worstCommute)}</li>
                  <li>Parking setup: {entry.parkingDimensionScore}/5 composite</li>
                  <li>Weighted total: {entry.weightedTotal}</li>
                </ul>
                <p>{entry.reasons.join(' · ')}</p>
                <div className="warning-list compact">
                  {entry.warnings.length ? (
                    entry.warnings.map((warning) => (
                      <span key={warning} className="warning-badge">
                        {warning}
                      </span>
                    ))
                  ) : (
                    <span className="ok-badge">No warning flags</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="compare-empty">
            {comparedApartments.length === 1
              ? 'Select one more apartment to open the side-by-side comparison.'
              : 'No apartments selected for compare mode yet.'}
          </p>
        )}
      </section>
    </div>
  )
}

export default App

function InlineScoreSelect({
  label,
  value,
  onChange,
}: {
  label: string
  value: number
  onChange: (value: number) => void
}) {
  return (
    <select
      aria-label={label}
      className="inline-score"
      value={value}
      onChange={(event) => onChange(Number(event.target.value))}
    >
      {SCORE_OPTIONS.map((score) => (
        <option key={score} value={score}>
          {score}
        </option>
      ))}
    </select>
  )
}

function InlineEditableMinutes({
  label,
  value,
  onCommit,
}: {
  label: string
  value: number
  onCommit: (value: number) => void
}) {
  const [isEditing, setIsEditing] = useState(false)
  const [draftValue, setDraftValue] = useState(String(value))
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    setDraftValue(String(value))
  }, [value])

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [isEditing])

  function commit() {
    const nextValue = Number(draftValue)
    if (!Number.isNaN(nextValue)) {
      onCommit(nextValue)
    }
    setIsEditing(false)
  }

  function cancel() {
    setDraftValue(String(value))
    setIsEditing(false)
  }

  if (isEditing) {
    return (
      <input
        ref={inputRef}
        aria-label={label}
        className="inline-minute-input"
        type="number"
        min={0}
        value={draftValue}
        onChange={(event) => setDraftValue(event.target.value)}
        onBlur={commit}
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            commit()
          }

          if (event.key === 'Escape') {
            cancel()
          }
        }}
      />
    )
  }

  return (
    <button
      type="button"
      className="inline-minute"
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => {
        event.stopPropagation()
        setIsEditing(true)
      }}
    >
      {value} min
    </button>
  )
}

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string
  value: number
  onChange: (value: number) => void
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        value={value}
        onChange={(event) => onChange(Number(event.target.value) || 0)}
      />
    </label>
  )
}

function OptionalNumberField({
  label,
  value,
  onChange,
}: {
  label: string
  value: number | null
  onChange: (value: number | null) => void
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        value={value ?? ''}
        placeholder="Optional"
        onChange={(event) =>
          onChange(event.target.value ? Number(event.target.value) : null)
        }
      />
    </label>
  )
}

function ScoreField({
  label,
  value,
  onChange,
}: {
  label: string
  value: number
  onChange: (value: number) => void
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(event) => onChange(Number(event.target.value))}>
        {SCORE_OPTIONS.map((score) => (
          <option key={score} value={score}>
            {score} / 5
          </option>
        ))}
      </select>
    </label>
  )
}

function SectionLabel({ title }: { title: string }) {
  return <div className="section-label">{title}</div>
}

function CommuteSampleRow({
  time,
  yourLabel,
  theirLabel,
}: {
  time: string
  yourLabel: string
  theirLabel: string
}) {
  return (
    <>
      <div className="sample-cell time-cell">{time}</div>
      <div className="sample-cell">{yourLabel}</div>
      <div className="sample-cell">{theirLabel}</div>
    </>
  )
}

function CommuteLineChart({
  title,
  subtitle,
  samples,
}: {
  title: string
  subtitle: string
  samples: Array<{
    time: string
    yourDurationMinutes: number | null
    theirDurationMinutes: number | null
  }>
}) {
  const width = 520
  const height = 220
  const padding = { top: 20, right: 20, bottom: 42, left: 44 }

  const values = samples.flatMap((sample) =>
    [sample.yourDurationMinutes, sample.theirDurationMinutes].filter(
      (value): value is number => value !== null,
    ),
  )

  if (!values.length) {
    return null
  }

  const minValue = Math.min(...values)
  const maxValue = Math.max(...values)
  const domainMin = Math.max(0, Math.floor((minValue - 5) / 5) * 5)
  const domainMax = Math.ceil((maxValue + 5) / 5) * 5
  const domainSpan = Math.max(1, domainMax - domainMin)
  const chartWidth = width - padding.left - padding.right
  const chartHeight = height - padding.top - padding.bottom

  const xForIndex = (index: number) =>
    padding.left +
    (samples.length === 1 ? chartWidth / 2 : (index / (samples.length - 1)) * chartWidth)

  const yForValue = (value: number) =>
    padding.top + ((domainMax - value) / domainSpan) * chartHeight

  const yourPoints = samples
    .map((sample, index) =>
      sample.yourDurationMinutes === null
        ? null
        : `${xForIndex(index)},${yForValue(sample.yourDurationMinutes)}`,
    )
    .filter((point): point is string => point !== null)
    .join(' ')

  const theirPoints = samples
    .map((sample, index) =>
      sample.theirDurationMinutes === null
        ? null
        : `${xForIndex(index)},${yForValue(sample.theirDurationMinutes)}`,
    )
    .filter((point): point is string => point !== null)
    .join(' ')

  const tickValues = Array.from({ length: 5 }, (_, index) =>
    Math.round(domainMin + (domainSpan / 4) * index),
  )

  return (
    <div className="commute-chart">
      <div className="commute-chart-header">
        <strong>{title}</strong>
        <span>{subtitle}</span>
      </div>
      <svg
        className="commute-chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={title}
      >
        {tickValues.map((tick) => {
          const y = yForValue(tick)
          return (
            <g key={tick}>
              <line
                x1={padding.left}
                x2={width - padding.right}
                y1={y}
                y2={y}
                className="chart-grid-line"
              />
              <text x={padding.left - 10} y={y + 4} className="chart-axis-label">
                {tick}
              </text>
            </g>
          )
        })}

        {samples.map((sample, index) => (
          <text
            key={sample.time}
            x={xForIndex(index)}
            y={height - 14}
            textAnchor="middle"
            className="chart-axis-label"
          >
            {sample.time}
          </text>
        ))}

        {yourPoints ? <polyline points={yourPoints} className="chart-line chart-line-your" /> : null}
        {theirPoints ? <polyline points={theirPoints} className="chart-line chart-line-their" /> : null}

        {samples.map((sample, index) => {
          const x = xForIndex(index)
          return (
            <g key={`${sample.time}-dots`}>
              {sample.yourDurationMinutes !== null ? (
                <circle
                  cx={x}
                  cy={yForValue(sample.yourDurationMinutes)}
                  r={4}
                  className="chart-dot chart-dot-your"
                />
              ) : null}
              {sample.theirDurationMinutes !== null ? (
                <circle
                  cx={x}
                  cy={yForValue(sample.theirDurationMinutes)}
                  r={4}
                  className="chart-dot chart-dot-their"
                />
              ) : null}
            </g>
          )
        })}
      </svg>
      <div className="chart-legend">
        <span className="chart-legend-item">
          <span className="chart-swatch chart-swatch-your"></span>
          Stripe Oyster Point
        </span>
        <span className="chart-legend-item">
          <span className="chart-swatch chart-swatch-their"></span>
          Google Sunnyvale
        </span>
      </div>
    </div>
  )
}
