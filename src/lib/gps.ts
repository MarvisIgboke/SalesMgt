export interface GpsCoordinates {
  latitude: number
  longitude: number
}

/** Auto-capture the device's current GPS position via browser Geolocation. */
export function captureGps(): Promise<GpsCoordinates> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || ! navigator.geolocation) {
      reject(new Error('Geolocation is not available on this device.'))
      return
    }

    navigator.geolocation.getCurrentPosition(
      (position) => resolve({
        latitude: Number(position.coords.latitude.toFixed(7)),
        longitude: Number(position.coords.longitude.toFixed(7)),
      }),
      () => reject(new Error('Could not capture GPS location. Enable device location access and try again.')),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 },
    )
  })
}
