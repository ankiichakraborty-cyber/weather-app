// Weather Dashboard. All data comes from Open-Meteo, which needs no API key.
const $ = id => document.getElementById(id);
const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
const load = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };

let fahrenheit = load('weather-unit', 'C') === 'F';
let recent = load('weather-recent', []);
let shown = null, request = 0;

// ---------- Getting the data ----------
const getJson = async (host, path, params) => {
  const response = await fetch(`https://${host}.open-meteo.com/v1/${path}?` + new URLSearchParams(params));
  if (!response.ok) throw new Error(`${path} answered ${response.status}`);
  return response.json();
};
const findCities = async (name, count = 5) =>
  (await getJson('geocoding-api', 'search', { name, count, language: 'en' })).results ?? [];

const getForecast = ({ latitude, longitude }) => getJson('api', 'forecast', {
  latitude, longitude, timezone: 'auto', timeformat: 'unixtime', forecast_days: 10,
  current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,dew_point_2m,visibility,precipitation',
  hourly: 'temperature_2m,weather_code,is_day,precipitation_probability,uv_index,pressure_msl',
  daily: 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_sum,precipitation_probability_max',
  past_hours: 3, forecast_hours: 48,
});
const getAir = ({ latitude, longitude }) => getJson('air-quality-api', 'air-quality', {
  latitude, longitude, timezone: 'auto', timeformat: 'unixtime', current: 'us_aqi', hourly: 'us_aqi,pm2_5,pm10', past_days: 2, forecast_days: 1,
});
// The average high for this week of the year, over the last ten full years.
const getUsualHigh = async ({ latitude, longitude }, date) => {
  const year = date.getUTCFullYear();
  const { daily } = await getJson('archive-api', 'archive', {
    latitude, longitude, timezone: 'auto', daily: 'temperature_2m_max', start_date: `${year - 10}-01-01`, end_date: `${year - 1}-12-31`,
  });
  const today = Date.UTC(2001, date.getUTCMonth(), date.getUTCDate()) / 864e5;
  const highs = daily.temperature_2m_max.filter((high, i) => {
    const [, month, day] = daily.time[i].split('-').map(Number), gap = Math.abs(Date.UTC(2001, month - 1, day) / 864e5 - today);
    return high !== null && Math.min(gap, 365 - gap) <= 3;
  });
  return highs.length ? highs.reduce((a, b) => a + b) / highs.length : null;
};

// ---------- Words and numbers ----------
const temp = c => Math.round(fahrenheit ? c * 9 / 5 + 32 : c) + '°';
const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const compass = degrees => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(degrees / 45) % 8];
const SKY = [
  [[0], 'Clear', 'sun'], [[1], 'Mostly clear', 'sun'], [[2], 'Partly cloudy', 'part'], [[3], 'Cloudy', 'cloud'], [[45, 48], 'Fog', 'fog'],
  [[51, 53, 55, 56, 57], 'Drizzle', 'rain'], [[61, 63, 65, 66, 67], 'Rain', 'rain'], [[71, 73, 75, 77], 'Snow', 'snow'],
  [[80, 81, 82], 'Showers', 'rain'], [[85, 86], 'Snow showers', 'snow'], [[95, 96, 99], 'Thunderstorm', 'storm'],
];
const sky = code => SKY.find(([codes]) => codes.includes(code)) ?? [[], 'Unknown', 'cloud'];
const uvWord = uv => uv < 3 ? 'Low' : uv < 6 ? 'Moderate' : uv < 8 ? 'High' : uv < 11 ? 'Very high' : 'Extreme';

const band = (value, edges, scores) => {
  const i = edges.findIndex(edge => value <= edge);
  if (i < 0) return scores.at(-1);
  if (i === 0) return scores[0];
  return scores[i - 1] + (value - edges[i - 1]) / (edges[i] - edges[i - 1]) * (scores[i] - scores[i - 1]);
};
const INDIA = [0, 50, 100, 200, 300, 400, 500], AMERICA = [0, 50, 100, 150, 200, 300, 500];
const indiaAqi = (pm25, pm10) => Math.round(Math.max(
  band(pm25, [0, 30, 60, 90, 120, 250, 380], INDIA), band(pm10, [0, 50, 100, 250, 350, 430, 510], INDIA)));
const airWord = (value, india) => {
  const words = india ? ['Good', 'Satisfactory', 'Moderate', 'Poor', 'Very poor', 'Severe']
    : ['Good', 'Moderate', 'Unhealthy for sensitive groups', 'Unhealthy', 'Very unhealthy', 'Hazardous'];
  return words[clamp((india ? INDIA : AMERICA).slice(1).findIndex(top => value <= top), 0, 5)];
};
const airNow = (air, india) => {
  const last = air.hourly.time.findLastIndex(t => t <= Date.now() / 1000);
  const at = i => {
    if (!india) return air.hourly.us_aqi[i];
    const mean = list => { const day = list.slice(Math.max(0, i - 23), i + 1).filter(v => v !== null); return day.reduce((a, b) => a + b, 0) / day.length; };
    return indiaAqi(mean(air.hourly.pm2_5), mean(air.hourly.pm10));
  };
  return { value: at(last), before: at(Math.max(0, last - 24)) };
};
const moon = ({ latitude, longitude }) => {
  const { phase, fraction } = SunCalc.getMoonIllumination(new Date());
  const names = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
  const up = t => SunCalc.getMoonPosition(new Date(t), latitude, longitude).altitude > 0.002;
  const start = Date.now(), above = up(start);
  let change = null;
  for (let t = start; t < start + 26 * 36e5; t += 6e4) if (up(t) !== above) { change = t / 1000; break; }
  return { phase, fraction, name: names[Math.round(phase * 8) % 8], event: above ? 'Moonset' : 'Moonrise', change };
};

// ---------- Drawing ----------
const make = (tag, text, className) => {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (className) el.className = className;
  return el;
};
const picture = (inner, box, className) => {
  const holder = document.createElement('div');
  holder.innerHTML = `<svg viewBox="${box}" aria-hidden="true" class="${className ?? ''}">${inner}</svg>`;
  return holder.firstChild;
};
const CLOUD = '<path d="M9 24a6 6 0 0 1 .6-12A8 8 0 0 1 25 14a5 5 0 0 1 0 10Z" fill="#e8f0f5"/>';
const icon = (kind, day = 1) => picture({
  sun: day ? '<circle cx="16" cy="16" r="7" fill="#ffc845"/><g stroke="#ffc845" stroke-width="2.4" stroke-linecap="round"><path d="M16 3v3M16 26v3M3 16h3M26 16h3M7 7l2 2M23 23l2 2M25 7l-2 2M9 23l-2 2"/></g>' : '<path d="M21 5a11 11 0 1 0 6 16A10 10 0 0 1 21 5Z" fill="#f3e9c6"/>',
  part: `<circle cx="22" cy="10" r="6" fill="${day ? '#ffc845' : '#f3e9c6'}"/>${CLOUD}`,
  cloud: CLOUD,
  fog: '<path d="M5 11h22M8 16h19M5 21h22" stroke="#e8f0f5" stroke-width="3" stroke-linecap="round"/>',
  rain: `<g transform="translate(0 -4)">${CLOUD}</g><path d="M11 23l-2 5M17 23l-2 5M23 23l-2 5" stroke="#8fd0ff" stroke-width="2.4" stroke-linecap="round"/>`,
  snow: `<g transform="translate(0 -4)">${CLOUD}</g><g fill="#fff"><circle cx="10" cy="26" r="2"/><circle cx="16" cy="28" r="2"/><circle cx="22" cy="26" r="2"/></g>`,
  storm: `<g transform="translate(0 -4)">${CLOUD}</g><path d="M17 20l-5 6h4l-2 5 6-7h-4l2-4Z" fill="#ffc845"/>`,
}[kind], '0 0 32 32');

const card = (title, big, label, note, extra, className) => {
  const el = make('section', undefined, 'card ' + (className ?? ''));
  el.append(make('h2', title));
  if (big) el.append(make('div', big, 'big'));
  if (label) el.append(make('div', label, 'label'));
  if (extra) el.append(...[extra].flat());
  if (note) el.append(make('p', note, 'note'));
  return el;
};
const scale = (share, colours) => {
  const el = make('div', undefined, 'scale'), dot = make('i');
  el.style.background = `linear-gradient(90deg, ${colours})`;
  dot.style.left = clamp(share, 0, 1) * 100 + '%';
  el.append(dot);
  return el;
};
const dial = (middle, inner) => picture(
  Array.from({ length: 48 }, (_, i) => `<path d="M80 10v${i % 12 ? 7 : 12}" stroke="#ffffff66" stroke-width="2" transform="rotate(${i * 7.5} 80 80)"/>`).join('') + inner +
  `<text x="80" y="82" text-anchor="middle" fill="#fff" font-size="27" font-weight="600">${middle[0]}</text><text x="80" y="101" text-anchor="middle" fill="#fff" font-size="15">${middle[1]}</text>`, '0 0 160 160');
const windDial = (speed, from) => dial([Math.round(speed), 'km/h'],
  [['N', 80, 38], ['E', 126, 85], ['S', 80, 133], ['W', 34, 85]].map(([t, x, y]) => `<text x="${x}" y="${y}" text-anchor="middle" fill="#ffffffc4" font-size="14">${t}</text>`).join('') +
  `<g transform="rotate(${from + 180} 80 80)" stroke="#ffc845" fill="#ffc845"><path d="M80 154v-17" stroke-width="4"/><circle cx="80" cy="153" r="5"/><path d="M80 24V14" stroke-width="4"/><path d="M80 3l8 15H72Z" stroke="none"/></g>`);
const pressureDial = (value) => dial([Math.round(value).toLocaleString('en'), 'hPa'],
  `<g transform="rotate(${clamp((value - 1013) / 40, -1, 1) * 130} 80 80)"><path d="M80 5v22" stroke="#ffc845" stroke-width="6" stroke-linecap="round"/></g><text x="34" y="150" fill="#ffffffc4" font-size="13" text-anchor="middle">Low</text><text x="126" y="150" fill="#ffffffc4" font-size="13" text-anchor="middle">High</text>`);
const moonDisc = (phase, south) => {
  // The lit part is a half disc plus or minus half an ellipse.
  const waxing = phase < .5, bend = Math.cos(phase * 2 * Math.PI) * 60, big = bend < 0;
  const lit = `M80 20A60 60 0 0 ${waxing ? 1 : 0} 80 140A${Math.abs(bend)} 60 0 0 ${waxing === big ? 1 : 0} 80 20Z`;
  return picture(`<g ${south ? 'transform="rotate(180 80 80)"' : ''}><circle cx="80" cy="80" r="60" fill="#00000059"/><path d="${lit}" fill="#efe8cf"/><g fill="#00000014"><circle cx="62" cy="62" r="12"/><circle cx="96" cy="88" r="16"/><circle cx="72" cy="108" r="8"/><circle cx="100" cy="52" r="7"/></g></g>`, '0 0 160 160');
};
const sunPath = (now, rise, set) => {
  const day = (now - rise) / (set - rise), x = clamp(60 + day * 180, 4, 296);
  const height = t => 62 - Math.sin((t - 60) / 180 * Math.PI) * (t >= 60 && t <= 240 ? 48 : 26);
  const line = Array.from({ length: 75 }, (_, i) => `${i ? 'L' : 'M'}${i * 4} ${height(i * 4).toFixed(1)}`).join('');
  return picture(`<path d="${line}" fill="none" stroke="#ffffff80" stroke-width="5"/><path d="M0 62h300" stroke="#fff" stroke-width="1.5"/><circle cx="${x}" cy="${height(x)}" r="8" fill="${day >= 0 && day <= 1 ? '#ffc845' : '#14202e'}" stroke="#fff" stroke-width="2"/>`, '0 0 300 96', 'sunpath');
};

// ---------- Showing it ----------
const show = ({ place, weather, air, usual }) => {
  const { current: now, hourly, daily } = weather, local = t => new Date((t + weather.utc_offset_seconds) * 1000);
  const clock = t => local(t).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
  const hour = t => local(t).toLocaleTimeString('en', { hour: 'numeric', timeZone: 'UTC' });
  const [, words, kind] = sky(now.weather_code), first = Math.max(0, hourly.time.findLastIndex(t => t <= now.time));

  document.body.dataset.sky = ['rain', 'storm', 'snow'].includes(kind) ? 'rain' : !now.is_day ? 'night' : ['cloud', 'fog'].includes(kind) ? 'cloud' : 'day';
  $('place').textContent = place.name;
  $('now').textContent = temp(now.temperature_2m);
  $('summary').textContent = `${words}. High ${temp(daily.temperature_2m_max[0])}, low ${temp(daily.temperature_2m_min[0])}`;

  $('hours').replaceChildren(...hourly.time.slice(first, first + 25).map((t, i) => {
    const k = first + i, el = make('div'), rain = hourly.precipitation_probability[k];
    el.append(i ? hour(t) : 'Now', icon(sky(hourly.weather_code[k])[2], hourly.is_day[k]), make('span', rain >= 10 ? rain + '%' : '', 'rain'), make('b', temp(hourly.temperature_2m[k])));
    return el;
  }));

  const cards = [];
  const uv = hourly.uv_index[first] ?? 0;
  const strong = hourly.time.filter((t, i) => i >= first && hourly.uv_index[i] >= 3 && t < now.time + 86400);
  cards.push(card('UV index', String(Math.round(uv)), uvWord(uv),
    strong.length ? `Use sun protection ${hour(strong[0])} to ${hour(strong.at(-1) + 3600)}.` : 'No strong sun in the next 24 hours.',
    scale(uv / 11, '#5fd17a, #ffd84a, #ff9a3d, #f0505f, #b35cff')));

  const gap = now.apparent_temperature - now.temperature_2m;
  cards.push(card('Feels like', temp(now.apparent_temperature), '', Math.abs(gap) < 1.5 ? 'Close to the actual temperature.'
    : gap < 0 ? (now.wind_speed_10m > 10 ? 'Wind is making it feel cooler.' : 'It feels cooler than it is.') : (now.dew_point_2m > 16 ? 'Humidity is making it feel warmer.' : 'It feels warmer than it is.')));

  const wet = daily.precipitation_sum.findIndex((mm, i) => i > 0 && mm >= 1);
  const dayName = (i, style = 'long') => i === 0 ? 'Today' : local(daily.time[i] + 43200).toLocaleDateString('en', { weekday: style, timeZone: 'UTC' });
  cards.push(card('Rain and snow', `${Math.round(daily.precipitation_sum[0] * 10) / 10} mm`, 'Today',
    wet < 0 ? 'No more than 1 mm on any of the next 9 days.' : `Next expected: ${Math.round(daily.precipitation_sum[wet])} mm on ${dayName(wet)}.`));

  const km = now.visibility / 1000;
  if (now.visibility !== null && now.visibility !== undefined) cards.push(card('Visibility', `${km >= 10 ? Math.round(km) : Math.round(km * 10) / 10} km`, '', km >= 10 ? 'Clear view.' : km >= 4 ? 'Slightly hazy.' : km >= 1 ? 'Poor. Take care on the road.' : 'Very poor. Take care on the road.'));

  cards.push(card('Humidity', Math.round(now.relative_humidity_2m) + '%', '', `The dew point is ${temp(now.dew_point_2m)} right now.`));

  const change = now.pressure_msl - hourly.pressure_msl[Math.max(0, first - 3)];
  cards.push(card('Pressure', '', '', change > 1 ? 'Rising over the last 3 hours.' : change < -1 ? 'Falling over the last 3 hours.' : 'Steady over the last 3 hours.', pressureDial(now.pressure_msl)));

  cards.push(card('Wind', '', '', `From the ${compass(now.wind_direction_10m)}. Gusts of ${Math.round(now.wind_gusts_10m)} km/h.`, windDial(now.wind_speed_10m, now.wind_direction_10m)));

  if (usual !== null) {
    const high = daily.temperature_2m_max[0], more = Math.round((high - usual) * (fahrenheit ? 9 / 5 : 1));
    const pair = (name, value) => { const el = make('div', undefined, 'pair'); el.append(make('span', name), make('b', value)); return el; };
    const box = make('div', undefined, 'note'); box.append(pair("Today's high", temp(high)), pair('10-year average', temp(usual)));
    cards.push(card('Averages', (more > 0 ? '+' : '') + more + '°', more === 0 ? 'the same as usual' : more > 0 ? 'above the usual high' : 'below the usual high', '', box));
  }

  if (air) {
    const india = place.country === 'IN', { value, before } = airNow(air, india);
    if (Number.isFinite(value)) cards.push(card('Air quality', String(Math.round(value)), airWord(value, india),
      `${Math.abs(value - before) < 10 ? 'Similar to' : value > before ? 'Worse than' : 'Better than'} this time yesterday. ${india ? 'Estimated on India\'s AQI scale from PM2.5 and PM10 over 24 hours.' : 'US AQI scale.'}`,
      scale(value / (india ? 500 : 300), india ? '#5fd17a, #b7d94c 20%, #ffd84a 30%, #ff9a3d 50%, #f0505f 70%, #8d1f2d' : '#5fd17a, #ffd84a 33%, #ff9a3d 50%, #f0505f 66%, #8b3fa8'), 'double'));
  }

  const rise = daily.sunrise[0], set = daily.sunset[0], next = now.time < rise ? ['Sunrise', rise, 'Sunset', set] : now.time < set ? ['Sunset', set, 'Sunrise tomorrow', daily.sunrise[1]] : ['Sunrise', daily.sunrise[1], 'Sunset today was', set];
  cards.push(card(next[0], next[1] ? clock(next[1]) : 'None today', '', next[3] ? `${next[2]}${next[2].endsWith('was') ? '' : ':'} ${clock(next[3])}` : '', sunPath(now.time, rise, set), 'double'));

  if (window.SunCalc) {
    const m = moon(place);
    cards.push(card(m.name, '', '', `${Math.round(m.fraction * 100)}% lit.${m.change ? ` ${m.event}: ${clock(m.change)}.` : ''}`, moonDisc(m.phase, place.latitude < 0)));
  }
  const peak = daily.uv_index_max[0];
  const tips = [daily.precipitation_probability_max[0] >= 50 && 'Take an umbrella.', peak >= 6 && 'Wear sunscreen around midday.', daily.temperature_2m_max[0] >= 35 && 'Drink plenty of water.', daily.temperature_2m_min[0] <= 12 && 'Carry a warm layer.', now.wind_gusts_10m >= 50 && 'Expect strong gusts.'].filter(Boolean);
  cards.push(card('Plan your day', '', tips[0] ?? 'Good conditions today.', `${tips[1] ?? ''} Rain chance today: ${daily.precipitation_probability_max[0] ?? 0}%.`.trim(), undefined, 'rest'));
  $('cards').replaceChildren(...cards);

  const low = Math.min(...daily.temperature_2m_min), span = Math.max(...daily.temperature_2m_max) - low || 1;
  $('days').replaceChildren(...daily.time.map((t, i) => {
    const el = make('div', undefined, 'day'), range = make('div', undefined, 'range'), bar = make('i'), rain = daily.precipitation_probability_max[i];
    bar.style.left = (daily.temperature_2m_min[i] - low) / span * 100 + '%';
    bar.style.right = 100 - (daily.temperature_2m_max[i] - low) / span * 100 + '%';
    range.append(bar);
    el.append(make('b', dayName(i, 'short')), icon(sky(daily.weather_code[i])[2]), make('span', rain >= 10 ? rain + '%' : '', 'rain'), make('span', temp(daily.temperature_2m_min[i])), range, make('b', temp(daily.temperature_2m_max[i])));
    return el;
  }));
  $('weather').hidden = false;
};

const open = async place => {
  const me = ++request;
  $('matches').hidden = true; $('city').value = '';
  $('message').textContent = `Getting the weather for ${place.name}.`;
  try {
    const weather = await getForecast(place);
    const today = new Date((weather.current.time + weather.utc_offset_seconds) * 1000);
    const [air, usual] = await Promise.all([getAir(place).catch(() => null), getUsualHigh(place, today).catch(() => null)]);
    if (me !== request) return;
    shown = { place, weather, air, usual };
    show(shown); resetMap(); $('message').textContent = '';
    if (!place.here) {
      recent = [place, ...recent.filter(r => r.name !== place.name)].slice(0, 5);
      save('weather-recent', recent); showRecent();
    }
    save('weather-last', place.here ? null : place);
  } catch (error) {
    console.error(error);
    if (me === request) $('message').textContent = 'The weather could not be loaded. Check your connection and try again.';
  }
};
const asPlace = r => ({ name: [r.name, r.admin1 !== r.name && r.admin1, r.country].filter(Boolean).join(', '), latitude: r.latitude, longitude: r.longitude, country: r.country_code });
const showRecent = () => $('recent').replaceChildren(...recent.map(place => { const b = make('button', place.name.split(',')[0]); b.type = 'button'; b.title = place.name; b.onclick = () => open(place); return b; }));
const resetMap = () => { const b = make('button', 'Show the wind map'); b.type = 'button'; b.onclick = showMap; $('map').replaceChildren(b); };
const showMap = () => {
  const { latitude, longitude } = shown.place, frame = make('iframe');
  frame.title = 'Wind map'; frame.loading = 'lazy';
  frame.src = 'https://embed.windy.com/embed2.html?' + new URLSearchParams({ lat: latitude, lon: longitude, detailLat: latitude, detailLon: longitude, zoom: 7, level: 'surface', overlay: 'wind', product: 'ecmwf', marker: true, metricWind: 'km/h', metricTemp: '°C' });
  $('map').replaceChildren(frame);
};

// ---------- Controls ----------
let typing;
$('city').oninput = () => {
  clearTimeout(typing);
  const text = $('city').value.trim();
  if (text.length < 2) { $('matches').hidden = true; return; }
  typing = setTimeout(async () => {
    const found = await findCities(text).catch(() => []);
    if ($('city').value.trim() !== text) return;
    $('matches').replaceChildren(...found.map(r => { const li = make('li'), place = asPlace(r), b = make('button', place.name); b.type = 'button'; b.onclick = () => open(place); li.append(b); return li; }));
    $('matches').hidden = !found.length;
  }, 250);
};
$('search').onsubmit = async event => {
  event.preventDefault(); clearTimeout(typing);
  const text = $('city').value.trim();
  if (!text) { $('message').textContent = 'Type a city name first.'; return; }
  try {
    const [first] = await findCities(text, 1);
    if (first) open(asPlace(first)); else $('message').textContent = `No city called "${text}" was found.`;
  } catch { $('message').textContent = 'The search did not work. Check your connection and try again.'; }
};
$('here').onclick = () => {
  if (!navigator.geolocation) { $('message').textContent = 'Your browser cannot share a location.'; return; }
  $('message').textContent = 'Allow location access when your browser asks.';
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    const latitude = Math.round(coords.latitude * 100) / 100, longitude = Math.round(coords.longitude * 100) / 100;
    const india = latitude > 8 && latitude < 33 && longitude > 69 && longitude < 89;
    open({ name: 'My location', latitude, longitude, here: true, country: india ? 'IN' : '' });
  }, () => { $('message').textContent = 'Your location is not available. Search for a city instead.'; }, { timeout: 15000 });
};
$('unit').onclick = () => { fahrenheit = !fahrenheit; save('weather-unit', fahrenheit ? 'F' : 'C'); $('unit').textContent = fahrenheit ? '°C' : '°F'; if (shown) show(shown); };
document.addEventListener('click', event => { if (!event.target.closest('.find')) $('matches').hidden = true; });
document.addEventListener('keydown', event => { if (event.key === 'Escape') $('matches').hidden = true; });

$('unit').textContent = fahrenheit ? '°C' : '°F';
showRecent();
open(load('weather-last', null) ?? { name: 'Bengaluru, Karnataka, India', latitude: 12.97194, longitude: 77.59369, country: 'IN' });
