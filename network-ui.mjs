import {regularServices} from './network.mjs';
import {distanceKm, hasCoordinates, nearbyStations} from './station-distance.mjs';
import {createGooglePicker, mapsSearchUrl, parseCoordinates} from './google-location.mjs';
import {GOOGLE_MAPS_BROWSER_KEY} from './google-maps-config.mjs';
import {groupStations} from './station-groups.mjs';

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
let locationRequest, stationDirectory = {};
const endpoints = ['origin', 'destination'];
const endpointLabel = key => key === 'origin' ? '出發地' : '抵達地';
const points = {origin: null, destination: null};
const candidates = {origin: [], destination: []};
const mapStations = {origin: '', destination: ''};
const directStations = {origin: '', destination: ''};
let stationOnly = false, selected = mapStations;
const times = {map: ['00', '00'], legacy: ['17', '00']};
const phoneLayout = window.matchMedia('(max-width: 619px)');
let resultCategory = 'all';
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
    get(key + 'CoordinateField').hidden = false;
    get(key + 'PointStatus').hidden = true;
  }
  get('mapNotice').textContent = message;
  if (!points.origin || !points.destination) {
    get('directStationHelp').textContent = 'Google 地圖目前無法使用。可直接選擇出發站與抵達站，再按「查詢班次」。';
    setStationMode(true);
  }
}

async function setupGoogle() {
  if (!GOOGLE_MAPS_BROWSER_KEY.trim()) {
    showGoogleFallback('內嵌 Google 地圖目前無法使用，可直接選站。');
    return;
  }
  window.addEventListener('rail-google-auth-failure', () => {
    mapAuthFailed = true;
    showGoogleFallback('Google 地圖金鑰暫時無法使用，請在 Google 地圖找位置後貼上座標。');
  });
  get('mapNotice').textContent = '正在載入 Google 地圖，也可先用下方的「直接選站」。';
  for (const key of endpoints) {
    get('manual' + titleCase(key)).hidden = true;
    get(key + 'CoordinateField').hidden = true;
  }
  get('googleMapPanel').hidden = false;
  try {
    const loadedPicker = await createGooglePicker({
      key: GOOGLE_MAPS_BROWSER_KEY.trim(), mapHost: get('railMap'),
      onStatus: (message, side) => {
        get('mapNotice').textContent = message;
        if (side) {
          get(side + 'PointStatus').textContent = '已定位，請在地圖上點一下確認。';
          if (phoneLayout.matches && enabled && !stationOnly) {
            get('railMap').focus({preventScroll: true});
            get('railMap').scrollIntoView({block: 'center'});
          }
        }
      },
      onTarget: setActivePoint,
      onPreview: side => { get(side + 'Coordinates').value = ''; setCoordinates(side); },
      onPoint: (side, point) => {
        get(side + 'Coordinates').value = `${point.latitude.toFixed(7)}, ${point.longitude.toFixed(7)}`;
        setCoordinates(side);
        get('mapNotice').textContent = `已確認${side === 'origin' ? '出發地' : '抵達地'}。`;
        if (phoneLayout.matches) {
          const missing = endpoints.find(key => !points[key]);
          get(missing ? 'google' + titleCase(missing) : 'networkDateHeading').scrollIntoView({block: 'start'});
        }
      },
    });
    if (mapAuthFailed) return;
    picker = loadedPicker;
    for (const key of endpoints) {
      get('manual' + titleCase(key)).hidden = true;
      get(key + 'CoordinateField').hidden = true;
      get(key + 'PointStatus').hidden = false;
      picker.addField(key, get('google' + titleCase(key)));
    }
    get('locationHelp').textContent = '輸入地名後選取 Google 建議，再點一下地圖上的位置。每確認一端，就會列出附近車站。';
    get('mapNotice').textContent = '';
    picker.showPoints(points);
  } catch {
    if (!mapAuthFailed) showGoogleFallback('無法開啟內嵌 Google 地圖。仍可在 Google 地圖找位置後貼上座標。');
  }
}

function planLines(plan) {
  const lines = [];
  const add = (kind, text) => lines.push({kind, text});
  if (!stationOnly && points.origin && points.destination && hasCoordinates(locations[plan.origin]) &&
      hasCoordinates(locations[plan.destination])) {
    add('endpoint', `出發地 → ${stationLabel(plan.origin, stations)}：直線 ${distanceKm(points.origin, locations[plan.origin]).toFixed(2)} 公里`);
  }
  if (plan.startWalk) {
    add('transfer', `步行 ${formatTime(plan.departure)}｜${stationLabel(plan.origin, stations)} → ${stationLabel(plan.ride.from, stations)}｜預留 ${plan.startWalk} 分鐘`);
  }
  for (let leg = plan; leg; leg = leg.next) {
    const {ride} = leg;
    const service = ride.operator === 'TRA' && ride.name ? ` ${ride.name}` : '';
    add('train', `${operator(ride.operator)}${service} ${ride.number} 次｜${stations[ride.from]} ${formatTime(ride.departure)} → ${stations[ride.to]} ${formatTime(ride.arrival)}｜${fare(ride.fare)}`);
    if (leg.next) {
      const interchange = ride.to === leg.next.ride.from ? stations[ride.to] :
        `${stationLabel(ride.to, stations)} → ${stationLabel(leg.next.ride.from, stations)}`;
      add('transfer', `轉乘 ${interchange}｜步行預留 ${leg.walk} 分鐘、候車 ${leg.wait} 分鐘`);
    }
    if (leg.endWalk) {
      add('transfer', `步行至 ${stationLabel(leg.destination, stations)}｜預留 ${leg.endWalk} 分鐘｜${formatTime(leg.arrival)} 抵達`);
    }
  }
  if (!stationOnly && points.destination && hasCoordinates(locations[plan.destination])) {
    add('endpoint', `${stationLabel(plan.destination, stations)} → 抵達地：直線 ${distanceKm(points.destination, locations[plan.destination]).toFixed(2)} 公里`);
  }
  return lines;
}

function displayPlanLines(container, lines) {
  container.replaceChildren(...lines.map(({kind, text}) => {
    const line = document.createElement(kind === 'train' ? 'strong' : 'span');
    line.className = `itinerary-line itinerary-${kind}`;
    line.textContent = text;
    return line;
  }));
}

function apply(plan) {
  get('networkFeedback').textContent = '';
  get('networkCopy').disabled = !plan;
  if (!plan) {
    get('networkSummary').textContent = '請先套用方案。';
    get('networkPreview').value = '';
    return;
  }
  const lines = planLines(plan);
  const total = `全程 ${plan.arrival - plan.departure} 分鐘｜成人全票 ${fare(plan.price)}`;
  displayPlanLines(get('networkSummary'), [...lines, {kind: 'total', text: total}]);
  const details = lines.map(line => line.text).join('\n') + '\n\n' + total;
  get('networkPreview').value = `台灣鐵路行程\n搭乘日期 ${get('date').value}\n${details}\n\n資料為預定時刻表，搭車前請確認官方資訊。`;
}

function render() {
  const area = get('networkComparison');
  area.replaceChildren();
  get('networkRecommend').disabled = !results?.all.arrival.length;
  const tabs = get('mobileResultTabs');
  tabs.hidden = !results;
  for (const button of tabs.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.result === resultCategory));
  }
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
    if (phoneLayout.matches && key !== resultCategory) continue;
    append('h3', title, area);
    const plans = results[key][sort];
    if (!plans.length) {
      append('p', results[key].arrival.length ? '這類方案的成人票價尚未完整。' : '沒有符合條件的班次。', area, 'muted');
    }
    for (const [index, plan] of plans.entries()) {
      const card = append('article', '', area, 'plan');
      append('h4', `第 ${index + 1} 名 · ${formatTime(plan.departure)} → ${formatTime(plan.arrival)}｜${fare(plan.price)}`, card);
      append('p', `全程 ${plan.arrival - plan.departure} 分鐘｜${plan.legs === 1 ? '直達' : `轉乘 ${plan.legs - 1} 次`}`, card, 'plan-metrics');
      displayPlanLines(append('div', '', card, 'plan-lines'), planLines(plan));
      const button = append('button', '套用這組', card);
      button.type = 'button';
      button.addEventListener('click', () => showSelectedPlan(plan));
    }
  }
}

function showSelectedPlan(plan) {
  apply(plan);
  if (phoneLayout.matches) get('networkTrip').scrollIntoView({block: 'start'});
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
  const missing = endpoints.filter(key => !(stationOnly ? selected[key] : points[key])).map(endpointLabel);
  get('searchNetwork').disabled = Boolean(missing.length);
  get('swapStations').disabled = Boolean(missing.length);
  if (stationOnly) {
    get('networkStatus').textContent = missing.length ?
      '請先選擇出發站與抵達站。' : '車站已選好。請按「查詢班次」。';
    return;
  }
  get('networkStatus').textContent = missing.length ?
    `請先確認${missing.join('與')}，再按「查詢班次」。` : '位置已確認。請按「查詢班次」。';
}

function showPointStatus(key) {
  get(key + 'PointStatus').textContent = points[key] ?
    `已確認${endpointLabel(key)}。` : `尚未確認${endpointLabel(key)}。`;
}

function setCoordinates(key) {
  const input = get(key + 'Coordinates');
  points[key] = parseCoordinates(input.value);
  if (input.value.trim() && !points[key]) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
  mapStations[key] = '';
  showPointStatus(key);
  if (stationOnly) return;
  markChanged(true);
  picker?.showPoints(points, Boolean(points.origin && points.destination));
  if (points[key]) loadStationLocations().then(updateCandidates, () => {});
}

function query() {
  clearResults();
  if (!day) return;
  const status = get('networkStatus');
  const date = day.date;
  if (!stationOnly && (!points.origin || !points.destination)) {
    status.textContent = `已載入 ${date} 班次。請先確認出發地與抵達地。`;
  } else if (!stationOnly && (!candidates.origin.length || !candidates.destination.length)) {
    const empty = endpoints.filter(key => !candidates[key].length)
      .map(key => key === 'origin' ? '出發地' : '抵達地').join('、');
    status.textContent = `${empty}直線 5 公里內沒有當天可查的車站，請調整地圖選點。`;
  } else if (!stationOnly && distanceKm(points.origin, points.destination) < 0.01) {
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
          `${date} 沒有符合條件的直達或台鐵＋高鐵轉乘。可調整出發時間或${stationOnly ? '車站' : '地圖選點'}。`;
        render();
        if (phoneLayout.matches) get('networkPlans').scrollIntoView({block: 'start'});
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
  const names = day ? stations : stationDirectory;
  if (stationOnly) {
    const groups = groupStations(names, locations);
    for (const key of endpoints) {
      const select = get(key);
      select.replaceChildren(new Option(groups.length ? `請選擇${key === 'origin' ? '出發站' : '抵達站'}` : '正在載入車站…', ''));
      for (const [county, entries] of groups) {
        const group = document.createElement('optgroup');
        group.label = county;
        for (const {id} of entries) group.append(new Option(stationLabel(id, names), id));
        select.append(group);
      }
      if (!Object.hasOwn(names, selected[key])) selected[key] = '';
      select.value = selected[key];
      select.disabled = !groups.length;
      get(key + 'Info').textContent = '';
    }
    return;
  }
  for (const key of endpoints) {
    const select = get(key), point = points[key];
    candidates[key] = nearbyStations(point, names, locations);
    const list = candidates[key];
    if (!point) select.replaceChildren(new Option(`請先確認${endpointLabel(key)}`, ''));
    else if (!Object.keys(names).length) select.replaceChildren(new Option('請按「查詢班次」載入車站', ''));
    else if (!list.length) select.replaceChildren(new Option(day ? '5 公里內無當天車站' : '5 公里內沒有車站', ''));
    else {
      select.replaceChildren(new Option(`比較範圍內全部 ${list.length} 站`, ''));
      for (const {id, distance} of list) {
        select.append(new Option(`${stationLabel(id, names)}（${distance.toFixed(2)} 公里）`, id));
      }
      if (selected[key] && !list.some(station => station.id === selected[key])) selected[key] = '';
      select.value = selected[key];
    }
    select.disabled = !list.length;
    get(key + 'Info').textContent = point && Object.keys(names).length ?
      `附近 ${list.length} 站${day ? '有當日班次' : '，查詢後依日期核對'}` : '';
  }
}

function setStationMode(direct) {
  if (stationOnly === direct) return;
  stationOnly = direct;
  selected = direct ? directStations : mapStations;
  get('networkLocationEntry').hidden = direct;
  get('stationSearchHelp').hidden = direct;
  get('directStationHelp').hidden = !direct;
  for (const id of ['chooseStations', 'mobileChooseStations']) {
    get(id).textContent = direct ? '改用地圖選點' : '直接選站';
    get(id).setAttribute('aria-pressed', String(direct));
  }
  markChanged(true);
  loadStationLocations().then(() => {
    if (direct === stationOnly) updateCandidates();
  }, () => {
    if (stationOnly) get('networkStatus').textContent = '車站清單讀取失敗，請重新整理網頁後再試。';
  });
}

async function readJson(path) {
  const response = await fetch(path, {cache: 'no-cache'});
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function loadStationLocations() {
  locationRequest ??= readJson('data/station-locations.json').then(data => {
    locations = data;
    stationDirectory = Object.fromEntries(Object.entries(data)
      .filter(([, station]) => station.name)
      .map(([id, station]) => [id, station.name]));
    return data;
  }).catch(error => {
    locationRequest = null;
    throw error;
  });
  return locationRequest;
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
  if (stationOnly ? !selected.origin || !selected.destination : !points.origin || !points.destination) return;
  if (!stationOnly && distanceKm(points.origin, points.destination) < 0.01) {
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
      loadStationLocations(),
    ]);
    if (request !== sequence) return;
    stations = loadedDay.stations;
    locations = stationLocations;
    const mapped = Object.keys(stations).filter(id => hasCoordinates(locations[id]));
    if (!stationOnly && !mapped.length) throw new Error('缺少車站經緯度');
    catalog = fares?.fares ?? {};
    day = loadedDay;
    const chosenStations = {...selected};
    updateCandidates();
    const unavailable = endpoints.filter(key => chosenStations[key] && !selected[key]);
    if (unavailable.length) {
      markChanged();
      get('networkStatus').textContent = `${unavailable.map(endpointLabel).join('、')}原選車站當日無班次，請重新選站後再查詢。`;
      return;
    }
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
for (const id of ['chooseStations', 'mobileChooseStations']) {
  get(id).addEventListener('click', () => setStationMode(!stationOnly));
}
get('mobileResultTabs').addEventListener('click', event => {
  const category = event.target.closest('button')?.dataset.result;
  if (category) {
    resultCategory = category;
    render();
  }
});
phoneLayout.addEventListener('change', render);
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
  if (stationOnly) {
    [selected.origin, selected.destination] = [selected.destination, selected.origin];
    markChanged(true);
    return;
  }
  for (const suffix of ['Coordinates','Term']) {
    const a = get('origin' + suffix), b = get('destination' + suffix);
    [a.value, b.value] = [b.value, a.value];
  }
  [points.origin, points.destination] = [points.destination, points.origin];
  for (const key of endpoints) showPointStatus(key);
  selected.origin = selected.destination = '';
  markChanged(true);
  if (picker) {
    picker.resetPreviews();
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
get('networkRecommend').addEventListener('click', () => showSelectedPlan(results.all.arrival[0]));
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
