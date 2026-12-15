// The plan stays in the runner's private temporary directory. Never include a
// submission body, contact details or credentials in it. The push may fail,
// so do not mark a queued submission as published from the build step.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export function publicationPlan(writes, snapshots) {
  const versions = new Map(snapshots.map(d => [d.id, d.updateTime]));
  return writes.map(([id, patch]) => {
    const { seconds, nanoseconds } = versions.get(id);
    if (patch.status === 'published' && !patch.publishedId) throw new Error('Missing published job ID');
    if (!['published', 'removed'].includes(patch.status)) throw new Error('Unexpected publication status');
    return { id, seconds, nanoseconds, publishedId: patch.publishedId || null };
  });
}

export async function finishPublication(db, plan) {
  let applied = 0;
  // A concurrent edit, file transfer, or withdrawal belongs to the next
  // run. Transactions recheck the version on retry and never overwrite it.
  for (let i = 0; i < plan.length; i += 200) {
    const group = plan.slice(i, i + 200);
    applied += await db.runTransaction(async tx => {
      const current = await tx.getAll(...group.map(item => db.collection('jobSubmissions').doc(item.id)));
      let changed = 0;
      for (const [j, doc] of current.entries()) {
        const { id, seconds, nanoseconds, publishedId } = group[j];
        if (!doc.exists || doc.id !== id || doc.updateTime.seconds !== seconds ||
            doc.updateTime.nanoseconds !== nanoseconds) continue;
        if (doc.data().status !== (publishedId ? 'queued' : 'withdrawn')) continue;
        tx.update(doc.ref, publishedId
          ? { status: 'published', publishedId, publishedAt: new Date() }
          : { status: 'removed', removedAt: new Date() });
        changed++;
      }
      return changed;
    });
  }
  return applied;
}

export async function stageOrFinish(db, writes, snapshots, report) {
  const plan = publicationPlan(writes, snapshots);
  if (!report) return finishPublication(db, plan);
  // Overwrite on every retry, even if the second run has nothing to stamp.
  await writeFile(report + '.jobs', JSON.stringify(plan), { mode: 0o600 });
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = process.env.OA_CHANGE_REPORT;
  if (!report || !process.argv.includes('--published')) throw new Error('Requires successful publication');
  const plan = await readFile(report + '.jobs', 'utf8').then(JSON.parse).catch(err => {
    if (err.code === 'ENOENT' && !process.env.FIREBASE_SERVICE_ACCOUNT) return [];
    throw err;
  });
  if (plan.length) {
    const { firestore } = await import('./_mail.mjs');
    const count = await finishPublication(await firestore(), plan);
    console.log('Job statuses confirmed after publication:', count, 'of', plan.length);
  }
}
