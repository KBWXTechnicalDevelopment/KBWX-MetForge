/**
 * All forecast, hourly, alert, observation, and radar data comes from the
 * National Weather Service public API (api.weather.gov) — the practical,
 * no-key-required NOAA/NWS data source. Open-Meteo's free geocoding endpoint
 * is used ONLY to turn a typed city name into lat/lon; no weather values
 * are ever taken from it.
 *
 * IMPORTANT: api.weather.gov requires a descriptive User-Agent identifying
 * your app and a contact method. Edit USER_AGENT below before shipping.
 */
const USER_AGENT = 'KBWXMetForgeStudio/1.0 (contact: you@example.com)';

const NWS_BASE = 'https://api.weather.gov';
const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';

async function nwsFetch(path) {
  const res = await fetch(path.startsWith('http') ? path : `${NWS_BASE}${path}`, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/geo+json' },
  });
  if (!res.ok) throw new Error(`NWS API error ${res.status} for ${path}`);
  return res.json();
}

/** Turn a free-text place name into { lat, lon, label }. */
async function geocode(query) {
  const url = `${GEOCODE_URL}?name=${encodeURIComponent(query)}&count=1&language=en&format=json`;
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`Geocoding error ${res.status}`);
  const data = await res.json();
  if (!data.results || !data.results.length) throw new Error(`No location found for "${query}"`);
  const r = data.results[0];
  const label = [r.name, r.admin1, r.country_code].filter(Boolean).join(', ');
  return { lat: r.latitude, lon: r.longitude, label };
}

/** Core NWS point metadata: forecast URLs, radar station, county/zone. */
async function getPoint(lat, lon) {
  const latR = Number(lat).toFixed(4);
  const lonR = Number(lon).toFixed(4);
  const data = await nwsFetch(`/points/${latR},${lonR}`);
  const p = data.properties;
  return {
    forecastUrl: p.forecast,
    forecastHourlyUrl: p.forecastHourly,
    stationsUrl: p.observationStations,
    radarStation: p.radarStation,
    city: p.relativeLocation && p.relativeLocation.properties
      ? `${p.relativeLocation.properties.city}, ${p.relativeLocation.properties.state}`
      : null,
    timeZone: p.timeZone,
  };
}

async function getForecast(forecastUrl) {
  const data = await nwsFetch(forecastUrl);
  return data.properties.periods; // 7-day (day/night) periods
}

async function getHourlyForecast(forecastHourlyUrl) {
  const data = await nwsFetch(forecastHourlyUrl);
  return data.properties.periods.slice(0, 12); // next 12 hours
}

async function getActiveAlerts(lat, lon) {
  const latR = Number(lat).toFixed(4);
  const lonR = Number(lon).toFixed(4);
  const data = await nwsFetch(`/alerts/active?point=${latR},${lonR}`);
  return data.features.map((f) => ({
    id: f.id,
    event: f.properties.event,
    headline: f.properties.headline,
    severity: f.properties.severity,
    areaDesc: f.properties.areaDesc,
    effective: f.properties.effective,
    expires: f.properties.expires,
  }));
}

async function getCurrentConditions(stationsUrl) {
  const stations = await nwsFetch(stationsUrl);
  const first = stations.features[0];
  if (!first) return null;
  const stationId = first.properties.stationIdentifier;
  const obs = await nwsFetch(`/stations/${stationId}/observations/latest`);
  const p = obs.properties;
  const cToF = (c) => (c === null || c === undefined ? null : Math.round((c * 9) / 5 + 32));
  return {
    stationId,
    stationName: first.properties.name,
    textDescription: p.textDescription,
    temperatureF: cToF(p.temperature && p.temperature.value),
    dewpointF: cToF(p.dewpoint && p.dewpoint.value),
    windDirection: p.windDirection && p.windDirection.value,
    windSpeedMph: p.windSpeed && p.windSpeed.value != null ? Math.round(p.windSpeed.value * 0.621371) : null,
    relativeHumidity: p.relativeHumidity && p.relativeHumidity.value != null ? Math.round(p.relativeHumidity.value) : null,
    barometricPressure: p.barometricPressure && p.barometricPressure.value,
    timestamp: p.timestamp,
  };
}

/** One-shot: resolve a place name (or accept raw lat/lon) into the full on-air data bundle. */
async function getFullBundle({ query, lat, lon }) {
  let coords, label;
  if (lat != null && lon != null) {
    coords = { lat, lon };
    label = `${lat}, ${lon}`;
  } else {
    const g = await geocode(query);
    coords = { lat: g.lat, lon: g.lon };
    label = g.label;
  }

  const point = await getPoint(coords.lat, coords.lon);
  const [forecast, hourly, alerts, current] = await Promise.all([
    getForecast(point.forecastUrl),
    getHourlyForecast(point.forecastHourlyUrl),
    getActiveAlerts(coords.lat, coords.lon),
    getCurrentConditions(point.stationsUrl).catch(() => null),
  ]);

  return {
    location: { ...coords, label: point.city || label },
    radarStation: point.radarStation,
    current,
    forecast,
    hourly,
    alerts,
    fetchedAt: new Date().toISOString(),
  };
}

module.exports = {
  geocode,
  getPoint,
  getForecast,
  getHourlyForecast,
  getActiveAlerts,
  getCurrentConditions,
  getFullBundle,
  USER_AGENT,
};
