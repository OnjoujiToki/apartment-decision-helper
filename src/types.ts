export type CommuteSample = {
  time: string
  departureIso: string
  yourDurationMinutes: number | null
  theirDurationMinutes: number | null
  yourDistanceMiles: number | null
  theirDistanceMiles: number | null
}

export type Apartment = {
  id: string
  name: string
  address: string
  startDate: string
  flooring: '木地板' | '地毯'
  listingUrl: string
  baseRent: number
  utilities: number
  internet: number
  parkingFee: number
  otherFees: number
  totalMonthlyCost: number
  costPerPerson: number
  yourRushHourCommute: number
  theirRushHourCommute: number
  yourBestCaseCommute: number | null
  theirBestCaseCommute: number | null
  parkingSpots: number
  parkingConvenienceScore: number
  bedroomScore: number
  hostingScore: number
  privacyScore: number
  neighborhoodScore: number
  noiseScore: number
  notes: string
  commuteReliabilityNotes: string
  morningCommuteSamples: CommuteSample[]
  eveningCommuteSamples: CommuteSample[]
}

export type CommuteApiSettings = {
  googleMapsApiKey: string
  yourDestination: string
  theirDestination: string
  departureDate: string
  morningTimeSlots: string
  eveningTimeSlots: string
}

export type WeightConfig = {
  yourRushHourCommute: number
  theirRushHourCommute: number
  totalMonthlyCost: number
  parkingDimension: number
  bedroomFairness: number
  hosting: number
  privacyLayout: number
  neighborhood: number
  noiseQuality: number
}

export type FilterConfig = {
  maxCostPerPerson: number
  maxCommute: number
  minBedroomScore: number
  minHostingScore: number
  requiredParkingSpots: number
  minimumTotalScore: number
  underBudgetOnly: boolean
  requireTwoParkingSpots: boolean
  requireCommutesUnderThreshold: boolean
  minimumScoreOnly: boolean
}

export type SortKey =
  | 'weightedScore'
  | 'costPerPerson'
  | 'combinedCommute'
  | 'worstCommute'
  | 'roomPrivacy'

export type SortDirection = 'asc' | 'desc'

export type ScoredDimension =
  | 'yourRushHourCommute'
  | 'theirRushHourCommute'
  | 'totalMonthlyCost'
  | 'parkingDimension'
  | 'bedroomFairness'
  | 'hosting'
  | 'privacyLayout'
  | 'neighborhood'
  | 'noiseQuality'

export type DerivedApartment = {
  apartment: Apartment
  scores: Record<ScoredDimension, number>
  combinedCommute: number
  worstCommute: number
  parkingDimensionScore: number
  weightedRaw: number
  weightedTotal: number
  warnings: string[]
  reasons: string[]
}

export type PersistedState = {
  apartments: Apartment[]
  weights: WeightConfig
  filters: FilterConfig
  sortKey: SortKey
  sortDirection: SortDirection
  commuteApi: CommuteApiSettings
}
