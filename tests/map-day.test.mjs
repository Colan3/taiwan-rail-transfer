import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {regularServices, searchMapDay} from '../network.mjs';
import {distanceKm, nearbyStations} from '../station-distance.mjs';

const A = 'TRA:1000', B = 'TRA:1010', C = 'TRA:1020', H = 'THSR:1000',
  F = 'THSR:1020', E = 'TRA:1030', N = 'THSR:0990';
const stations = {[A]:'臺北', [B]:'萬華', [C]:'板橋', [H]:'台北',
  [F]:'桃園', [E]:'樹林', [N]:'南港'};
const train = (op, no, times) => [op, no, '區間', times.map(([id, t]) => [id,t,t])];
const t = (no, times) => train('TRA', no, times);
const h = (no, times) => train('THSR', no, times);
const data = {stations, trains: [
  t('feeder', [[B,'09:00'],[A,'09:08']]),
  t('go-same-operator', [[A,'09:13'],[C,'09:21']]),
  t('direct', [[B,'09:35'],[C,'09:55']]),
  h('too-close', [[H,'09:19'],[F,'09:29']]),
  h('mixed', [[H,'09:20'],[F,'09:31']]),
  h('hsr-direct', [[N,'09:45'],[F,'10:03']]),
]};
const fares = {
  [B+'/'+A+'/區間']: 17,
  [B+'/'+C+'/區間']: 20,
  [H+'/'+F+'/THSR_STANDARD']: 160,
};

test('radius filters precise distance first and ignores stations without usable coordinates', () => {
  const point = {latitude: 24, longitude: 121};
  const locations = {
    [A]: point,
    [B]: {latitude: 24.04494, longitude: 121},
    [C]: {latitude: 24.04501, longitude: 121},
    [H]: {latitude: 24.01, longitude: 121},
    [F]: {latitude: 24.001},
    [E]: {latitude: 24, longitude: '121'},
  };
  assert.ok(distanceKm(point, locations[B]) < 5);
  assert.ok(distanceKm(point, locations[C]) > 5);
  assert.deepEqual(nearbyStations(point, stations, locations).map(x => x.id), [A,H,B]);
  assert.deepEqual(nearbyStations(null, stations, locations), []);
});

test('direct stays single-train; mixed has both operators and respects interchange time', () => {
  const r = searchMapDay(data, [B,N], [C,F], 0, fares);
  assert.deepEqual(r.direct.arrival.map(x => x.ride.number), ['direct','hsr-direct']);
  assert.equal(r.transfer.arrival[0].ride.number, 'feeder');
  assert.equal(r.all.arrival[0].next.ride.number, 'go-same-operator');
  assert.equal(r.transfer.arrival[0].next.ride.number, 'go-same-operator');
  assert.equal(r.transfer.arrival[0].walk, 5);
  const mixed = r.transfer.arrival.find(plan => plan.mask === 3);
  assert.equal(mixed?.next.ride.number, 'mixed');
  assert.equal(mixed.walk, 12);
  assert.equal(r.transfer.price.find(plan => plan.mask === 3)?.price, 177);
  assert.equal(r.direct.price[0].price, 20);
  assert.equal(searchMapDay(data, [B], [F], 541).all.arrival.length, 0);
  assert.equal(searchMapDay(data, [A], [F], 0).all.arrival.length, 0); // do not walk to H and board outside candidates
  assert.equal(searchMapDay(data, [B], [A], 0).transfer.arrival.length, 0);
});

test('a same-operator feeder can connect to a mixed trip', () => {
  const r = searchMapDay({stations, trains: [
    t('one', [[E,'08:00'],[B,'08:15']]),
    t('two', [[B,'08:20'],[A,'08:30']]),
    h('three', [[H,'08:42'],[F,'09:08']]),
  ]}, [E], [F], 0);
  assert.equal(r.transfer.arrival[0].legs, 3);
});

test('same-train overnight arrival is valid; boarding after midnight is not', () => {
  const r = searchMapDay({stations, trains: [
    t('night', [[B,'23:45'],[A,'23:58'],[C,'00:20']]),
    h('tomorrow-onboard', [[N,'23:56'],[H,'00:10'],[F,'00:35']]),
  ]}, [B,H], [C,F], 0);
  assert.equal(r.direct.arrival[0].arrival, 1460);
  assert.equal(r.direct.arrival.length, 1);
  assert.equal(r.transfer.arrival.length, 0);
});

test('real network data and seeded coordinates cover all stations', () => {
  const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url)));
  const files = '../data/network/';
  const day = regularServices(read(files+'2026-11-29.json'));
  const locations = read('../data/station-locations.json');
  for (const id of Object.keys(day.stations)) {
    assert.ok(Number.isFinite(locations[id]?.longitude), id);
  }
  const a = nearbyStations(locations['TRA:3300'], day.stations, locations).map(s => s.id);
  const b = nearbyStations(locations['TRA:1000'], day.stations, locations).map(s => s.id);
  const result = searchMapDay(day, a, b, 17 * 60);
  assert.ok(result.direct.arrival.length > 0);
  assert.ok(result.transfer.arrival.length > 0);
  for (const plan of result.all.arrival) {
    assert.ok(a.includes(plan.ride.from));
    assert.ok(b.includes(plan.destination));
  }
});

test('all-TRA: the November 29 集集 to 斗六 connection through 二水 is eligible', () => {
  const origin = 'TRA:3434', interchange = 'TRA:3430', destination = 'TRA:3470';
  const day = regularServices(JSON.parse(readFileSync(new URL('../data/network/2026-11-29.json', import.meta.url))));
  const r = searchMapDay(day, [origin], [destination], 7 * 60);
  for (const ranking of [r.all, r.transfer]) {
    const plan = ranking.arrival[0];
    assert.equal(plan.ride.number, '2704');
    assert.equal(plan.ride.departure, 7 * 60 + 18);
    assert.equal(plan.ride.to, interchange);
    assert.equal(plan.next.ride.from, interchange);
    assert.equal(plan.next.ride.number, '3157');
    assert.equal(plan.arrival, 8 * 60 + 23);
    assert.equal(plan.legs, 2);
  }
  assert.equal(r.direct.arrival.length, 0);
});

test('single-train TRA continuations survive pruning of faster multi-leg suffixes', () => {
  const r = searchMapDay({stations, trains: [
    t('feeder', [[E,'08:50'],[A,'09:00']]),
    t('local-1', [[A,'09:05'],[B,'09:12']]),
    t('local-2', [[A,'09:06'],[B,'09:13']]),
    t('local-3', [[A,'09:07'],[B,'09:14']]),
    t('connector-1', [[B,'09:20'],[C,'09:27']]),
    t('connector-2', [[B,'09:21'],[C,'09:28']]),
    t('connector-3', [[B,'09:22'],[C,'09:29']]),
    t('no-extra-change', [[A,'09:40'],[C,'10:08']]),
  ]}, [E], [C], 0);
  assert.equal(r.transfer.arrival.length, 1);
  assert.equal(r.transfer.arrival[0].next.ride.number, 'no-extra-change');
  assert.equal(r.transfer.arrival[0].legs, 2);
});

test('HSR-only results still require one train', () => {
  const r = searchMapDay({stations, trains: [
    h('first', [[N,'09:00'],[H,'09:15']]),
    h('second', [[H,'09:20'],[F,'09:35']]),
  ]}, [N], [F], 0);
  assert.equal(r.all.arrival.length, 0);
});
