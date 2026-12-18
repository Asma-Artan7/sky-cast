/* ==========================================================
   SkyCast – Weather Information System (Vanilla JavaScript)
   Data: Open-Meteo Forecast, Geocoding & Air-Quality APIs
   ========================================================== */
'use strict';

/* ---------- 1. Constants & configuration ---------- */
const API = {
  geocode:  'https://geocoding-api.open-meteo.com/v1/search',
  forecast: 'https://api.open-meteo.com/v1/forecast',
  air:      'https://air-quality-api.open-meteo.com/v1/air-quality',
  reverse:  'https://api.bigdatacloud.net/data/reverse-geocode-client', // free, key-less reverse geocoding
};

const STORAGE = {
  favorites: 'skycast_favorites',
  recents:   'skycast_recents',
  unit:      'skycast_unit',
  theme:     'skycast_theme',
  last:      'skycast_last_place',
};

const DEFAULT_PLACE = { name: 'Hargeisa', country: 'Somaliland', lat:  9.56, lon:  44.06 };
const MAX_RECENTS = 6;
const MAX_FAVORITES = 12;

/* WMO weather code → label + Font Awesome icons (day / night) + background mood */
const WEATHER_CODES = {
  0:  { label: 'Clear sky',          day: 'fa-sun',            night: 'fa-moon',           mood: 'clear' },
  1:  { label: 'Mainly clear',       day: 'fa-sun',            night: 'fa-moon',           mood: 'clear' },
  2:  { label: 'Partly cloudy',      day: 'fa-cloud-sun',      night: 'fa-cloud-moon',     mood: 'cloudy' },
  3:  { label: 'Overcast',           day: 'fa-cloud',          night: 'fa-cloud',          mood: 'cloudy' },
  45: { label: 'Fog',                day: 'fa-smog',           night: 'fa-smog',           mood: 'fog' },
  48: { label: 'Rime fog',           day: 'fa-smog',           night: 'fa-smog',           mood: 'fog' },
  51: { label: 'Light drizzle',      day: 'fa-cloud-sun-rain', night: 'fa-cloud-moon-rain',mood: 'rain' },
  53: { label: 'Drizzle',            day: 'fa-cloud-rain',     night: 'fa-cloud-rain',     mood: 'rain' },
  55: { label: 'Dense drizzle',      day: 'fa-cloud-rain',     night: 'fa-cloud-rain',     mood: 'rain' },
  56: { label: 'Freezing drizzle',   day: 'fa-cloud-rain',     night: 'fa-cloud-rain',     mood: 'rain' },
  57: { label: 'Freezing drizzle',   day: 'fa-cloud-rain',     night: 'fa-cloud-rain',     mood: 'rain' },
  61: { label: 'Light rain',         day: 'fa-cloud-sun-rain', night: 'fa-cloud-moon-rain',mood: 'rain' },
  63: { label: 'Rain',               day: 'fa-cloud-showers-heavy', night: 'fa-cloud-showers-heavy', mood: 'rain' },
  65: { label: 'Heavy rain',         day: 'fa-cloud-showers-heavy', night: 'fa-cloud-showers-heavy', mood: 'rain' },
  66: { label: 'Freezing rain',      day: 'fa-cloud-rain',     night: 'fa-cloud-rain',     mood: 'rain' },
  67: { label: 'Freezing rain',      day: 'fa-cloud-rain',     night: 'fa-cloud-rain',     mood: 'rain' },
  71: { label: 'Light snow',         day: 'fa-snowflake',      night: 'fa-snowflake',      mood: 'snow' },
  73: { label: 'Snow',               day: 'fa-snowflake',      night: 'fa-snowflake',      mood: 'snow' },
  75: { label: 'Heavy snow',         day: 'fa-snowflake',      night: 'fa-snowflake',      mood: 'snow' },
  77: { label: 'Snow grains',        day: 'fa-snowflake',      night: 'fa-snowflake',      mood: 'snow' },
  80: { label: 'Rain showers',       day: 'fa-cloud-sun-rain', night: 'fa-cloud-moon-rain',mood: 'rain' },
  81: { label: 'Rain showers',       day: 'fa-cloud-showers-heavy', night: 'fa-cloud-showers-heavy', mood: 'rain' },
  82: { label: 'Violent showers',    day: 'fa-cloud-showers-heavy', night: 'fa-cloud-showers-heavy', mood: 'rain' },
  85: { label: 'Snow showers',       day: 'fa-snowflake',      night: 'fa-snowflake',      mood: 'snow' },
  86: { label: 'Heavy snow showers', day: 'fa-snowflake',      night: 'fa-snowflake',      mood: 'snow' },
  95: { label: 'Thunderstorm',       day: 'fa-bolt',           night: 'fa-bolt',           mood: 'storm' },
  96: { label: 'Thunderstorm, hail', day: 'fa-cloud-bolt',     night: 'fa-cloud-bolt',     mood: 'storm' },
  99: { label: 'Severe thunderstorm',day: 'fa-cloud-bolt',     night: 'fa-cloud-bolt',     mood: 'storm' },
};

/* ---------- 2. State ---------- */
const state = {
  unit: 'C',
  theme: 'dark',
  favorites: [],
  recents: [],
  place: null,      // { name, country, lat, lon }
  weather: null,    // raw Open-Meteo forecast response
  aqi: null,        // US AQI value
  clockTimer: null,
};

/* ---------- 3. Helpers ---------- */
const $ = (id) => document.getElementById(id);

/** Safe localStorage read/write (works even if storage is blocked). */
const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); }
    catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
  },
};

const debounce = (fn, ms = 350) => {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
};

/** Convert a Celsius value to the active unit and round it. */
const toUnit = (c) => Math.round(state.unit === 'F' ? c * 9 / 5 + 32 : c);

const placeKey = (p) => `${p.name}|${p.country}|${p.lat.toFixed(2)}|${p.lon.toFixed(2)}`;
const samePlace = (a, b) => a && b && placeKey(a) === placeKey(b);

function getCodeInfo(code, isDay = true) {
  const info = WEATHER_CODES[code] || WEATHER_CODES[0];
  return { label: info.label, icon: isDay ? info.day : info.night, mood: info.mood };
}

/** Fetch JSON with friendly error handling. */
async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json();
}

/** Toast notifications. type: error | success | info */
function toast(message, type = 'info') {
  const icons = { error: 'fa-circle-exclamation', success: 'fa-circle-check', info: 'fa-circle-info' };
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<i class="fa-solid ${icons[type]}"></i><span></span>`;
  el.querySelector('span').textContent = message;
  $('toasts').appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    el.addEventListener('animationend', () => el.remove(), { once: true });
  }, 3600);
}

const showLoader = (on) => { $('loader').hidden = !on; };

/** Format "2026-12-14T08:00" style strings (location-local) to a display value. */
function fmtClock(iso, withMinutes = true) {
  const d = new Date(iso + 'Z'); // treat as UTC so no machine timezone shift
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: withMinutes ? '2-digit' : undefined, timeZone: 'UTC' });
}

/* ---------- 4. Theme & unit ---------- */
function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.dataset.theme = theme;
  $('themeBtn').innerHTML = `<i class="fa-solid ${theme === 'dark' ? 'fa-moon' : 'fa-sun'}"></i>`;
  store.set(STORAGE.theme, theme);
}

function applyUnit(unit, rerender = true) {
  state.unit = unit;
  const toggle = $('unitToggle');
  toggle.dataset.active = unit;
  toggle.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.unit === unit));
  store.set(STORAGE.unit, unit);
  if (rerender && state.weather) render();
}

/* ---------- 5. API calls ---------- */
/** Search cities by name using the Open-Meteo Geocoding API. */
async function searchCities(query, count = 5) {
  const url = `${API.geocode}?name=${encodeURIComponent(query)}&count=${count}&language=en&format=json`;
  const data = await getJSON(url);
  return (data.results || []).map((r) => ({
    name: r.name,
    country: r.country || r.admin1 || '',
    admin: r.admin1 || '',
    lat: r.latitude,
    lon: r.longitude,
  }));
}

/** Fetch forecast (always metric – conversion happens client-side so the toggle is instant). */
async function fetchForecast({ lat, lon }) {
  const params = new URLSearchParams({
    latitude: lat,
    longitude: lon,
    timezone: 'auto',
    forecast_days: 7,
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m,wind_direction_10m,surface_pressure',
    hourly: 'temperature_2m,weather_code,precipitation_probability,is_day,visibility,uv_index',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max,precipitation_sum,wind_speed_10m_max',
  });
  return getJSON(`${API.forecast}?${params}`);
}

/** Air quality is optional – never block the dashboard if it fails. */
async function fetchAirQuality({ lat, lon }) {
  try {
    const data = await getJSON(`${API.air}?latitude=${lat}&longitude=${lon}&current=us_aqi`);
    return data.current?.us_aqi ?? null;
  } catch { return null; }
}

/** Name the coordinates returned by the browser's geolocation. */
async function reverseGeocode(lat, lon) {
  try {
    const d = await getJSON(`${API.reverse}?latitude=${lat}&longitude=${lon}&localityLanguage=en`);
    return {
      name: d.city || d.locality || d.principalSubdivision || 'My location',
      country: d.countryName || '',
    };
  } catch { return { name: 'My location', country: '' }; }
}

/* ---------- 6. Loading a place ---------- */
async function loadPlace(place, { addToRecents = true } = {}) {
  showLoader(true);
  try {
    const [weather, aqi] = await Promise.all([fetchForecast(place), fetchAirQuality(place)]);
    state.place = place;
    state.weather = weather;
    state.aqi = aqi;
    store.set(STORAGE.last, place);
    if (addToRecents) addRecent(place);
    render();
    $('app').classList.remove('loaded');
    void $('app').offsetWidth;            // restart entrance animation
    $('app').classList.add('loaded');
  } catch (err) {
    console.error(err);
    toast('Could not load weather. Check your connection and try again.', 'error');
  } finally {
    showLoader(false);
  }
}

/** Handle a typed search (Enter / button). */
async function handleSearch(query) {
  query = query.trim();
  if (!query) { toast('Type a city name to search.', 'info'); return; }
  showLoader(true);
  try {
    const results = await searchCities(query, 1);
    if (!results.length) {
      showLoader(false);
      toast(`City "${query}" not found. Check the spelling and try again.`, 'error');
      return;
    }
    hideSuggestions();
    $('searchInput').value = '';
    await loadPlace(results[0]);
  } catch (err) {
    console.error(err);
    showLoader(false);
    toast('Search failed. Check your connection and try again.', 'error');
  }
}

/** Use the device location. */
function useCurrentLocation() {
  if (!('geolocation' in navigator)) { toast('Your browser does not support location.', 'error'); return; }
  showLoader(true);
  navigator.geolocation.getCurrentPosition(
    async ({ coords }) => {
      const { latitude: lat, longitude: lon } = coords;
      const info = await reverseGeocode(lat, lon);
      await loadPlace({ ...info, lat, lon });
      toast('Showing weather for your location.', 'success');
    },
    (err) => {
      showLoader(false);
      const msg = err.code === 1 ? 'Location permission denied. Allow it in your browser settings.' : 'Could not get your location.';
      toast(msg, 'error');
    },
    { enableHighAccuracy: false, timeout: 10000 }
  );
}

/* ---------- 7. Favorites & recents ---------- */
function addRecent(place) {
  state.recents = [place, ...state.recents.filter((p) => !samePlace(p, place))].slice(0, MAX_RECENTS);
  store.set(STORAGE.recents, state.recents);
  renderLists();
}

function toggleFavorite() {
  if (!state.place) return;
  const exists = state.favorites.some((p) => samePlace(p, state.place));
  if (exists) {
    state.favorites = state.favorites.filter((p) => !samePlace(p, state.place));
    toast(`${state.place.name} removed from favorites.`, 'info');
  } else {
    if (state.favorites.length >= MAX_FAVORITES) { toast(`You can save up to ${MAX_FAVORITES} favorites.`, 'error'); return; }
    state.favorites.unshift(state.place);
    toast(`${state.place.name} added to favorites.`, 'success');
  }
  store.set(STORAGE.favorites, state.favorites);
  renderLists();
  updateFavButton();
}

function updateFavButton() {
  const isFav = state.place && state.favorites.some((p) => samePlace(p, state.place));
  const btn = $('favBtn');
  btn.classList.toggle('active', !!isFav);
  btn.innerHTML = `<i class="${isFav ? 'fa-solid' : 'fa-regular'} fa-star"></i>`;
  btn.title = isFav ? 'Remove from favorites' : 'Add to favorites';
}

function renderLists() {
  buildChips($('favList'), state.favorites, 'No favorites yet. Tap the star on a city to save it.', true);
  buildChips($('recentList'), state.recents, 'Your searches will show up here.', false);
}

function buildChips(container, list, emptyText, removable) {
  container.innerHTML = '';
  if (!list.length) {
    container.innerHTML = `<li class="empty">${emptyText}</li>`;
    return;
  }
  list.forEach((place) => {
    const li = document.createElement('li');
    li.className = 'chip' + (removable ? '' : ' plain');
    li.tabIndex = 0;
    li.innerHTML = `<span></span>${removable ? '<button class="x" aria-label="Remove"><i class="fa-solid fa-xmark"></i></button>' : ''}`;
    li.querySelector('span').textContent = place.name;
    li.addEventListener('click', () => loadPlace(place));
    li.addEventListener('keydown', (e) => { if (e.key === 'Enter') loadPlace(place); });
    if (removable) {
      li.querySelector('.x').addEventListener('click', (e) => {
        e.stopPropagation();
        state.favorites = state.favorites.filter((p) => !samePlace(p, place));
        store.set(STORAGE.favorites, state.favorites);
        renderLists();
        updateFavButton();
      });
    }
    container.appendChild(li);
  });
}

/* ---------- 8. Search suggestions ---------- */
let suggestionItems = [];
let suggestionIndex = -1;

function hideSuggestions() {
  const ul = $('suggestions');
  ul.hidden = true;
  ul.innerHTML = '';
  suggestionItems = [];
  suggestionIndex = -1;
}

const fetchSuggestions = debounce(async (query) => {
  if (query.trim().length < 2) { hideSuggestions(); return; }
  try {
    const results = await searchCities(query.trim(), 5);
    const ul = $('suggestions');
    ul.innerHTML = '';
    suggestionItems = results;
    suggestionIndex = -1;
    if (!results.length) { ul.hidden = true; return; }
    results.forEach((place) => {
      const li = document.createElement('li');
      li.innerHTML = '<i class="fa-solid fa-location-dot"></i><span></span><small></small>';
      li.querySelector('span').textContent = place.name;
      li.querySelector('small').textContent = [place.admin, place.country].filter(Boolean).join(', ');
      li.addEventListener('click', () => { hideSuggestions(); $('searchInput').value = ''; loadPlace(place); });
      ul.appendChild(li);
    });
    ul.hidden = false;
  } catch { hideSuggestions(); }
}, 350);

function moveSuggestion(step) {
  const items = $('suggestions').querySelectorAll('li');
  if (!items.length) return;
  suggestionIndex = (suggestionIndex + step + items.length) % items.length;
  items.forEach((li, i) => li.classList.toggle('focus', i === suggestionIndex));
}

/* ---------- 9. Rendering ---------- */
/** Index of the hourly entry that matches the current local hour. */
function currentHourIndex(w) {
  const now = w.current.time.slice(0, 13); // "YYYY-MM-DDTHH"
  const idx = w.hourly.time.findIndex((t) => t.startsWith(now));
  return idx === -1 ? 0 : idx;
}

function render() {
  const w = state.weather;
  if (!w) return;
  const cur = w.current;
  const isDay = cur.is_day === 1;
  const info = getCodeInfo(cur.weather_code, isDay);
  const hi = currentHourIndex(w);

  /* Dynamic background mood */
  document.documentElement.dataset.weather = info.mood === 'clear' ? (isDay ? 'clear-day' : 'clear-night') : info.mood;

  /* Main dashboard */
  $('cityName').textContent = state.place.name;
  $('countryName').querySelector('span').textContent = state.place.country || 'Current location';
  $('temp').textContent = toUnit(cur.temperature_2m);
  $('tempUnit').textContent = `°${state.unit}`;
  $('condition').textContent = info.label;
  $('hi').textContent = toUnit(w.daily.temperature_2m_max[0]);
  $('lo').textContent = toUnit(w.daily.temperature_2m_min[0]);
  const heroIcon = $('heroIcon');
  heroIcon.innerHTML = `<i class="fa-solid ${info.icon}"></i>`;
  heroIcon.classList.toggle('cool', ['rain', 'snow', 'fog', 'cloudy', 'storm'].includes(info.mood) || !isDay);

  /* Weather info widgets */
  const feels = toUnit(cur.apparent_temperature);
  $('feels').textContent = feels;
  const diff = Math.round(cur.apparent_temperature - cur.temperature_2m);
  $('feelsSub').textContent = diff > 1 ? 'Feels warmer than actual' : diff < -1 ? 'Feels cooler than actual' : 'Similar to actual temperature';

  $('humidity').textContent = cur.relative_humidity_2m;
  $('humidityBar').style.width = `${cur.relative_humidity_2m}%`;
  $('humiditySub').textContent = cur.relative_humidity_2m > 70 ? 'Humid' : cur.relative_humidity_2m < 30 ? 'Dry' : 'Comfortable';

  const mph = state.unit === 'F';
  $('wind').textContent = Math.round(mph ? cur.wind_speed_10m * 0.621371 : cur.wind_speed_10m);
  $('windUnit').textContent = mph ? 'mph' : 'km/h';
  $('windDir').textContent = compass(cur.wind_direction_10m);
  $('windArrow').style.transform = `rotate(${cur.wind_direction_10m + 135}deg)`; // arrow icon points NE by default

  const rainChance = w.hourly.precipitation_probability[hi] ?? 0;
  $('rain').textContent = rainChance;
  const mm = w.daily.precipitation_sum[0] ?? 0;
  $('rainAmt').textContent = mph ? `${(mm / 25.4).toFixed(2)} in` : `${mm.toFixed(1)} mm`;

  const uv = w.hourly.uv_index[hi] ?? w.daily.uv_index_max[0] ?? 0;
  $('uv').textContent = uv.toFixed(1);
  $('uvMarker').style.left = `${Math.min(uv / 11, 1) * 100}%`;
  $('uvSub').textContent = uvLabel(uv);

  const visM = w.hourly.visibility[hi] ?? 10000;
  $('visibility').textContent = mph ? (visM / 1609.34).toFixed(1) : (visM / 1000).toFixed(1);
  $('visUnit').textContent = mph ? 'mi' : 'km';
  $('visSub').textContent = visM >= 10000 ? 'Perfectly clear' : visM >= 4000 ? 'Good visibility' : visM >= 1000 ? 'Reduced visibility' : 'Poor visibility';

  renderAqi();
  renderSun(w);
  renderHourly(w, hi);
  renderDaily(w);
  updateFavButton();
  startClock(w.utc_offset_seconds);
}

function compass(deg) {
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return `${dirs[Math.round(deg / 22.5) % 16]} · ${Math.round(deg)}°`;
}

function uvLabel(uv) {
  if (uv < 3) return 'Low – no protection needed';
  if (uv < 6) return 'Moderate – wear sunscreen';
  if (uv < 8) return 'High – cover up';
  if (uv < 11) return 'Very high – limit sun time';
  return 'Extreme – stay indoors';
}

function renderAqi() {
  const pill = $('aqiPill');
  pill.className = 'pill';
  if (state.aqi == null) { $('aqi').textContent = '--'; pill.textContent = 'Unavailable'; return; }
  const v = Math.round(state.aqi);
  $('aqi').textContent = v;
  const levels = [
    [50, 'Good', 'good'], [100, 'Moderate', 'moderate'], [150, 'Unhealthy for some', 'warn'],
    [200, 'Unhealthy', 'bad'], [300, 'Very unhealthy', 'bad'], [Infinity, 'Hazardous', 'bad'],
  ];
  const [, label, cls] = levels.find(([max]) => v <= max);
  pill.textContent = label;
  pill.classList.add(cls);
}

/** Sunrise / sunset widget with a moving sun along an arc. */
function renderSun(w) {
  const rise = w.daily.sunrise[0], set = w.daily.sunset[0];
  $('sunrise').textContent = fmtClock(rise);
  $('sunset').textContent = fmtClock(set);

  const t = (s) => new Date(s + 'Z').getTime();
  const progress = Math.min(Math.max((t(w.current.time) - t(rise)) / (t(set) - t(rise)), 0), 1);

  const arcLength = 283;
  $('arcFg').style.strokeDashoffset = arcLength * (1 - progress);
  const angle = Math.PI * (1 - progress);          // π → 0 across the arc
  const x = 50 + 45 * Math.cos(angle);             // percentages inside the svg box
  const y = 95 - 90 * Math.sin(angle);
  const dot = $('sunDot');
  dot.style.left = `${x}%`;
  dot.style.top = `${y}%`;
  dot.innerHTML = `<i class="fa-solid ${w.current.is_day ? 'fa-sun' : 'fa-moon'}"></i>`;
}

function renderHourly(w, startIdx) {
  const wrap = $('hourly');
  wrap.innerHTML = '';
  for (let i = startIdx; i < startIdx + 24 && i < w.hourly.time.length; i++) {
    const info = getCodeInfo(w.hourly.weather_code[i], w.hourly.is_day[i] === 1);
    const el = document.createElement('div');
    el.className = 'hour' + (i === startIdx ? ' now' : '');
    el.innerHTML = `
      <small>${i === startIdx ? 'Now' : fmtClock(w.hourly.time[i], false)}</small>
      <i class="fa-solid ${info.icon}"></i>
      <b>${toUnit(w.hourly.temperature_2m[i])}°</b>
      <small><i class="fa-solid fa-droplet" style="font-size:.65rem"></i> ${w.hourly.precipitation_probability[i] ?? 0}%</small>`;
    wrap.appendChild(el);
  }
  wrap.scrollLeft = 0;
}

function renderDaily(w) {
  const list = $('daily');
  list.innerHTML = '';
  const allMin = Math.min(...w.daily.temperature_2m_min);
  const allMax = Math.max(...w.daily.temperature_2m_max);
  const span = allMax - allMin || 1;

  w.daily.time.forEach((day, i) => {
    const info = getCodeInfo(w.daily.weather_code[i], true);
    const min = w.daily.temperature_2m_min[i], max = w.daily.temperature_2m_max[i];
    const left = ((min - allMin) / span) * 100;
    const width = ((max - min) / span) * 100;
    const name = i === 0 ? 'Today' : new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
    const rain = w.daily.precipitation_probability_max[i] ?? 0;

    const li = document.createElement('li');
    li.tabIndex = 0;
    li.innerHTML = `
      <span class="d-name">${name}</span>
      <i class="fa-solid ${info.icon} d-icon"></i>
      <span class="d-text">${info.label}${rain > 0 ? `<small class="d-rain"><i class="fa-solid fa-droplet"></i> ${rain}%</small>` : ''}</span>
      <span class="d-range">
        <span>${toUnit(min)}°</span>
        <span class="range-bar"><span style="left:${left}%;width:${Math.max(width, 8)}%"></span></span>
        <b>${toUnit(max)}°</b>
      </span>`;
    li.addEventListener('click', () => openDayModal(i));
    li.addEventListener('keydown', (e) => { if (e.key === 'Enter') openDayModal(i); });
    list.appendChild(li);
  });
}

/* ---------- 10. Live date & time at the selected location ---------- */
function startClock(offsetSeconds) {
  clearInterval(state.clockTimer);
  const tick = () => {
    const local = new Date(Date.now() + offsetSeconds * 1000); // shift, then read as UTC
    $('dateText').textContent = local.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    $('timeText').textContent = local.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'UTC' });
  };
  tick();
  state.clockTimer = setInterval(tick, 1000);
}

/* ---------- 11. Day detail modal ---------- */
function openDayModal(i) {
  const d = state.weather.daily;
  const info = getCodeInfo(d.weather_code[i], true);
  const mph = state.unit === 'F';
  const date = new Date(d.time[i] + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const wind = Math.round(mph ? d.wind_speed_10m_max[i] * 0.621371 : d.wind_speed_10m_max[i]);
  const rainSum = d.precipitation_sum[i] ?? 0;

  $('modalBody').innerHTML = `
    <div class="m-head">
      <i class="fa-solid ${info.icon}"></i>
      <h3 id="modalTitle">${date}</h3>
      <p>${info.label} in ${state.place.name}</p>
    </div>
    <div class="m-grid">
      <div>High<b>${toUnit(d.temperature_2m_max[i])}°${state.unit}</b></div>
      <div>Low<b>${toUnit(d.temperature_2m_min[i])}°${state.unit}</b></div>
      <div>Chance of rain<b>${d.precipitation_probability_max[i] ?? 0}%</b></div>
      <div>Rainfall<b>${mph ? (rainSum / 25.4).toFixed(2) + ' in' : rainSum.toFixed(1) + ' mm'}</b></div>
      <div>Max wind<b>${wind} ${mph ? 'mph' : 'km/h'}</b></div>
      <div>UV index<b>${(d.uv_index_max[i] ?? 0).toFixed(1)}</b></div>
      <div>Sunrise<b>${fmtClock(d.sunrise[i])}</b></div>
      <div>Sunset<b>${fmtClock(d.sunset[i])}</b></div>
    </div>`;
  $('modal').hidden = false;
  $('modalClose').focus();
}

const closeModal = () => { $('modal').hidden = true; };

/* ---------- 12. Event wiring ---------- */
function bindEvents() {
  $('searchBtn').addEventListener('click', () => handleSearch($('searchInput').value));

  $('searchInput').addEventListener('input', (e) => fetchSuggestions(e.target.value));
  $('searchInput').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); moveSuggestion(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveSuggestion(-1); }
    else if (e.key === 'Escape') hideSuggestions();
    else if (e.key === 'Enter') {
      e.preventDefault();
      if (suggestionIndex >= 0 && suggestionItems[suggestionIndex]) {
        const place = suggestionItems[suggestionIndex];
        hideSuggestions(); $('searchInput').value = ''; loadPlace(place);
      } else handleSearch($('searchInput').value);
    }
  });
  document.addEventListener('click', (e) => { if (!$('searchBox').contains(e.target)) hideSuggestions(); });

  $('locBtn').addEventListener('click', useCurrentLocation);
  $('favBtn').addEventListener('click', toggleFavorite);
  $('themeBtn').addEventListener('click', () => applyTheme(state.theme === 'dark' ? 'light' : 'dark'));
  $('unitToggle').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-unit]');
    if (btn) applyUnit(btn.dataset.unit);
  });

  $('clearRecent').addEventListener('click', () => {
    state.recents = [];
    store.set(STORAGE.recents, state.recents);
    renderLists();
  });

  $('modalClose').addEventListener('click', closeModal);
  $('modal').addEventListener('click', (e) => { if (e.target === $('modal')) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
}

/* ---------- 13. Init ---------- */
function init() {
  // Restore saved preferences
  state.favorites = store.get(STORAGE.favorites, []);
  state.recents   = store.get(STORAGE.recents, []);
  const prefersLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
  applyTheme(store.get(STORAGE.theme, prefersLight ? 'light' : 'dark'));
  applyUnit(store.get(STORAGE.unit, 'C'), false);

  bindEvents();
  renderLists();

  // Open the last viewed city, or fall back to the default
  localStorage.removeItem('skycast_last_place');
loadPlace(DEFAULT_PLACE, { addToRecents: false });
}

document.addEventListener('DOMContentLoaded', init);
