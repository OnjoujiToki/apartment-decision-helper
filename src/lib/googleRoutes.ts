import type { CommuteSample } from '../types'

const GOOGLE_ROUTE_MATRIX_URL =
  'https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix'

export async function fetchDirectionalCommuteSamples({
  apiKey,
  apartmentAddress,
  yourDestination,
  theirDestination,
  departureDate,
  timeSlots,
  direction,
}: {
  apiKey: string
  apartmentAddress: string
  yourDestination: string
  theirDestination: string
  departureDate: string
  timeSlots: string[]
  direction: 'fromHome' | 'toHome'
}) {
  const samples = await Promise.all(
    timeSlots.map(async (time): Promise<CommuteSample> => {
      const departureIso = new Date(`${departureDate}T${time}:00`).toISOString()

      const origins =
        direction === 'fromHome'
          ? [{ waypoint: { address: apartmentAddress } }]
          : [
              { waypoint: { address: yourDestination } },
              { waypoint: { address: theirDestination } },
            ]

      const destinations =
        direction === 'fromHome'
          ? [
              { waypoint: { address: yourDestination } },
              { waypoint: { address: theirDestination } },
            ]
          : [{ waypoint: { address: apartmentAddress } }]

      const response = await fetch(GOOGLE_ROUTE_MATRIX_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask':
            'originIndex,destinationIndex,duration,distanceMeters,status,condition',
        },
        body: JSON.stringify({
          origins,
          destinations,
          travelMode: 'DRIVE',
          routingPreference: 'TRAFFIC_AWARE_OPTIMAL',
          departureTime: departureIso,
        }),
      })

      if (!response.ok) {
        const message = await response.text()
        throw new Error(message || 'Failed to fetch commute matrix.')
      }

      const data = (await response.json()) as Array<{
        originIndex: number
        destinationIndex: number
        duration?: string
        distanceMeters?: number
      }>

      const yourResult =
        direction === 'fromHome'
          ? data.find((entry) => entry.destinationIndex === 0)
          : data.find((entry) => entry.originIndex === 0)

      const theirResult =
        direction === 'fromHome'
          ? data.find((entry) => entry.destinationIndex === 1)
          : data.find((entry) => entry.originIndex === 1)

      return {
        time,
        departureIso,
        yourDurationMinutes: durationToMinutes(yourResult?.duration),
        theirDurationMinutes: durationToMinutes(theirResult?.duration),
        yourDistanceMiles: metersToMiles(yourResult?.distanceMeters),
        theirDistanceMiles: metersToMiles(theirResult?.distanceMeters),
      }
    }),
  )

  return samples.sort((left, right) => left.time.localeCompare(right.time))
}

function durationToMinutes(duration?: string) {
  if (!duration) {
    return null
  }

  return Math.round(parseFloat(duration.replace('s', '')) / 60)
}

function metersToMiles(distanceMeters?: number) {
  if (typeof distanceMeters !== 'number') {
    return null
  }

  return distanceMeters / 1609.344
}
