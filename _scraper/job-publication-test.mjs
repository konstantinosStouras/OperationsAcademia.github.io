import assert from 'node:assert/strict';
import { mkdtemp, readFile, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stageOrFinish, finishPublication } from './job-publication.mjs';

const version = { seconds: 123, nanoseconds: 45 };
const snap = (id, status, updateTime = version) => ({
  id, exists: true, updateTime, ref: id, data: () => ({ status, note: 'private' }),
});
const original = [snap('new','queued'), snap('down','withdrawn'), snap('edited','queued'),
  snap('cancelled','queued'), snap('restored','withdrawn')];
const current = [original[0], original[1], snap('edited','queued',{ ...version, nanoseconds: 46 }),
  snap('cancelled','withdrawn'), snap('restored','queued')];
const writes = original.map(d => [d.id, d.data().status === 'queued'
  ? { status: 'published', publishedId: d.id + '-2' } : { status: 'removed' }]);
const calls = [];
const db = {
  collection(name) { assert.equal(name, 'jobSubmissions'); return { doc: id => id }; },
  runTransaction: fn => fn({
    getAll: async (...ids) => ids.map(id => current.find(d => d.id === id)),
    update: (id, patch) => calls.push([id, patch.status, patch.publishedId]),
  }),
};
const dir = await mkdtemp(join(tmpdir(), 'oa-job-check-'));
try {
  const report = join(dir, 'report');
  await stageOrFinish(db, writes, original, report);
  assert.deepEqual(calls, [], 'an uncommitted build must not change any statuses');
  const raw = await readFile(report + '.jobs', 'utf8');
  assert(!raw.includes('private'));
  assert.equal(await finishPublication(db, JSON.parse(raw)), 2);
  assert.deepEqual(calls, [['new', 'published', 'new-2'], ['down', 'removed', undefined]]);
  await stageOrFinish(db, [], [], report);
  assert.equal(await readFile(report + '.jobs', 'utf8'), '[]', 'a retry replaces the old plan');
  const workflow = await readFile(new URL('../.github/workflows/oa-jobs-build.yml', import.meta.url), 'utf8');
  assert(workflow.indexOf('node _scraper/job-publication.mjs --published') > workflow.indexOf('git push origin'));
} finally {
  await unlink(join(dir, 'report.jobs'));
  await rmdir(dir);
}
console.log('Job statuses: failed builds, retry, edit, withdrawal and restore races passed.');
