import type {
  Apartment,
  CommuteSample,
  DerivedApartment,
  FilterConfig,
  ScoredDimension,
  SortDirection,
  SortKey,
  WeightConfig,
} from '../types'

export const HOUSEHOLD_SIZE = 2

export const DEFAULT_WEIGHTS: WeightConfig = {
  yourRushHourCommute: 20,
  theirRushHourCommute: 20,
  totalMonthlyCost: 20,
  parkingDimension: 12,
  bedroomFairness: 10,
  hosting: 7,
  privacyLayout: 6,
  neighborhood: 3,
  noiseQuality: 2,
}

export const DEFAULT_FILTERS: FilterConfig = {
  maxCostPerPerson: 2400,
  maxCommute: 45,
  minBedroomScore: 3,
  minHostingScore: 3,
  requiredParkingSpots: 2,
  minimumTotalScore: 60,
  underBudgetOnly: false,
  requireTwoParkingSpots: false,
  requireCommutesUnderThreshold: false,
  minimumScoreOnly: false,
}

export const SORT_LABELS: Record<SortKey, string> = {
  weightedScore: 'Highest weighted score',
  costPerPerson: 'Lowest cost/person',
  combinedCommute: 'Shortest combined commute',
  worstCommute: 'Shortest worst commute',
  roomPrivacy: 'Best room + privacy',
}

const DIMENSION_LABELS: Record<ScoredDimension, string> = {
  yourRushHourCommute: 'your commute',
  theirRushHourCommute: 'their commute',
  totalMonthlyCost: 'monthly cost',
  parkingDimension: 'parking setup',
  bedroomFairness: 'bedroom fairness',
  hosting: 'hosting potential',
  privacyLayout: 'privacy layout',
  neighborhood: 'neighborhood fit',
  noiseQuality: 'building quality',
}

export const EMPTY_APARTMENT = (): Apartment => {
  const apartment: Apartment = {
    id: crypto.randomUUID(),
    name: 'New apartment',
    address: '',
    startDate: '',
    flooring: '木地板',
    listingUrl: '',
    baseRent: 3600,
    utilities: 180,
    internet: 70,
    parkingFee: 100,
    otherFees: 0,
    totalMonthlyCost: 0,
    costPerPerson: 0,
    yourRushHourCommute: 30,
    theirRushHourCommute: 30,
    yourBestCaseCommute: null,
    theirBestCaseCommute: null,
    parkingSpots: 2,
    parkingConvenienceScore: 3,
    bedroomScore: 3,
    hostingScore: 3,
    privacyScore: 3,
    neighborhoodScore: 3,
    noiseScore: 3,
    notes: '',
    commuteReliabilityNotes: '',
    morningCommuteSamples: [],
    eveningCommuteSamples: [],
  }

  return recalculateApartment(apartment)
}

export function recalculateApartment(apartment: Apartment): Apartment {
  const legacySamples = (apartment as Apartment & { commuteSamples?: CommuteSample[] })
    .commuteSamples

  const totalMonthlyCost =
    apartment.baseRent +
    apartment.utilities +
    apartment.internet +
    apartment.parkingFee +
    apartment.otherFees

  return {
    ...apartment,
    startDate: apartment.startDate ?? '',
    flooring: apartment.flooring ?? '木地板',
    listingUrl: apartment.listingUrl ?? '',
    morningCommuteSamples: apartment.morningCommuteSamples ?? legacySamples ?? [],
    eveningCommuteSamples: apartment.eveningCommuteSamples ?? [],
    totalMonthlyCost,
    costPerPerson: roundToNearestDollar(totalMonthlyCost / HOUSEHOLD_SIZE),
  }
}

export function clampScore(value: number) {
  return Math.max(1, Math.min(5, Math.round(value)))
}

export function getCostScore(costPerPerson: number) {
  if (costPerPerson <= 1800) return 5
  if (costPerPerson <= 2000) return 4
  if (costPerPerson <= 2200) return 3
  if (costPerPerson <= 2400) return 2
  return 1
}

export function getCommuteScore(minutes: number) {
  if (minutes <= 20) return 5
  if (minutes <= 30) return 4
  if (minutes <= 40) return 3
  if (minutes <= 50) return 2
  return 1
}

export function getParkingFeeScore(fee: number) {
  if (fee <= 0) return 5
  if (fee <= 75) return 4
  if (fee <= 150) return 3
  if (fee <= 250) return 2
  return 1
}

export function getParkingDimensionScore(apartment: Apartment) {
  const parkingSpotScore =
    apartment.parkingSpots >= 2 ? 5 : apartment.parkingSpots === 1 ? 2 : 1

  const weightedAverage =
    apartment.parkingConvenienceScore * 0.45 +
    getParkingFeeScore(apartment.parkingFee) * 0.2 +
    parkingSpotScore * 0.35

  return Math.max(1, Math.min(5, Number(weightedAverage.toFixed(1))))
}

export function deriveApartment(
  apartment: Apartment,
  weights: WeightConfig,
  filters: FilterConfig,
): DerivedApartment {
  const combinedCommute =
    apartment.yourRushHourCommute + apartment.theirRushHourCommute
  const worstCommute = Math.max(
    apartment.yourRushHourCommute,
    apartment.theirRushHourCommute,
  )
  const parkingDimensionScore = getParkingDimensionScore(apartment)
  const scores: Record<ScoredDimension, number> = {
    yourRushHourCommute: getCommuteScore(apartment.yourRushHourCommute),
    theirRushHourCommute: getCommuteScore(apartment.theirRushHourCommute),
    totalMonthlyCost: getCostScore(apartment.costPerPerson),
    parkingDimension: parkingDimensionScore,
    bedroomFairness: apartment.bedroomScore,
    hosting: apartment.hostingScore,
    privacyLayout: apartment.privacyScore,
    neighborhood: apartment.neighborhoodScore,
    noiseQuality: apartment.noiseScore,
  }

  const weightEntries = Object.entries(weights) as [ScoredDimension, number][]
  const totalWeight = weightEntries.reduce(
    (sum, [, weight]) => sum + weight,
    0,
  )

  const weightedRaw = weightEntries.reduce(
    (sum, [key, weight]) => sum + scores[key] * weight,
    0,
  )

  const weightedTotal = Number(
    (
      (weightEntries.reduce(
        (sum, [key, weight]) => sum + ((scores[key] - 1) / 4) * weight,
        0,
      ) /
        totalWeight) *
      100
    ).toFixed(1),
  )

  const warnings = getWarnings(apartment, filters)
  const reasons = getReasons(apartment, scores, weights)

  return {
    apartment,
    scores,
    combinedCommute,
    worstCommute,
    parkingDimensionScore,
    weightedRaw,
    weightedTotal,
    warnings,
    reasons,
  }
}

export function getWarnings(apartment: Apartment, filters: FilterConfig) {
  const warnings: string[] = []

  if (apartment.costPerPerson > filters.maxCostPerPerson) {
    warnings.push(
      `Over budget by $${apartment.costPerPerson - filters.maxCostPerPerson}/person`,
    )
  }

  if (apartment.parkingSpots < filters.requiredParkingSpots) {
    warnings.push(`Only ${apartment.parkingSpots} parking spot available`)
  }

  const worstCommute = Math.max(
    apartment.yourRushHourCommute,
    apartment.theirRushHourCommute,
  )
  if (worstCommute > filters.maxCommute) {
    warnings.push(`Worst rush-hour commute hits ${worstCommute} min`)
  }

  if (apartment.bedroomScore < filters.minBedroomScore) {
    warnings.push('Bedroom looks tight for regular partner visits')
  }

  if (apartment.hostingScore < filters.minHostingScore) {
    warnings.push('Hosting space feels small for 4-6 people')
  }

  return warnings
}

export function passesFilters(derivedApartment: DerivedApartment, filters: FilterConfig) {
  const { apartment, weightedTotal } = derivedApartment

  if (filters.underBudgetOnly && apartment.costPerPerson > filters.maxCostPerPerson) {
    return false
  }

  if (
    filters.requireTwoParkingSpots &&
    apartment.parkingSpots < filters.requiredParkingSpots
  ) {
    return false
  }

  if (
    filters.requireCommutesUnderThreshold &&
    (apartment.yourRushHourCommute > filters.maxCommute ||
      apartment.theirRushHourCommute > filters.maxCommute)
  ) {
    return false
  }

  if (filters.minimumScoreOnly && weightedTotal < filters.minimumTotalScore) {
    return false
  }

  return true
}

export function sortApartments(
  apartments: DerivedApartment[],
  sortKey: SortKey,
  direction: SortDirection,
) {
  const sorted = [...apartments].sort((left, right) => {
    const leftValue = getSortValue(left, sortKey)
    const rightValue = getSortValue(right, sortKey)

    if (typeof leftValue === 'string' && typeof rightValue === 'string') {
      return leftValue.localeCompare(rightValue)
    }

    return Number(leftValue) - Number(rightValue)
  })

  if (direction === 'desc') {
    sorted.reverse()
  }

  return sorted
}

function getSortValue(apartment: DerivedApartment, sortKey: SortKey) {
  switch (sortKey) {
    case 'weightedScore':
      return apartment.weightedTotal
    case 'costPerPerson':
      return apartment.apartment.costPerPerson
    case 'combinedCommute':
      return apartment.combinedCommute
    case 'worstCommute':
      return apartment.worstCommute
    case 'roomPrivacy':
      return apartment.apartment.bedroomScore + apartment.apartment.privacyScore
    default:
      return apartment.apartment.name
  }
}

function getReasons(
  apartment: Apartment,
  scores: Record<ScoredDimension, number>,
  weights: WeightConfig,
) {
  const rankedReasons = (Object.entries(weights) as [ScoredDimension, number][])
    .map(([key, weight]) => ({
      key,
      value: scores[key] * weight,
      copy: describeReason(key, apartment),
    }))
    .sort((left, right) => right.value - left.value)
    .slice(0, 3)
    .map((entry) => entry.copy)

  return rankedReasons
}

function describeReason(key: ScoredDimension, apartment: Apartment) {
  switch (key) {
    case 'yourRushHourCommute':
      return `Your commute stays at ${apartment.yourRushHourCommute} min`
    case 'theirRushHourCommute':
      return `Their commute stays at ${apartment.theirRushHourCommute} min`
    case 'totalMonthlyCost':
      return `$${apartment.costPerPerson}/person keeps costs in range`
    case 'parkingDimension':
      return `${apartment.parkingSpots} parking spots and a ${apartment.parkingConvenienceScore}/5 convenience score`
    case 'bedroomFairness':
      return `Bedroom fairness is rated ${apartment.bedroomScore}/5`
    case 'hosting':
      return `Hosting scores ${apartment.hostingScore}/5 for 4-6 people`
    case 'privacyLayout':
      return `Privacy and layout score ${apartment.privacyScore}/5`
    case 'neighborhood':
      return `Neighborhood convenience lands at ${apartment.neighborhoodScore}/5`
    case 'noiseQuality':
      return `Noise/building quality holds at ${apartment.noiseScore}/5`
    default:
      return `${DIMENSION_LABELS[key]} is a strength`
  }
}

function roundToNearestDollar(value: number) {
  return Math.round(value)
}

export function formatCurrency(value: number) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value)
}

export function formatMinutes(value: number | null) {
  if (value === null) {
    return 'n/a'
  }

  return `${value} min`
}

export function formatMiles(value: number | null) {
  if (value === null) {
    return 'n/a'
  }

  return `${value.toFixed(1)} mi`
}

export function getRecommendationSummary(apartments: DerivedApartment[]) {
  if (!apartments.length) {
    return 'No apartments match the current filters. Relax a filter or add another option.'
  }

  const best = apartments[0]
  const strongestReason = best.reasons[0] ?? 'It balances the weighted priorities best.'
  const caution =
    best.warnings[0] ?? 'No hard-filter warnings are currently triggered.'

  return `${best.apartment.name} leads on the current weighting because ${strongestReason.toLowerCase()}. Main caution: ${caution.toLowerCase()}.`
}
