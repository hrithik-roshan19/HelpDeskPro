import { median } from '../src/server/services/engineerPerformance.ts';
﻿import test from 'node:test';
import assert from 'node:assert/strict';
import { isLystlocLiveAuthorized, LiveLystlocHttpTransport, parseSiteVisitsDetailed, SimulatedLystlocTransport } from '../src/server/integrations/lystlocClient.ts';
import { isWithinIstWorkingHours } from '../src/server/services/mapsTrackingService.ts';

const day = '2026-12-16';
const checkin = { in_time: day + ' 10:20:30', in_latitude: '29', in_longitude: '78' };
const data = { responseCode: 1, response: [{ emp_id: 'A', logins: [{ ...checkin, checkins: [
  checkin, checkin, { ...checkin, in_time: day + ' 10:31:00', in_latitude: 91 },
] }] }, { emp_id: 'B', logins: [checkin] }] };

test('IST site events only, duplicate, invalid latitude and attendance excluded', async () => {
  assert.deepEqual(await new SimulatedLystlocTransport(data).day(day),
    [{ lystlocId: 'A', latitude: 29, longitude: 78, recordedAt: day + 'T04:50:30.000Z' }]);
  await assert.rejects(new SimulatedLystlocTransport({}).day(day), /Invalid Lystloc/);
});
test('Reference contract via injected transport only, transient recovery and non-retryable failures', async () => {
  for (const status of [401, 403, 429]) {
    let calls = 0;
    const client = new LiveLystlocHttpTransport(async () => {
      calls++;
      return new Response('sensitive', { status, headers: { 'retry-after': '60' } });
    }, 'fixture');
    await assert.rejects(client.day(day), { message: 'Lystloc request failed (' + status + ')' });
    assert.equal(calls, 1);
  }
  let attempts = 0;
  const client = new LiveLystlocHttpTransport(async (url, options) => {
    assert.equal(url, 'https://api.lystloc.com/v1.1/checkins/day');
    assert.equal(options?.redirect, 'error');
    assert.ok(options?.signal);
    assert.equal(JSON.parse(String(options.body)).api_key, 'fixture');
    if (++attempts === 1) throw new DOMException('secret', 'TimeoutError');
    if (attempts === 2) return new Response('', { status: 429 });
    return Response.json(data);
  }, 'fixture');
  assert.equal((await client.day(day)).length, 1);
  assert.equal(attempts, 3);
});

test('Performance medians exclude invalid times and suppress small samples', () => {
  assert.equal(median([1, 2, 3, 4, NaN, -1]), null);
  assert.equal(median([1, 2, 3, 4, 100]), 3);
  assert.equal(median([1, 2, 3, 4, 5, 100]), 3.5);
});

test('Working hours IST (Mon-Sat 09:15-18:15) and detailed Lystloc employee parser', () => {
  // 2026-12-16 is Wednesday
  assert.equal(isWithinIstWorkingHours(new Date('2026-12-16T10:30:00+05:30')), true);
  assert.equal(isWithinIstWorkingHours(new Date('2026-12-16T22:00:00+05:30')), false);
  // 2026-12-13 is Sunday
  assert.equal(isWithinIstWorkingHours(new Date('2026-12-13T11:00:00+05:30')), false);

  const detailed = parseSiteVisitsDetailed({
    responseCode: 1,
    response: [{ emp_id: '0020', name: 'Test Tech', phone_number: '9999999999', logins: [{ ...checkin, checkins: [checkin] }] }],
  }, day);
  assert.equal(detailed.employees.length, 1);
  assert.equal(detailed.employees[0]?.empId, '0020');
  assert.equal(detailed.employees[0]?.checkinCount, 1);
  assert.equal(Object.hasOwn(detailed.employees[0]!, 'phone_number'), false);

  const prevMode = process.env.LYSTLOC_MODE;
  const prevAuth = process.env.LYSTLOC_LIVE_AUTHORIZED;
  const prevKey = process.env.LYSTLOC_API_KEY;
  process.env.LYSTLOC_MODE = 'live-readonly';
  process.env.LYSTLOC_LIVE_AUTHORIZED = 'false';
  process.env.LYSTLOC_API_KEY = 'abc';
  assert.equal(isLystlocLiveAuthorized(), false);
  process.env.LYSTLOC_LIVE_AUTHORIZED = 'true';
  assert.equal(isLystlocLiveAuthorized(), true);
  if (prevMode === undefined) delete process.env.LYSTLOC_MODE; else process.env.LYSTLOC_MODE = prevMode;
  if (prevAuth === undefined) delete process.env.LYSTLOC_LIVE_AUTHORIZED; else process.env.LYSTLOC_LIVE_AUTHORIZED = prevAuth;
  if (prevKey === undefined) delete process.env.LYSTLOC_API_KEY; else process.env.LYSTLOC_API_KEY = prevKey;
});
