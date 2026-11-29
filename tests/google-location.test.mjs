import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mapsSearchUrl, parseCoordinates} from '../google-location.mjs';

test('valid decimal coordinates from Google Maps and no term or URL guessing', () => {
  assert.deepEqual(parseCoordinates(' 24.6857, 120.8800 '), {latitude: 24.6857, longitude: 120.88});
  assert.deepEqual(parseCoordinates('25.0479，121.5171'), {latitude: 25.0479, longitude: 121.5171});
  for (const bad of ['竹南','https://maps.app.goo.gl/x','25.1, 190','91, 120','24, 120, 2','']) {
    assert.equal(parseCoordinates(bad),null);
  }
});
test('official Google Maps search URL encodes the name without issuing a request', () => {
  const u = new URL(mapsSearchUrl(' 竹南運動公園 & 公車站 '));
  assert.equal(u.origin,'https://www.google.com');
  assert.equal(u.pathname,'/maps/search/');
  assert.equal(u.searchParams.get('api'),'1');
  assert.equal(u.searchParams.get('query'),'竹南運動公園 & 公車站');
});
