import { median } from '../src/server/services/engineerPerformance.ts';
﻿import test from 'node:test';
import assert from 'node:assert/strict';
import { LiveLystlocHttpTransport, SimulatedLystlocTransport } from '../src/server/integrations/lystlocClient.ts';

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
