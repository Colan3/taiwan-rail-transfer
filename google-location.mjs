import {hasCoordinates} from './station-distance.mjs';

const pair = /^([+-]?\d+(?:\.\d+)?)\s*[,，]\s*([+-]?\d+(?:\.\d+)?)$/;
export function parseCoordinates(value) {
  const match = pair.exec(value.trim());
  if (!match) return null;
  const point = {latitude: Number(match[1]), longitude: Number(match[2])};
  return hasCoordinates(point) ? point : null;
}

export function mapsSearchUrl(term) {
  const url = new URL('https://www.google.com/maps/search/');
  url.searchParams.set('api', '1');
  url.searchParams.set('query', term.trim());
  return url.href;
}

export function loadGoogle(key) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const callback = 'railGoogleReady';
    const timer = setTimeout(fail, 18000);
    function fail() {
      clearTimeout(timer);
      delete window[callback];
      reject(new Error('Google Maps unavailable'));
    }
    // Retain the auth handler after the async loader callback; invalid keys
    // can be reported after the script itself has loaded.
    window.gm_authFailure = () => {
      fail();
      window.dispatchEvent(new Event('rail-google-auth-failure'));
    };
    window[callback] = () => {
      clearTimeout(timer);
      delete window[callback];
      resolve(window.google.maps);
    };
    const url = new URL('https://maps.googleapis.com/maps/api/js');
    url.search = new URLSearchParams({
      key, loading: 'async', callback, v: 'weekly', language: 'zh-TW', region: 'TW',
    });
    script.async = true;
    script.src = url.href;
    script.onerror = fail;
    document.head.append(script);
  });
}

// Places previews center the Google map only. The rail engine receives an
// explicit user-selected map point (or coordinates the user enters), not a
// Places API result. No place data or coordinates are written to storage.
export async function createGooglePicker({key, mapHost, onPoint, onStatus, onTarget, onPreview}) {
  const maps = await loadGoogle(key);
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Google Maps libraries unavailable')), 10000);
  });
  const [{Map, Circle}, {PlaceAutocompleteElement}, {LatLngBounds}] = await Promise.race([
    Promise.all([maps.importLibrary('maps'), maps.importLibrary('places'), maps.importLibrary('core')]),
    timeout,
  ]).finally(() => clearTimeout(timer));
  const map = new Map(mapHost, {
    zoom: 8, center: {lat: 23.8, lng: 120.95}, fullscreenControl: true,
    mapTypeControl: false, streetViewControl: false, clickableIcons: false,
    gestureHandling: 'cooperative',
  });
  let target = 'origin', revision = 0, circles = [];
  const previews = {};
  const label = side => side === 'origin' ? '出發地' : '抵達地';
  const pick = (latlng) => {
    if (!latlng) return;
    revision++;
    onPoint(target, {latitude: latlng.lat(), longitude: latlng.lng()});
  };
  map.addListener('click', event => pick(event.latLng));
  function addField(side, host) {
    const field = new PlaceAutocompleteElement({
      includedRegionCodes: ['tw'],
      placeholder: `輸入${label(side)}的地名、地址或地標`,
      description: `Google 地點搜尋：${label(side)}`,
    });
    field.setAttribute('aria-label', `Google 搜尋${label(side)}`);
    field.addEventListener('gmp-select', async ({placePrediction}) => {
      const latest = ++revision;
      delete previews[side];
      onPreview(side);
      try {
        const place = placePrediction.toPlace();
        await place.fetchFields({fields: ['location']});
        if (latest !== revision) return;
        if (!place.location) throw Error();
        previews[side] = place.location;
        target = side;
        onTarget(side);
        map.setCenter(place.location);
        map.setZoom(16);
        onStatus(`已定位${label(side)}附近。請點 Google 地圖確認位置。`, side);
      } catch {
        if (latest === revision) onStatus('Google 無法定位該地點，請重新選取或輸入座標。');
      }
    });
    field.addEventListener('gmp-error', () => onStatus('Google 地點搜尋暫時無法使用，可改用座標。'));
    host.append(field);
  }
  return {
    addField,
    setTarget(side) {
      revision++;
      target = side;
      if (previews[side]) {
        map.setCenter(previews[side]);
        map.setZoom(16);
      }
      mapHost.scrollIntoView({block: 'center'});
    },
    resetPreviews() {
      revision++;
      delete previews.origin;
      delete previews.destination;
    },
    showPoints(points, fit = false) {
      for (const circle of circles) circle.setMap(null);
      circles = [];
      if (typeof Circle !== 'function') return;
      const bounds = new LatLngBounds();
      for (const [side, point] of Object.entries(points)) {
        if (!point) continue;
        const center = {lat: point.latitude, lng: point.longitude};
        const color = side === 'origin' ? '#075b95' : '#ab4420';
        for (const [radius, fillOpacity, strokeWeight] of [[5000, .10, 2], [60, .95, 3]]) {
          circles.push(new Circle({map, center, radius, clickable: false, fillColor: color,
            fillOpacity, strokeColor: color, strokeWeight}));
        }
        bounds.extend(center);
      }
      if (fit && points.origin && points.destination) map.fitBounds(bounds, 35);
    },
  };
}
