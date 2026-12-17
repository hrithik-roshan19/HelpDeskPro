import { median } from '../src/server/services/engineerPerformance.ts';
﻿import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isLystlocLiveAuthorized,
  isLystlocLiveGpsEnabled,
  LiveLystlocHttpTransport,
  LystlocProviderError,
  parseLystlocLocalTime,
  parseLystlocUtcTime,
  parseSiteVisitsDetailed,
  SimulatedLystlocTransport,
  visitsOfEmployee,
} from '../src/server/integrations/lystlocClient.ts';
import { buildAttendanceDay } from '../src/server/services/lystlocFieldService.ts';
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

test('Upstream 4753d79/03e668e/50d67d0: Lystloc time formats, top-level visits, attendance & lt_record emp_id', async () => {
  assert.deepEqual(parseLystlocLocalTime('16-12-2026 02:35 PM', day), { day: '2026-12-16', time: '14:35:00' });
  assert.deepEqual(parseLystlocLocalTime('09:15 AM', day), { day, time: '09:15:00' });
  assert.equal(parseLystlocUtcTime('2026-12-16 04:30:00')?.toISOString(), '2026-12-16T04:30:00.000Z');

  const topAndNested = visitsOfEmployee({
    emp_id: 'E1',
    logins: [{ checkins: [{ in_time: `${day} 10:00:00`, in_latitude: 29.1, in_longitude: 78.1 }] }],
    checkins: [
      { in_time: `${day} 10:00:00`, in_latitude: 29.1, in_longitude: 78.1 },
      { in_time: `${day} 11:30:00`, out_time: `${day} 12:15:00`, in_latitude: 29.2, in_longitude: 78.2 },
    ],
  });
  assert.equal(topAndNested.length, 2);

  const built = buildAttendanceDay(
    {
      emp_id: 'E1',
      name: 'Field Tech',
      phone_number: '9999999999',
      attendance: 'Present',
      logins: [{ in_time: `${day} 09:30:00`, checkins: topAndNested }],
    },
    day,
    new Map([['C1', 'Acme']]),
    Date.parse(`${day}T13:00:00+05:30`),
  );
  assert.equal(built.status, 'Present');
  assert.equal(built.lystlocStatus, 'Present');
  assert.equal(built.visitCount, 2);
  assert.equal(Object.hasOwn(built.raw, 'phone_number'), false);

  const seenBodies: Record<string, unknown>[] = [];
  const transport = new LiveLystlocHttpTransport(
    (async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      seenBodies.push(body);
      if (!body.emp_id) {
        return new Response(JSON.stringify({ responseCode: 0, responseMessage: 'Invalid Input' }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          responseCode: 1,
          response: [{ emp_id: body.emp_id, name: 'Tech', latitude: 30.31, longitude: 78.03, last_seen_utc: '2026-12-16 05:00:00', short_address: 'Dehradun' }],
        }),
        { status: 200 },
      );
    }) as typeof fetch,
    'test-key',
  );
  await assert.rejects(transport.liveTracking(), LystlocProviderError);
  assert.equal(seenBodies[0]?.emp_id, '');
  assert.equal(seenBodies.some(b => !('timezone' in b)), true);
  const one = await transport.liveTracking('E1');
  assert.equal(one.length, 1);
  assert.equal(one[0]?.shortAddress, 'Dehradun');

  // Upstream 98f9eb2 attendance codes + LYSTLOC_LIVE_GPS_ENABLED gate (use today IST so past-day auto-checkout does not trigger)
  const todayIst = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  assert.equal(buildAttendanceDay({ emp_id: 'E2', attendance: 'P' }, todayIst, new Map()).status, 'Present');
  assert.equal(buildAttendanceDay({ emp_id: 'E3', attendance: 'HD' }, todayIst, new Map()).status, 'Present');
  assert.equal(buildAttendanceDay({ emp_id: 'E4', attendance: 'A' }, todayIst, new Map()).status, 'Absent');
  assert.equal(isLystlocLiveGpsEnabled(), false);
});
