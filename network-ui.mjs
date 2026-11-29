import {regularServices} from './network.mjs';
import {distanceKm, hasCoordinates, nearbyStations} from './station-distance.mjs';
import {createGooglePicker, mapsSearchUrl, parseCoordinates} from './google-location.mjs';
import {GOOGLE_MAPS_BROWSER_KEY} from './google-maps-config.mjs';

const get = id => document.getElementById(id);
const operator = code => code === 'TRA' ? '台鐵' : '高鐵';
const formatTime = minute => {
  const pad = value => String(value).padStart(2, '0');
  const day = Math.floor(minute / 1440);
  return (day ? `+${day} 日 ` : '') +
    `${pad(Math.floor(minute / 60) % 24)}:${pad(minute % 60)}`;
};
const fare = amount => amount === null ? '票價待確認' : `NT$ ${amount}`;
const stationLabel = (id, stations) => `${operator(id.split(':')[0])} ${stations[id]}`;
let enabled = true, sequence = 0, sort = 'arrival';
let day = null, stations = {}, locations = {}, catalog = {}, results = null, searchWorker;
const endpoints = ['origin', 'destination'];
const points = {origin: null, destination: null};
const candidates = {origin: [], destination: []};
const selected = {origin: '', destination: ''};
const times = {map: ['00', '00'], legacy: ['17', '00']};
let picker, mapAuthFailed = false;
const titleCase = key => key === 'origin' ? 'Origin' : 'Destination';
const initialLocationHelp = get('locationHelp').textContent;

function manualMapsLink(key) {
  const term = get(key + 'Term').value.trim();
  get(key + 'Maps').href = term ? mapsSearchUrl(term) : 'https://www.google.com/maps/';
}

function showGoogleFallback(message) {
  picker = null;
  get('googleMapPanel').hidden = true;
  get('locationHelp').textContent = initialLocationHelp;
  for (const key of endpoints) {
    get('google' + titleCase(key)).replaceChildren();
    get('manual' + titleCase(key)).hidden = false;
  }
  get('mapNotice').textContent = message;
}

async function setupGoogle() {
  if (!GOOGLE_MAPS_BROWSER_KEY.trim()) return;
  window.addEventListener('rail-google-auth-failure', () => {
    mapAuthFailed = true;
    showGoogleFallback('Google 地圖金鑰暫時無法使用，請在 Google 地圖找位置後貼上座標。');
  });
  get('mapNotice').textContent = '正在載入 Google 地圖…';
  get('googleMapPanel').hidden = false;
  try {
    const loadedPicker = await createGooglePicker({
      key: GOOGLE_MAPS_BROWSER_KEY.trim(), mapHost: get('railMap'),
      onStatus: message => { get('mapNotice').textContent = message; },
      onTarget: setActivePoint,
      onPreview: side => { get(side + 'Coordinates').value = ''; setCoordinates(side); },
      onPoint: (side, point) => {
        get(side + 'Coordinates').value = `${point.latitude.toFixed(7)}, ${point.longitude.toFixed(7)}`;
        setCoordinates(side);
        get('mapNotice').textContent = `已確認${side === 'origin' ? '出發地' : '抵達地'}。`;
      },
    });
    if (mapAuthFailed) return;
    picker = loadedPicker;
    for (const key of endpoints) {
      get('manual' + titleCase(key)).hidden = true;
      picker.addField(key, get('google' + titleCase(key)));
    }
    get('locationHelp').textContent = '輸入地名、地址或地標並選取 Google 建議。地圖定位後，點一下你要的確切位置以確認，兩端都確認後再查詢班次。';
    get('mapNotice').textContent = '';
    picker.showPoints(points);
  } catch {
    if (!mapAuthFailed) showGoogleFallback('無法開啟內嵌 Google 地圖。仍可在 Google 地圖找位置後貼上座標。');
  }
}

function writePlan(plan) {
  const lines = [];
  if (points.origin && points.destination && hasCoordinates(locations[plan.origin]) &&
      hasCoordinates(locations[plan.destination])) {
    lines.push(`出發地 → ${stationLabel(plan.origin, stations)}：直線 ${distanceKm(points.origin, locations[plan.origin]).toFixed(2)} 公里`);
  }
  if (plan.startWalk) {
    lines.push(`步行 ${formatTime(plan.departure)}｜${stationLabel(plan.origin, stations)} → ${stationLabel(plan.ride.from, stations)}｜預留 ${plan.startWalk} 分鐘`);
  }
  for (let leg = plan; leg; leg = leg.next) {
    const {ride} = leg;
    const service = ride.operator === 'TRA' && ride.name ? ` ${ride.name}` : '';
    lines.push(`${operator(ride.operator)}${service} ${ride.number} 次｜${stations[ride.from]} ${formatTime(ride.departure)} → ${stations[ride.to]} ${formatTime(ride.arrival)}｜${fare(ride.fare)}`);
    if (leg.next) {
      const interchange = ride.to === leg.next.ride.from ? stations[ride.to] :
        `${stationLabel(ride.to, stations)} → ${stationLabel(leg.next.ride.from, stations)}`;
      lines.push(`轉乘 ${interchange}｜步行預留 ${leg.walk} 分鐘、候車 ${leg.wait} 分鐘`);
    }
    if (leg.endWalk) {
      lines.push(`步行至 ${stationLabel(leg.destination, stations)}｜預留 ${leg.endWalk} 分鐘｜${formatTime(leg.arrival)} 抵達`);
    }
  }
  if (points.destination && hasCoordinates(locations[plan.destination])) {
    lines.push(`${stationLabel(plan.destination, stations)} → 抵達地：直線 ${distanceKm(points.destination, locations[plan.destination]).toFixed(2)} 公里`);
  }
  return lines.join('\n');
}

function apply(plan) {
  get('networkFeedback').textContent = '';
  get('networkCopy').disabled = !plan;
  if (!plan) {
    get('networkSummary').textContent = '請先套用方案。';
    get('networkPreview').value = '';
    return;
  }
  const details = `${writePlan(plan)}\n\n全程 ${plan.arrival - plan.departure} 分鐘｜成人全票 ${fare(plan.price)}`;
  get('networkSummary').textContent = details;
  get('networkPreview').value = `台灣鐵路行程\n搭乘日期 ${get('date').value}\n${details}\n\n資料為預定時刻表，搭車前請確認官方資訊。`;
}

function render() {
  const area = get('networkComparison');
  area.replaceChildren();
  get('networkRecommend').disabled = !results?.all.arrival.length;
  for (const [id, value] of [['networkArrival', 'arrival'], ['networkPrice', 'price']]) {
    get(id).classList.toggle('active', sort === value);
    get(id).setAttribute('aria-pressed', String(sort === value));
    get(id).disabled = !results;
  }
  if (!results) return;
  function append(tag, content, parent, className = '') {
    const element = document.createElement(tag);
    element.textContent = content;
    element.className = className;
    parent.append(element);
    return element;
  }
  for (const [key, title] of [['all', '綜合 TOP 3'], ['direct', '直達 TOP 3'], ['transfer', '轉乘 TOP 3']]) {
    append('h3', title, area);
    const plans = results[key][sort];
    if (!plans.length) {
      append('p', results[key].arrival.length ? '這類方案的成人票價尚未完整。' : '沒有符合條件的班次。', area, 'muted');
    }
    for (const [index, plan] of plans.entries()) {
      const card = append('article', '', area, 'plan');
      append('h4', `第 ${index + 1} 名 · ${formatTime(plan.departure)} → ${formatTime(plan.arrival)}｜${fare(plan.price)}`, card);
      append('p', `全程 ${plan.arrival - plan.departure} 分鐘｜${plan.legs === 1 ? '直達' : `轉乘 ${plan.legs - 1} 次`}`, card, 'plan-metrics');
      append('p', writePlan(plan), card, 'plan-lines');
      const button = append('button', '套用這組', card);
      button.type = 'button';
      button.addEventListener('click', () => apply(plan));
    }
  }
}

function setActivePoint(point) {
  for (const [id, key] of [['pickOrigin','origin'], ['pickDestination','destination']]) {
    get(id).classList.toggle('active', key === point);
    get(id).setAttribute('aria-pressed', String(key === point));
  }
}

function clearResults() {
  searchWorker?.terminate();
  searchWorker = null;
  results = null;
  apply(null);
  render();
}

function markChanged(resetDay = false) {
  sequence++;
  if (resetDay) day = null;
  clearResults();
  if (resetDay) updateCandidates();
  get('searchNetwork').disabled = !points.origin || !points.destination;
  get('networkStatus').textContent = points.origin && points.destination ?
    '位置已確認。請按「查詢班次」。' : '先確認出發地與抵達地，再按「查詢班次」。';
}

function setCoordinates(key) {
  const input = get(key + 'Coordinates');
  points[key] = parseCoordinates(input.value);
  if (input.value.trim() && !points[key]) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
  selected[key] = '';
  markChanged(true);
  picker?.showPoints(points, Boolean(points.origin && points.destination));
}

function query() {
  clearResults();
  if (!day) return;
  const status = get('networkStatus');
  const date = day.date;
  if (!points.origin || !points.destination) {
    status.textContent = `已載入 ${date} 班次。請先確認出發地與抵達地。`;
  } else if (!candidates.origin.length || !candidates.destination.length) {
    const empty = endpoints.filter(key => !candidates[key].length)
      .map(key => key === 'origin' ? '出發地' : '抵達地').join('、');
    status.textContent = `${empty}直線 5 公里內沒有當天可查的車站，請調整地圖選點。`;
  } else if (distanceKm(points.origin, points.destination) < 0.01) {
    status.textContent = '出發地與抵達地需要不同。';
  } else {
    const ids = key => selected[key] ? [selected[key]] : candidates[key].map(station => station.id);
    const origin = ids('origin'), destination = ids('destination');
    if (origin.length === 1 && destination.length === 1 && origin[0] === destination[0]) {
      status.textContent = '出發站與抵達站需要不同。';
    } else {
      const earliest = Number(get('hour').value) * 60 + Number(get('minute').value);
      status.textContent = `正在比較 ${date} 的當日路線…`;
      const worker = new Worker(new URL('./network-worker.mjs', import.meta.url), {type: 'module'});
      searchWorker = worker;
      worker.onmessage = ({data}) => {
        if (worker !== searchWorker) return;
        worker.terminate();
        searchWorker = null;
        results = data;
        status.textContent = results.all.arrival.length ?
          `已比較 ${date} 當天班次：${origin.length} 個出發站、${destination.length} 個抵達站。` :
          `${date} 沒有符合條件的直達或台鐵＋高鐵轉乘。可調整出發時間或地圖選點。`;
        render();
      };
      worker.onerror = () => {
        if (worker !== searchWorker) return;
        worker.terminate();
        searchWorker = null;
        status.textContent = '路線計算失敗，請重新讀取資料後再試。';
      };
      worker.postMessage({day, origin, destination, earliest, catalog});
    }
  }
  render();
}

function updateCandidates() {
  for (const key of endpoints) {
    const select = get(key), point = points[key];
    candidates[key] = day ? nearbyStations(point, stations, locations) : [];
    const list = candidates[key];
    if (!point || !day) select.replaceChildren(new Option('請先查詢班次', ''));
    else if (!list.length) select.replaceChildren(new Option('5 公里內無當天車站', ''));
    else {
      select.replaceChildren(new Option(`比較範圍內全部 ${list.length} 站`, ''));
      for (const {id, distance} of list) {
        select.append(new Option(`${stationLabel(id, stations)}（${distance.toFixed(2)} 公里）`, id));
      }
      if (selected[key] && !list.some(station => station.id === selected[key])) selected[key] = '';
      select.value = selected[key];
    }
    select.disabled = !list.length;
    get(key + 'Info').textContent = point ?
      `${point.latitude.toFixed(4)}, ${point.longitude.toFixed(4)}${day ? `｜附近 ${list.length} 站` : ''}` : '';
  }
  get('swapStations').disabled = !points.origin || !points.destination;
}

async function readJson(path) {
  const response = await fetch(path, {cache: 'no-cache'});
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function readDay(date) {
  const data = await readJson(`data/network/${date}.json`);
  if (![1, 2].includes(data.version) || data.date !== date || !data.stations || !data.trains?.length) {
    throw new Error('全站班次格式或日期不符');
  }
  return regularServices(data);
}

async function load() {
  const request = ++sequence, input = get('date'), date = input.value;
  clearResults();
  if (!points.origin || !points.destination) return;
  if (distanceKm(points.origin, points.destination) < 0.01) {
    get('networkStatus').textContent = '出發地與抵達地需要不同。';
    return;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !input.checkValidity()) {
    get('networkStatus').textContent = '請選擇今天至第 7 天之間的搭乘日期。';
    return;
  }
  if (day?.date === date) { query(); return; }
  day = null;
  updateCandidates();
  get('networkStatus').textContent = `正在載入 ${date} 的當日班次…`;
  try {
    const [loadedDay, fares, stationLocations] = await Promise.all([
      readDay(date),
      readJson('data/network-fares.json').catch(() => null),
      readJson('data/station-locations.json'),
    ]);
    if (request !== sequence) return;
    stations = loadedDay.stations;
    locations = stationLocations;
    const mapped = Object.keys(stations).filter(id => hasCoordinates(locations[id]));
    if (!mapped.length) throw new Error('缺少車站經緯度');
    catalog = fares?.fares ?? {};
    day = loadedDay;
    updateCandidates();
    query();
    if (mapped.length < Object.keys(stations).length) {
      get('mapNotice').textContent = '部分車站缺少座標，未納入 5 公里篩選。';
    }
  } catch (error) {
    if (request !== sequence) return;
    get('networkStatus').textContent = `${date} 無法載入查詢資料（${error.message}）。請改選日期或在資料更新後重試。`;
  }
}

function setMode(network) {
  if (enabled === network) return;
  times[enabled ? 'map' : 'legacy'] = [get('hour').value, get('minute').value];
  enabled = network;
  [get('hour').value, get('minute').value] = times[enabled ? 'map' : 'legacy'];
  for (const id of ['legacyDirection', 'legacyWalk', 'legacyResults']) get(id).hidden = network;
  for (const id of ['networkStations', 'networkRailControls', 'networkResults']) get(id).hidden = !network;
  for (const [id, active] of [['legacyMode', !network], ['networkMode', network]]) {
    get(id).classList.toggle('active', active);
    get(id).setAttribute('aria-pressed', String(active));
  }
  for (const [legacy, general] of [['plans', 'networkPlans'], ['tripSummary', 'networkTrip'], ['shareCard', 'networkShare']]) {
    const link = document.querySelector(`.mobile-dock a[href="#${network ? legacy : general}"]`);
    link.href = '#' + (network ? general : legacy);
  }
  if (network) {
    markChanged(true);
  } else {
    sequence++;
    searchWorker?.terminate();
    searchWorker = null;
    document.dispatchEvent(new Event('legacy-rail-opened'));
  }
}

get('legacyMode').addEventListener('click', () => setMode(false));
get('networkMode').addEventListener('click', () => setMode(true));
get('date').addEventListener('change', () => { if (enabled) markChanged(true); });
get('searchNetwork').addEventListener('click', load);
for (const [key, id] of [['origin', 'pickOrigin'], ['destination', 'pickDestination']]) {
  get(id).addEventListener('click', () => {
    setActivePoint(key);
    picker?.setTarget(key);
    get('mapNotice').textContent = key === 'origin' ? '請在地圖點出發地。' : '請在地圖點抵達地。';
  });
  get(key + 'Coordinates').addEventListener('input', () => setCoordinates(key));
  get(key + 'Term').addEventListener('input', () => {
    manualMapsLink(key);
    if (points[key]) {
      get(key + 'Coordinates').value = '';
      setCoordinates(key);
    }
  });
  get(key + 'Term').addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      get(key + 'Maps').click();
    }
  });
  get(key).addEventListener('change', () => { selected[key] = get(key).value; markChanged(); });
}
for (const id of ['hour', 'minute']) {
  get(id).addEventListener('change', () => { if (enabled) markChanged(); });
}
get('swapStations').addEventListener('click', () => {
  for (const suffix of ['Coordinates','Term']) {
    const a = get('origin' + suffix), b = get('destination' + suffix);
    [a.value, b.value] = [b.value, a.value];
  }
  [points.origin, points.destination] = [points.destination, points.origin];
  selected.origin = selected.destination = '';
  markChanged(true);
  if (picker) {
    for (const key of endpoints) {
      const host = get('google' + titleCase(key));
      host.replaceChildren();
      picker.addField(key, host);
    }
    picker.showPoints(points, true);
  }
  for (const key of endpoints) manualMapsLink(key);
});
for (const [id, value] of [['networkArrival', 'arrival'], ['networkPrice', 'price']]) {
  get(id).addEventListener('click', () => { sort = value; render(); });
}
get('networkRecommend').addEventListener('click', () => apply(results.all.arrival[0]));
get('networkCopy').addEventListener('click', async () => {
  const preview = get('networkPreview');
  try {
    if (navigator.clipboard?.writeText && window.isSecureContext) {
      await navigator.clipboard.writeText(preview.value);
    } else {
      preview.focus();
      preview.select();
      if (!document.execCommand('copy')) throw Error('Clipboard unavailable');
    }
    get('networkFeedback').textContent = '已複製行程';
  } catch {
    preview.focus();
    preview.select();
    get('networkFeedback').textContent = '請手動複製已選取的行程文字。';
  }
});

render();
setupGoogle();
