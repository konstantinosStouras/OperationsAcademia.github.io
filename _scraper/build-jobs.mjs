#!/usr/bin/env node
/* ---------------------------------------------------------------------------
   Operations Academia — publish queued job postings into v2/data/jobs.json.

   The live half of the pipeline that replaced Awesome Tables:

       post-a-job.html  ->  Firestore jobSubmissions  ->  THIS  ->  data/jobs.json
                                                                      |
                                              jobs.html lazy-loads it -+

   Run by .github/workflows/oa-jobs-build.yml on a schedule. It is a NO-OP
   until FIREBASE_SERVICE_ACCOUNT is set, so it can be committed and scheduled
   before the Firebase project exists — the same discipline /lit/'s mailers use.

   It writes the dataset BEFORE stamping Firestore. If the run dies in between,
   the next run simply re-publishes the same rows (mergeRows replaces by
   reference, so this is idempotent) — whereas stamping first could lose a
   posting entirely.

   Modes:
     --dry-run    do everything, write nothing, print the diff
     --scan       report what is queued and exit
     --selftest   offline checks, no network, no credentials
     --heal-names re-apply the name canon to the committed data/jobs.json,
                  offline — run it in the same change as a new alias
   --------------------------------------------------------------------------- */

import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileSubmissionUpload } from './drive-retention.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { retireJobs } from './job-retention.mjs';

import {
  rowFromSubmission, mergeRows, buildMeta, serialise, publicRow, displayOrder, assignIds, healPlace,
  stripRowEmails, withMarketYears, withCountries,
  healReviewDate,
  marketYear, marketYearReview, inCurrentMarket, collectChanges, renderChangesHtml, postedBy,
  ownerTag,
  universitiesLink, ownUniversitiesLink,
  MIRROR_STATUS, sheetMirrorDoc, mirrorDiffers, sheetHandover, removalSpecs, buildOwned,
  specMatches, suppressedBySource,
} from './jobs-model.mjs';
import { SOURCE as SHEET_SOURCE, backdatedDeadlines } from './jobmarket-sheet.mjs';
import { SOURCE as POMS_SOURCE } from './poms.mjs';
import { COLLECTION as REVIEW_COL, approvedRow, findAdvertRepeats } from './jobreview.mjs';
import { buildVocab, serialiseVocab, SCHOOLS, campusCountries, healCountry, memberVocabRows } from './vocab.mjs';
import { memberUniversities } from './directory-model.mjs';
import { adminUids } from './_mail.mjs';
import { ADMIN_EMAILS } from './build-candidate-stats.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(HERE, '..', 'data');
const JOBS = path.join(DATA, 'jobs.json');
const META = path.join(DATA, 'jobs-meta.json');
/* The postings whose stored season disagrees with their own apply-by dates.
   A REPORT, not a decision — see the write below. */
const YEARCHECK = path.join(DATA, 'jobs-yearcheck.json');
const VOCAB = path.join(DATA, 'vocab.json');
/* The name corrections the maintainer has APPROVED from posters' suggestions
   (Firestore `nameFixes`, reviewed on admin-area.html). Served, because the
   posting form applies the same overlay to its own preview; holds names only,
   never who suggested them — nothing under data/ may carry an e-mail. */
const FIXES = path.join(DATA, 'name-fixes.json');
/* The maintainer's job market tracking sheet, read by sync-jobmarket-sheet.mjs
   into rows of exactly this file's shape. It is a SECOND source of postings,
   beside the database — see the block in main() that merges it. */
const SHEET = path.join(DATA, 'jobmarket.json');
/* The site's own Universities directory (data/universities.json, imported from
   the maintainer's universities sheet by import-legacy-tables.mjs). The posting
   form's cascading pickers read it through vocab.json: it is what knows which
   school a department sits in at a university that has never posted here. */
const DIRECTORY = path.join(DATA, 'universities.json');
/* The universities registered members are at that nothing else lists, written
   by affiliations.mjs. They join the posting form's university list (owner,
   2026-10-01: "and job posting drop down university name too"), each as a
   directory row with no count, and only where no posting or directory row
   already names the place. */
const MEMBERS = path.join(DATA, 'member-universities.json');

async function withMembers(rows, directoryRows) {
  const names = memberUniversities(await readJson(MEMBERS, null));
  return [...directoryRows, ...memberVocabRows(names, rows, directoryRows)];
}

/* The world's operations and supply chain schools, as a directory. A curated
   MODULE rather than rows in data/universities.json, because that file is
   rebuilt wholesale from the maintainer's sheet by import-legacy-tables.mjs —
   rows added to it by hand would vanish the next time it is dispatched. */
const require = createRequire(import.meta.url);

function institutionSeed() {
  /* BOTH curated modules: the seed of the world's operations schools AND the
     OM list's departments (owner, 2026-08-24 — "the form during job posting
     is populated from the universities we list in our full database"). The
     OM rows carry the departments the seed missed, so the cascade offers
     them; buildVocab reads only the three names, so deptUrl is inert here. */
  const out = [];
  for (const mod of ['../assets/oa-institutions.js', '../assets/oa-omlist.js']) {
    try {
      out.push(...require(mod).directoryRows());
    } catch (e) {
      // never a reason to fail a publish: without it the form simply offers less
      warn(mod.replace('../', '') + ' could not be read (' + e.message + ') — the '
         + 'posting form will offer that much less.');
    }
  }
  return out;
}

const argv = new Set(process.argv.slice(2));
const DRY = argv.has('--dry-run');
const SCAN = argv.has('--scan');

/* ------------------------------------------------------------------ helpers */

const log = (...a) => console.log(...a);
const warn = (...a) => console.log('::warning::' + a.join(' '));

/** Two vocabularies with the same names in them — `generated` aside, which
    moves on every run and would otherwise commit an identical file daily. */
function sameVocab(a, b) {
  if (!a || !b) return false;
  const bare = (v) => JSON.stringify({ ...v, generated: '' });
  return bare(a) === bare(b);
}

async function readJson(file, fallback) {
  if (!existsSync(file)) return fallback;
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (e) {
    warn(`could not parse ${path.basename(file)} (${e.message}) — starting from empty`);
    return fallback;
  }
}

/** jobs.json, strictly. An UNREADABLE dataset must abort the run, not stand in
    for an empty one: before the migration has run, the orphan-carry below is
    the only thing keeping the file's rows alive, and a parse error read as []
    means no orphans — the whole back-catalogue silently dropped from the next
    write, with every gate still green. A missing file is genuinely empty. */
async function readJobsStrict(file) {
  if (!existsSync(file)) return [];
  return JSON.parse(await readFile(file, 'utf8'));   // a SyntaxError kills the run, loudly
}

/* ------------------------------------------------------------------ firebase */

/** The Admin SDK, or null when this environment has no credentials. */
async function firestore() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw || !raw.trim()) return null;

  let creds;
  try {
    creds = JSON.parse(raw);
  } catch {
    // the secret is commonly pasted base64-encoded
    try {
      creds = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
    } catch {
      warn('FIREBASE_SERVICE_ACCOUNT is set but is neither JSON nor base64 JSON');
      return null;
    }
  }

  let admin;
  try {
    admin = await import('firebase-admin');
  } catch {
    warn('firebase-admin is not installed — run `npm i firebase-admin` in the workflow');
    return null;
  }
  const app = admin.default || admin;
  if (!app.apps.length) {
    app.initializeApp({ credential: app.credential.cert(creds) });
  }
  return app.firestore();
}

/** The default Storage bucket, or null. Callers treat null as "skip". */
async function storageBucket() {
  let admin;
  try { admin = await import('firebase-admin'); } catch { return null; }
  const app = admin.default || admin;
  if (!app.apps.length) return null;
  try {
    return app.storage().bucket('operations-academia.firebasestorage.app');
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------- uploads */

/* Returns what it WROTE, per document id, so the build can lay it over the
   snapshot it holds: `live` was read before this ran, and a QuerySnapshot
   does not see its own later updates — without the overlay the link filed
   here reached the served file one build later, and a CV replacement (whose
   old link the form blanks) published the profile with no CV for ~20 min. */
const ADVERT_SLOT = {
  url: 'adUrl', driveId: 'adDriveId', path: 'adUploadPath', name: 'adUploadName',
  type: 'adUploadType', size: 'adUploadSize',
};

async function transferUploads(db, live, { now }) {
  const patched = new Map();
  const pending = live.filter((d) => {
    const v = d.data() || {};
    return v.adUploadPath && !v.adUrl;
  });
  if (!pending.length) return patched;

  let drive, folders;
  try {
    drive = await import('./drive-upload.mjs');
    folders = await import('./drive-folders.mjs');
  } catch (e) {
    warn(`advert uploads: could not load the Drive client (${e.message}) — left for the next run`);
    return patched;
  }

  if (drive.missingCredentials().length) {
    warn(`advert uploads: ${pending.length} waiting, but ` +
      `${drive.missingCredentials().join(', ')} not set — left for the next run`);
    return patched;
  }

  const bucket = await storageBucket();
  if (!bucket) {
    warn('advert uploads: no Storage bucket available — left for the next run');
    /* `patched`, like every other path out of this function. A bare `return`
       here is defended only by the caller's `|| new Map()`; a second caller,
       or dropping that guard, turns it into a TypeError on `filed.get(...)`. */
    return patched;
  }

  /* through the file's own readJson, because the block above this function
     says three times over that it is WHOLLY NON-FATAL — and an unguarded
     JSON.parse here rejects main() and commits nothing at all, which is the
     one thing the promise forbids. A conflict marker left by a rebase or a
     truncated write is exactly the corruption data/jobmarket.json is already
     read defensively for. */
  const config = await readJson(path.join(DATA, 'drive-folders.json'), null);
  if (!config) {
    warn('advert uploads: drive-folders.json could not be read — left for the next run');
    return patched;
  }
  const year = marketYear(now);

  let token;
  try {
    token = await drive.accessToken();
  } catch (e) {
    warn(`advert uploads: ${e.message} — left for the next run`);
    return patched;
  }

  /* AND THE MAINTAINER'S OWN UIDS. A Storage path is `uploads/{the
     UPLOADER's uid}/...`, so when the maintainer attaches an advert while
     correcting somebody else's posting, the uid in the path is theirs and
     not the document's. Checked against the poster alone, the file was
     cleared with a warning in a log nobody reads and the advert silently
     never published. An empty set is the old behaviour exactly. */
  const admins = await adminUids(ADMIN_EMAILS);

  for (const d of pending) {
    const v = d.data();
    try {
      /* The path is checked against the shape the Storage rules enforce
         (uploads/{uid}/{kind}/{name}) rather than trusted: the document field
         is client-writable, and an arbitrary path here would let a poster
         exfiltrate any object the service account can read into a public
         Drive link. */
      const m = /^uploads\/([^/]+)\/(jobs|candidates)\/([^/]+)$/.exec(String(v.adUploadPath));
      if (!m) {
        warn(`advert uploads: ${v.ref || d.id} has a malformed path — cleared`);
        await d.ref.update({ adUploadPath: null, adUploadName: null, adUploadType: null, adUploadSize: null });
        continue;
      }
      if (v.uid && m[1] !== v.uid && !admins.has(m[1])) {
        warn(`advert uploads: ${v.ref || d.id} path belongs to neither its poster nor the maintainer — cleared`);
        await d.ref.update({ adUploadPath: null, adUploadName: null, adUploadType: null, adUploadSize: null });
        continue;
      }

      const file = bucket.file(v.adUploadPath);
      const [bytes] = await file.download();

      const name = drive.driveFileName({
        posted: (v.createdAt && v.createdAt.toDate
          ? v.createdAt.toDate() : now).toISOString().slice(0, 10),
        institution: v.institution,
        department: v.department || [v.school, v.unit].filter(Boolean).join(', '),
        ref: v.ref,
        original: v.adUploadName || m[3],
      });

      const patch = await fileSubmissionUpload(db, d, ADVERT_SLOT, {
        token,
        folderId: folders.folderFor(config, year, m[2]),
        resourceKey: folders.resourceKeyHeader(config, year, m[2]),
        name,
        bytes,
        contentType: v.adUploadType || 'application/pdf',
      });

      if (!patch) continue;
      patched.set(d.id, patch);
      await file.delete().catch(() => {});

      log(`  filed advert for ${v.ref || d.id}`);
    } catch (e) {
      warn(`advert uploads: ${v.ref || d.id}: ${e.message} — left for the next run`);
    }
  }
  return patched;
}

/* ---------------------------------------------------------------------- main */

/* ------------------------------------------- the tracking sheet's mirrors

   Keeps one inert document per workbook row, so the maintainer has an Edit
   button on every posting the site shows. See jobs-model.mjs above
   `sheetMirrorDoc` for what a mirror is and why the status alone carries the
   hand-over.

   THREE RULES, and the reasoning for each:

   CREATE only where nothing exists. The document id is the row's own id — the
   same convention migrate-to-firestore.mjs uses, so a posting that is later
   migrated is the same document rather than a second one — and an id is
   reused only after a `get()` proves it free. A blind `set()` would overwrite
   whatever happened to share the id, which for this collection means somebody
   else's advertisement.

   REFRESH only a mirror. The workbook goes on maintaining a posting nobody has
   edited, so a mirror is rewritten whenever the row moved under it. A document
   with any other status has been taken over and is never touched: that is the
   hand-over, and rewriting it would be the sheet reverting the maintainer's
   own edit — exactly the failure that retired the old form-sheet sync.

   DELETE a mirror whose row has left the workbook. Nothing published depends
   on it (an unedited row publishes from the sheet), so it is pure litter, and
   leaving it would put an Edit button on a posting that is no longer there. */
export async function syncSheetMirrors(col, sheetRows, mirrorDocs, claimed, { now = new Date() } = {}) {
  const mirrors = new Map();
  for (const d of mirrorDocs) mirrors.set(d.data().sheetId || d.id, d);

  let created = 0, refreshed = 0, deleted = 0, skipped = 0;

  for (const row of sheetRows) {
    if (claimed.has(row.id)) continue;                 // taken over; not ours to touch
    const id = String(row.id || '');
    // Firestore ids may not contain '/', which a row id never does (it is a
    // slug and a date) — checked rather than assumed, as the migration does.
    if (!/^[A-Za-z0-9._~-]+$/.test(id)) { skipped++; continue; }

    const fresh = sheetMirrorDoc(row, { now });
    const have = mirrors.get(row.id);

    if (have) {
      if (mirrorDiffers(have.data(), fresh)) {
        await col.doc(have.id).set(fresh);
        refreshed++;
      }
      continue;
    }

    /* Nothing mirrors this row yet. The id may still be in use by a document
       no query above returned — one already stamped `removed`, say — so it is
       probed before it is claimed. */
    const existing = await col.doc(id).get();
    if (existing.exists) { skipped++; continue; }
    await col.doc(id).set(fresh);
    created++;
  }

  const rowIds = new Set(sheetRows.map((r) => r.id));
  for (const [sid, d] of mirrors) {
    if (rowIds.has(sid)) continue;
    await col.doc(d.id).delete();
    deleted++;
  }

  if (created || refreshed || deleted) {
    log(`the tracking sheet's edit handles: +${created} new, ${refreshed} refreshed, ` +
        `${deleted} removed`);
  }
  if (skipped) {
    warn(`${skipped} of the tracking sheet's postings could not be given an edit handle ` +
         '(their id is already a document, or is not usable as one)');
  }
  return { created, refreshed, deleted, skipped };
}

/* ---------------------------------------------------------- --heal-names

   THE ALIAS AND THE HEAL HAVE TO LAND TOGETHER, and until this mode existed
   they could not. data/jobs.json is rebuilt here every twenty minutes, so the
   rule everywhere else in this repository — add an alias to oa-schools.js,
   never hand-edit data/ — reads as though the alias alone were enough. It is
   not, and the gap is the ORDER the workflow runs in: `Offline checks` runs
   selftest --publishing against the COMMITTED file, before this build has
   healed anything. Add an alias on its own and that step goes red, the build
   stops, and NOTHING publishes — which is precisely the outage of 2026-09-12,
   recreated by the change meant to tidy up after it.

   Its two siblings have had this mode for exactly this reason for months —
   sync-jobmarket-sheet.mjs for data/jobmarket.json, whose own comment spells
   the trap out, and import-legacy-tables.mjs for the three archive files.
   jobs.json was the one file without one, because a twenty-minute build looks
   like it makes a heal unnecessary. It makes it unnecessary one step too late.

   So this re-applies the very same pure, idempotent healPlace the build
   applies to its carried rows, over the committed file, with no Firestore and
   no network: the same answer the next build will produce, just early enough
   to be committed beside the alias that caused it.                          */
/* THIS MODE CHANGES SPELLINGS AND NOTHING ELSE, including the shape of a row.

   `healPlace` DELETES an empty `school` or `unit` (its own comment says why:
   a row whose school was lifted out of the university's box must not lose it
   again on the way back), and it is applied to the rows the build CARRIES.
   Most rows are not carried — they are rebuilt from their document by
   `rowFromSubmission`, which writes `unit: ''`, and `publicRow` keeps an empty
   string while dropping an undefined one. So healing a rebuilt row with
   `healPlace` alone would take a key off the served file that the very next
   build puts back, reporting two innocent postings as edited in the
   maintainer's change e-mail — the phantom-edit mistake this repository has
   already made twice. The key set is the build's business; only the names are
   this mode's. */
function keepShape(was, now) {
  const out = { ...now };
  let changed = false;
  for (const k of ['school', 'unit']) {
    if (k in was && !(k in out)) { out[k] = ''; changed = true; }
  }
  return changed ? out : now;
}

async function healNames() {
  const rows = await readJson(JOBS, null);
  if (!Array.isArray(rows)) {
    console.error(`::error::${JOBS} is missing or unreadable — nothing to heal`);
    return false;
  }

  /* The APPROVED name corrections, from the committed file alone. The build
     prefers a fresh Firestore read and falls back to this; here there is no
     database by design, and the committed overlay is the one every offline
     reader of the site already applies. */
  const committedFixes = await readJson(FIXES, null);
  const fixes = SCHOOLS.normalizeFixes((committedFixes && committedFixes.fixes) || []);

  /* healPlace, then the span, then the build's own order — the same three
     steps and the same order as the legacy importer's mode of this name. The
     sort matters even though today's rename moves nothing: displayOrder ties
     on the INSTITUTION, so an alias that renames a university really can move
     a row, and a healed file must be byte-what-the-build-would-write. */
  const healed = rows.map((r) => keepShape(r, healPlace(r, fixes)))
    .map(withMarketYears)
    .map(withCountries)
    .sort(displayOrder);

  const before = serialise(rows);
  const after = serialise(healed);

  const moved = healed.filter((r) => {
    const was = rows.find((o) => o.id === r.id);
    return was && serialise([r]) !== serialise([was]);
  });
  for (const r of moved.slice(0, 10)) {
    log(`  ${r.id}: ` + [r.institution, r.school, r.unit].filter(Boolean).join(' — '));
  }
  if (DRY) { log(`--dry-run: ${moved.length} posting(s) would be corrected`); return true; }

  if (before !== after) await writeFile(JOBS, after);

  /* THE META'S `generated` IS CARRIED, NOT RE-STAMPED. It means "when the
     build last read the sources", and this mode reads none of them: the edit
     echo stands down against it (oa-fresh.js) and the account purge treats it
     as proof a build has run since a withdrawal (purge-accounts.mjs, gate 1).
     A rename is not that evidence, and claiming it would be the one dishonest
     byte in an otherwise pure heal. The tallies it holds are of year, type,
     level, country and characteristics — none of which a name heal touches —
     so in practice this file does not move at all. */
  const meta = await readJson(META, {});
  const metaText = JSON.stringify(
    buildMeta(healed, { generated: meta.generated || '' }), null, 1) + '\n';
  if (metaText !== JSON.stringify(meta, null, 1) + '\n') await writeFile(META, metaText);

  /* The form's option lists are DERIVED from these rows, so a heal that left
     them alone would have the pickers offering the spelling the postings no
     longer use. Same inputs as the build's own call, `generated` carried for
     the reason above.

     AND THE VOCABULARY HAS THREE INPUTS, NOT ONE, which is why this no longer
     sits behind a "nothing moved, stop" return on the postings alone. It is
     built from the healed rows, from data/directory.json AND from the
     oa-institutions.js seed, so an alias that renames a department NO POSTING
     in jobs.json spells the long way still moves it — the archive or the seed
     carries that spelling instead. The mode then reported "every posting
     already names its place the one way", wrote nothing, and left the
     selftest red on `vocab.json is exactly what the postings and the two
     directories rebuild`, with no tool anywhere that would fix it: the guard
     firing on a legitimate change with no green road out, which is the
     failure this file records four times over. Found by Oklahoma's ruling
     (2026-09-17), whose long form is in the seed and the archive and in no
     served posting. Both writes are conditional on their own file, so a run
     with nothing to do still writes nothing. */
  const dir = await readJson(DIRECTORY, null);
  const seeded = await withMembers(healed, [...(Array.isArray(dir) ? dir : []), ...institutionSeed()]);
  const vocabBefore = await readJson(VOCAB, null);
  const vocab = buildVocab(healed, {
    generated: (vocabBefore && vocabBefore.generated) || '', directory: seeded, fixes,
  });
  if (!sameVocab(vocab, vocabBefore)) await writeFile(VOCAB, serialiseVocab(vocab));

  log(moved.length
    ? `data/jobs.json: corrected ${moved.length} posting(s)`
    : 'data/jobs.json: every posting already names its place the one way');
  /* data/directory.json is merged from these rows by its own builder, which is
     offline too — so it is the other half of the same change, and saying so
     here is cheaper than a second trap. */
  log('now run: node _scraper/build-directory.mjs && node _scraper/build-map-data.mjs && node _scraper/build-netmap.mjs');
  return true;
}

async function main() {
  if (argv.has('--heal-names')) process.exit(await healNames() ? 0 : 1);
  if (argv.has('--selftest')) {
    /* The WHOLE suite, not runSelftest()'s three-suite subset — running this
       flag used to skip the merge/served-file/migration checks while printing
       a passing total, which reads as covered when it is not. The suite's own
       entry point already runs everything, so run it as itself. */
    const { spawnSync } = await import('node:child_process');
    const r = spawnSync(process.execPath, [path.join(HERE, 'selftest.mjs')], { stdio: 'inherit' });
    process.exit(r.status === 0 ? 0 : 1);
  }

  const db = await firestore();

  /* NO DATABASE IS NOT NOTHING TO DO. The postings now have two sources — the
     submissions in Firestore and the maintainer's tracking sheet — and only
     the first needs credentials. This used to return here, which would have
     meant a site with Firebase unconfigured (or a run whose secret had
     expired) silently stopped publishing the sheet as well. So the run
     continues with an empty submission set, and says so. */
  if (!db) {
    if (!existsSync(SHEET)) {
      log('no Firebase credentials in this environment — nothing to publish.');
      log('(this is the expected state until the project is set up: v2/_SETUP-FIREBASE.md)');
      return;
    }
    log('no Firebase credentials — publishing the tracking sheet only.');
  }

  const col = db ? db.collection('jobSubmissions') : null;

  /* THE DATABASE IS THE SOURCE OF TRUTH, and data/jobs.json is its projection.
     This used to read only what was newly `queued` and merge it into the file,
     which meant an edit to an ALREADY-PUBLISHED posting changed nothing: the
     document was never read again. Reading the whole live set instead is what
     makes editing work at all — a posting is rebuilt from its document on
     every run, so a correction reaches the page the same way a new posting
     does. */
  /* The third read is the tracking sheet's MIRRORS — the inert documents that
     give the maintainer an Edit button on a posting the workbook publishes
     (jobs-model.mjs, `sheetMirrorDoc`). They are deliberately outside the two
     queries above: a mirror publishes nothing and is never stamped, so it can
     only ever be read HERE, to decide whether it still matches the workbook. */
  const [liveSnap, pulledSnap, mirrorSnap, receiptSnap] = db ? await Promise.all([
    col.where('status', 'in', ['queued', 'published']).get(),
    col.where('status', 'in', ['withdrawn', 'hidden']).get(),
    col.where('status', '==', MIRROR_STATUS).get(),
    db.collection('jobRemovalReceipts').get(),
  ]) : [{ docs: [] }, { docs: [] }, { docs: [] }, { docs: [] }];

  // Private receipts contain identifiers only, never deleted posting content.
  // Fail closed if the read fails: losing suppression must not resurrect jobs.
  const receipts = receiptSnap.docs.map(d => d.data()).filter(r => r.version === 1 && Array.isArray(r.specs));
  const retiredSheetIds = receipts.map(r => r.sheetId).filter(Boolean);

  const live = liveSnap.docs;
  const pulled = pulledSnap.docs;
  const queued = live.filter((d) => d.data().status === 'queued');

  if (SCAN) {
    const sheeted = existsSync(SHEET) ? (await readJson(SHEET, [])).length : 0;
    log(`${live.length} live (${queued.length} of them newly queued), ` +
        `${pulled.length} withdrawn/hidden, ${sheeted} from the tracking sheet`);
    for (const d of queued) {
      const v = d.data();
      log(`  queued  ${v.ref || d.id}  ${v.institution} — ${v.department}`);
    }
    for (const d of pulled) {
      const v = d.data();
      log(`  pulled  ${v.ref || d.id}  ${v.institution}  (${v.status})`);
    }
    return;
  }

  const now = new Date();

  /* ------------------------------------------- approved name corrections

     Posters suggest them (assets/oa-namefix.js), the maintainer approves them
     on admin-area.html, and THIS is where an approval takes effect: the
     approved set is read from Firestore, written into the served
     data/name-fixes.json (which the posting form overlays on its own
     preview), and applied — through oa-schools.js's fixPlace, AFTER canon —
     to every row this run publishes and to the vocabulary. One approval
     renames the old spelling across the whole live dataset.

     normalizeFixes() makes every target canonical under the BUILT-IN rules,
     which is what keeps the selftest's "every posting names its place the one
     way" guard green without it having to know a fix exists; the frozen
     archives are deliberately NOT touched (rowOverrides and --heal-names are
     their repair paths), and a fix that keeps earning its keep is promoted
     into oa-schools.js's alias tables, which reach everything.

     AN UNREACHABLE QUEUE CHANGES NOTHING — the committed file stands, so a
     run without credentials can never let a fixed sheet row regress to the
     workbook's old spelling, and never applies a fix nobody approved. */
  const committedFixes = await readJson(FIXES, null);
  let fixes = SCHOOLS.normalizeFixes((committedFixes && committedFixes.fixes) || []);
  let fixesFresh = false;   // only a successful Firestore read rewrites the file
  if (db) {
    try {
      const snap = await db.collection('nameFixes').where('status', '==', 'approved').get();
      const raw = snap.docs
        .map((d) => d.data() || {})
        .sort((a, b) => (a.kind + '|' + (a.institution || '') + '|' + (a.from || ''))
          .localeCompare(b.kind + '|' + (b.institution || '') + '|' + (b.from || '')));
      fixes = SCHOOLS.normalizeFixes(raw);
      fixesFresh = true;
    } catch (e) {
      warn(`could not read the approved name corrections (${e.message}) — ` +
           'applying the committed ones');
    }
  }
  if (fixes.length) {
    log(`${fixes.length} approved name correction(s) in force`);
  }

  /* ------------------------------------------ the job market tracking sheet

     Read BEFORE the submissions are turned into rows, because two decisions
     below need it: which of the workbook's rows the maintainer has taken over
     (those publish from their document instead), and which documents stand for
     a row the workbook no longer carries (those publish not at all — the sheet
     keeps saying which postings EXIST, whoever edits them).

     A MISSING FILE IS NOT AN EMPTY SHEET: before the first sync has run — or
     if the file were ever lost — the sheet's postings are carried like any
     other orphan rather than deleted. Only a file that EXISTS and no longer
     lists a posting removes it, and for the same reason a missing file claims
     nothing and hands nothing over. */
  let sheetPresent = existsSync(SHEET);
  let sheetRows = [];
  let sheetGeneratedAt = 0;
  if (sheetPresent) {
    /* STRICTLY, like readJobsStrict. A file that is PRESENT but cannot be
       parsed (a conflict marker left by a rebase, a truncated write) used
       to read as an EMPTY sheet: every workbook posting left jobs.json in
       one build with a warning, because `sheetPresent` stayed true while
       the rows were gone. Unreadable is treated as ABSENT — nothing is
       claimed, nothing is handed over, nothing is removed. */
    try {
      sheetRows = JSON.parse(await readFile(SHEET, 'utf8'));
      if (!Array.isArray(sheetRows)) throw new Error('not a list');
    } catch (e) {
      warn(`${path.basename(SHEET)} could not be read (${e.message}) — treated as absent: ` +
        'the workbook\'s postings are carried, none is removed');
      sheetPresent = false;
      sheetRows = [];
    }
    try {
      const meta = JSON.parse(await readFile(path.join(DATA, 'jobmarket-meta.json'), 'utf8'));
      sheetGeneratedAt = Date.parse(meta && meta.generated) || 0;
    } catch { /* no meta — the approved-queue window below stays open */ }
  }
  const fromSheet = (r) => r.source === SHEET_SOURCE;
  /* …AND THE POMS PAGE'S POSTINGS, which have no served file of their own
     (poms.mjs: a pending posting must not sit under data/, and an approved
     one needs no second copy of its document). They publish from the queue
     read below, every build. `pomsRead` is that read succeeding, and it is
     the whole of what "present" means for them: the page keeps no record
     of a posting's life, so the queue's document is the record, and a
     queue that could not be read must carry the served rows rather than
     remove them — the `sheetPresent` rule, keyed on the read instead of
     the file. */
  const fromPoms = (r) => r.source === POMS_SOURCE;
  let pomsRead = false;
  let pomsAdded = 0;

  /* APPROVALS REACH THE SITE HERE, not at the next sheet read.
     data/jobmarket.json is written once a day by sync-jobmarket-sheet.mjs and
     holds the postings the maintainer had approved AT THAT TIME. This job runs
     every 20 minutes, so consulting the queue directly is what turns "approve"
     in the browser into a posting on the page within one build instead of up
     to a day later. The sync remains the thing that QUEUES; this only reads
     what has since been approved.

     Non-fatal by construction: no database, or a failed read, simply leaves
     the committed file as the answer — which is the last approved set, never
     more. */
  if (db) {
    try {
      const snap = await db.collection(REVIEW_COL).where('status', '==', 'approved').get();
      const byId = new Map(sheetRows.map((r) => [r.id, r]));
      let added = 0;
      for (const d of snap.docs) {
        const v = d.data() || {};
        if (!v.row || !v.row.id) continue;
        /* ONLY a row the sheet file does not carry yet. The document's `row`
           is a SNAPSHOT, frozen the moment the posting was approved —
           `refreshQueued` catches up pending documents with the sheet, never
           decided ones — while data/jobmarket.json is rebuilt by partition()
           from the FRESH sheet row with the same edits applied, every half
           hour and on every decision. Replacing the file's copy with the
           snapshot therefore republished whatever the parser got wrong WEEKS
           ago and froze it: five postings served country "Greece" (a
           mis-parse long since corrected in the sheet) because the stale
           snapshot won this merge on every build. The snapshot's one job is
           the window between an approval and the sheet read that follows it
           — a row jobmarket.json already lists has been through that read. */
        if (byId.has(v.row.id)) continue;
        /* A POMS POSTING HAS NO WORKBOOK ROW AND NO WINDOW. The window below
           exists because the workbook is the record of a sheet posting's
           existence and the sheet read is what carries it; the POMS page is
           no such record (poms.mjs), so the approved document IS the
           posting, on every build, until it is taken down through its
           mirror or rejected. Through approvedRow like the rest, so it is
           dated from its approval and the maintainer's edits are on it. */
        if (v.row.source === POMS_SOURCE) {
          const row = approvedRow(v.row, v);
          byId.set(row.id, row);
          pomsAdded++;
          continue;
        }
        /* …AND ONLY WHILE THAT WINDOW IS STILL OPEN. A row the WORKBOOK has
           since deleted (or re-keyed) is never in jobmarket.json again, so
           its frozen snapshot was re-added on every build for ever — the
           one producer of a sheet-sourced row not bound by "what the
           workbook keeps is existence" (UCL and ESSEC, served for a week
           after their rows had gone). An approval that predates the last
           successful sheet read by more than a run's length has been
           through that read; if the file still lacks it, the sheet dropped
           it. The margin covers a read that began before the approval. */
        if (sheetGeneratedAt && v.reviewedAt &&
            Date.parse(v.reviewedAt) < sheetGeneratedAt - 15 * 60 * 1000) continue;
        /* approvedRow, not bare applyEdits: it also dates the posting from its
           approval (the moment it could first be read on the site), which is
           what the e-mail alerts window on — and it is the SAME function the
           sheet sync's partition publishes through, so the two writers of this
           row can never disagree about it. */
        const row = approvedRow(v.row, v);
        byId.set(row.id, row);
        added++;
      }
      if (added || pomsAdded) sheetRows = Array.from(byId.values());
      /* "PRESENT" FOR A POMS ROW MEANS ITS DOCUMENT IS IN HAND, not that the
         query answered: set once the approved POMS rows are in `sheetRows`,
         so a throw inside the loop above lands in the catch with the flag
         still false and the served POMS rows are carried, their mirrors kept
         and their hand-overs left alone, the unreachable-queue rule (the
         2026-09-23 review: set beside the query, a throw read as "the queue
         answered and holds no POMS rows", which removes every one). */
      pomsRead = true;
      if (added) {
        log(`the review queue publishes ${added} newly-approved posting(s)` +
            ' ahead of the next sheet read');
      }
      if (pomsAdded) log(`the review queue publishes ${pomsAdded} approved POMS posting(s)`);
    } catch (e) {
      warn(`could not read the review queue (${e.message}) — ` +
           'publishing what the last sheet read approved');
    }
  }
  const sheetIds = new Set(sheetRows.map((r) => r.id));

  /* ---------------------------------------- an editing handle on every row

     WHY THIS EXISTS: the Edit and Take down controls are drawn only where the
     page can name a document (oa-jobedit.js docIdFor), so the postings the
     workbook publishes — which had no document by design — carried no controls
     at all, and the maintainer could edit every posting on the site EXCEPT
     those. A mirror is an inert document (status `sheet`) that fixes precisely
     that and nothing else; the full reasoning is in jobs-model.mjs above
     `sheetMirrorDoc`.

     Non-fatal by construction: a failure here leaves the postings exactly as
     they are and only costs the maintainer the buttons until the next run. */
  const sheetDocs = new Map();   // sheet row id -> the document that stands for it
  for (const d of [...live, ...pulled]) {
    // `sheetId` is honoured only where the build wrote it — see `buildOwned`
    // in jobs-model.mjs. A submission a browser made carries a uid, and a
    // sheetId on one is a stranger claiming a workbook row's identity.
    const sid = buildOwned(d.data()) ? d.data().sheetId : '';
    if (sid) sheetDocs.set(sid, d);
  }
  /* Two different questions, and they are NOT the same set.

     `claimedSheetIds` — every workbook row that has a document of its own —
     answers "is this mirror still the sheet's to refresh?". It must be the
     WIDE set: a document the maintainer has taken over is never written by the
     workbook again, whatever state it is in.

     Which rows the workbook still PUBLISHES is answered later, from the rows
     that were actually built (`publishedFromDoc` below). The two were one set
     at first, and that was a way to lose a posting: a taken-over document that
     failed to build — an edit that cleared a required field, an unreadable
     document, a Firestore hiccup — produced no row, while its workbook copy
     had already been dropped, and the posting simply vanished from the site
     with only a warning in the log. A hand-over that cannot publish falls back
     to the workbook instead. */
  const claimedSheetIds = new Set(sheetDocs.keys());
  retiredSheetIds.forEach(id => claimedSheetIds.add(id));
  if (db && sheetPresent && DRY) {
    log('--dry-run: not refreshing the tracking sheet\'s edit handles.');
  } else if (db && sheetPresent) {
    try {
      /* a POMS mirror is the queue's to keep: when the queue could not be
         read this run its rows are absent from `sheetRows`, and the sync
         below would delete every one of their handles as litter */
      await syncSheetMirrors(col, sheetRows,
        mirrorSnap.docs.filter((d) => pomsRead || !fromPoms(d.data() || {})),
        claimedSheetIds, { now });
    } catch (e) {
      warn(`the tracking sheet's edit handles could not be refreshed (${e.message}) — ` +
           'the postings publish regardless');
    }
  }

  /* -------------------------------------------- file the uploaded adverts

     A posting can carry an advert the poster uploaded to the Storage landing
     strip (adUploadPath — see oa-jobform.js and _storage.rules). Before rows
     are built, each one is moved into the season's "Jobs Files" folder in the
     operations.academia@gmail.com Drive and the document gains the Drive link
     as its adUrl — so the SAME build publishes the posting with its File link.

     Filed under the CURRENT market year's folder, deliberately: "Current JM"
     is where files that arrive now belong, exactly as the Drive has always
     been organised — a posting back-dated to last season still produces a file
     that arrives today.

     WHOLLY NON-FATAL. Drive being down, a missing credential, an unconfigured
     season — each is warned about and the posting publishes WITHOUT its File
     link; the upload stays in Storage and the next run retries. A failure here
     must never stop the postings pipeline. */
  /* NOT UNDER --dry-run, WHICH PROMISES TO WRITE NOTHING. This one uploads
     the advert to Drive, writes the link onto the document and DELETES the
     landing-strip object in Storage: the most irreversible thing the build
     does, and it ran on a dry run, which is documented three lines from the
     top of this file as "do everything, write nothing". The stamping pass at
     the end is gated; these two were not. A dry run therefore prints the
     rows WITHOUT the File links a real run would have filed, and says so. */
  let filed = new Map();
  if (db && DRY) {
    const waiting = live.filter((d) => { const v = d.data() || {}; return v.adUploadPath && !v.adUrl; });
    log(`--dry-run: not filing ${waiting.length} uploaded advert(s) into Drive; the rows below carry no File link.`);
  } else if (db) {
    filed = (await transferUploads(db, live, { now })) || new Map();
  }

  // One-time repair: this legacy document was saved with the old redaction
  // marker. The original CUHK advert for this exact reference supplies the address.
  if (!DRY && db) {
    for (const d of live) {
      const v = d.data();
      if (v.ref !== 'OA-JOB-260827-T4BW' || v.status !== 'published' ||
          v.adUrl !== 'https://drive.google.com/file/d/1JKskw2fwqYVCGSFMS_LwsdzMcRTZyKlk/view?usp=drivesdk' ||
          !String(v.comments).includes('Technology by the referees via e-mail ([e-mail removed]).')) continue;
      const comments = v.comments.replace('Technology by the referees via e-mail ([e-mail removed]).',
        'Technology by the referees via e-mail (dote@cuhk.edu.hk).');
      await d.ref.update({ comments }, { lastUpdateTime: d.updateTime });
      filed.set(d.id, { ...filed.get(d.id), comments });
      log('Restored the original public CUHK application instructions.');
    }
  }

  const fresh = [];
  const rejected = [];
  const goneFromSheetDocs = [];
  for (const d of live) {
    let row = null;
    try {
      row = rowFromSubmission(Object.assign({}, d.data(), filed.get(d.id) || {}), { now, fixes });
    } catch (e) {
      // One unreadable document must not kill the run: it stays as it is, so
      // without this the next scheduled run dies on it too and no posting is
      // ever published again until a human finds it.
      warn(`submission ${d.data().ref || d.id} could not be read (${e.message}) — skipped`);
      continue;
    }
    /* A document the maintainer took over from the workbook still belongs to
       the workbook for one purpose: EXISTENCE. A row deleted there takes its
       posting off the site, edited or not — the property that made copying
       these rows into the database unsafe in the first place, kept here rather
       than given up. The document is left alone, so putting the row back in
       the workbook brings the maintainer's edit back with it. */
    const sid = buildOwned(d.data()) ? d.data().sheetId : '';
    /* a taken-over POMS posting exists while its queue document is still
       approved — judged only when the queue answered (pomsRead), never on
       a read that failed */
    if (sid && fromPoms(d.data() || {})) {
      if (pomsRead && !sheetIds.has(sid)) {
        goneFromSheetDocs.push(sid);
        continue;
      }
    } else if (sid && sheetPresent && !sheetIds.has(sid)) {
      goneFromSheetDocs.push(sid);
      continue;
    }
    if (row) {
      // `fixedId` is honoured by assignIds BEFORE it derives the others, so a
      // taken-over workbook posting keeps the workbook's own id without ever
      // colliding with a row this run derived.
      fresh.push({ id: d.id, key: d.id, row, sheetId: sid || '', fixedId: sid || '',
                   queued: d.data().status === 'queued' });
    } else rejected.push({ id: d.id, ref: d.data().ref || d.id });
  }

  for (const r of rejected) {
    warn(`submission ${r.ref} is missing required fields — left queued for review`);
  }

  /* Distinct ids, stably. Without this two postings from one institution on one
     day derive the same id and the second overwrites the first — which is how
     Tulane's and Houston's second departments disappeared. */
  assignIds(fresh);

  const existing = await readJobsStrict(JOBS);
  /* WHAT A TAKEDOWN IS KEYED ON, and why it is not only the reference.

     `ref` is the number the FORM issues. Nothing else does: the 94 postings the
     legacy import migrated and the 16 the tracking sheet publishes have none —
     which today is every single row in data/jobs.json. So the removal set was
     empty for all of them, the row was carried on as an ORPHAN (a row no live
     document accounts for is preserved, deliberately), and Take down marked
     the document hidden, said "Taken down", and left the posting on the site
     for ever.

     `removalSpecs` (jobs-model.mjs) decides whose word to take: a reference is
     scoped to its owner, and an id is honoured only on a document the build
     itself wrote. Both halves matter — the ids and the references alike are
     published in data/jobs.json, so an unscoped removal is a signed-in
     stranger deleting somebody else's advertisement. */
  const { specs: removeSpecs } = removalSpecs(pulled);
  removeSpecs.push(...receipts.flatMap(r => r.specs));

  // The maintainer's committed suppression list, honoured by every writer of
  // this file (see data/jobs-hidden.json). A posting listed here is withheld
  // even if it is still queued in Firestore.
  const hide = await readJson(path.join(DATA, 'jobs-hidden.json'), {});
  const hidden = new Set([].concat(hide.ids || [], hide.refs || []));

  /* -------------------------------------- the job market tracking sheet

     The maintainer's own workbook, read into rows of this exact shape by
     sync-jobmarket-sheet.mjs. It is merged here rather than written into
     jobs.json directly, so that ONE writer produces the served file and the
     merge, the collapse and the id rules apply to every posting whatever its
     source.

     Its rows are the sheet's to add AND TO REMOVE: a row deleted from the
     sheet is gone from data/jobmarket.json, and must therefore leave the site
     too — otherwise the only way to unlist a sheet posting would be to add it
     to jobs-hidden.json by hand, which is the kind of parallel bookkeeping
     that rots. That is why they are excluded from the orphan carry below.

     A MISSING FILE IS NOT AN EMPTY SHEET, though: before the first sync has
     run — or if the file were ever lost — the sheet's postings are carried
     like any other orphan rather than deleted. Only a file that EXISTS and no
     longer lists a posting removes it. */
  if (sheetPresent) {
    const goneFromSheet = existing.filter(fromSheet).length -
      existing.filter((r) => fromSheet(r) && sheetRows.some((s) => s.id === r.id)).length;
    log(`the tracking sheet carries ${sheetRows.filter(fromSheet).length} posting(s)` +
        (goneFromSheet > 0 ? `; ${goneFromSheet} previously published are no longer in it` : ''));
  }

  /* THE HAND-OVER. A row the maintainer has taken over publishes from its
     DOCUMENT, so the workbook's own copy is dropped here — rather than left to
     win the merge by arriving last, which is what it used to do and what would
     have made an edit look saved and change nothing.

     Dropped only where the document ACTUALLY ACCOUNTS FOR THE ROW, though:
     because it built one, or because it was deliberately taken down. Anything
     else — a document that failed to build, or one whose row the workbook has
     since dropped — leaves the workbook's copy in place, so the site keeps the
     posting it had rather than losing it to a bad edit. */
  const handover = sheetHandover({
    sheetRows,
    builtSheetIds: fresh.map((f) => f.sheetId).filter(Boolean),
    /* `buildOwned` HERE TOO. This was the one read of `sheetId` the provenance
       guard had been left off, and it is enough on its own: a withdrawn
       document naming a workbook row makes sheetHandover treat that row as
       handed over, so the workbook's copy is dropped — while the document
       publishes nothing, because every OTHER read of sheetId is guarded. The
       posting simply disappears, and `stranded` cannot even report it, since
       the row was never claimed. */
    pulledSheetIds: pulled.map((d) => (buildOwned(d.data()) ? d.data().sheetId : ''))
      .filter(Boolean).concat(retiredSheetIds),
    claimedSheetIds,
  });
  const { publishedFromDoc, stranded } = handover;

  /* THE SHEET'S ROWS HEAR ABOUT A CORRECTION HERE. data/jobmarket.json is
     rewritten from the workbook (which keeps its own spellings) and the sheet
     sync deliberately does NOT apply fixes — so the overlay is laid on at
     publish time, every run, exactly like the HigherEdJobs cache.

     THE ID NEVER MOVES, the same rule the map heal follows. A sheet row's id
     is its join key everywhere — the workbook-existence check, the review
     queue's documents, the mirror's sheetId, and oa-jobedit's Edit button all
     name it — and healPlace would re-derive it (a sheet id IS jobId-shaped),
     which would orphan every one of those. So it is put back. Skipped
     entirely when no fix is in force, so a fix-free run is byte-identical. */
  const sheetPublished = fixes.length
    ? handover.rows.map((r) => {
        const h = healPlace(r, fixes);
        return h === r ? r : { ...h, id: r.id };
      })
    : handover.rows;

  const freshVisible = fresh.map((f) => f.row)
    .concat(sheetPublished)
    .filter((r) => !hidden.has(r.ref) && !hidden.has(r.id) && !suppressedBySource(r, hide.sources));

  if (stranded.length) {
    warn(`${stranded.length} posting(s) the maintainer had taken over could not be built from ` +
         'their document — the tracking sheet\'s own copy is published instead, so nothing ' +
         `is lost: ${stranded.slice(0, 5).join(', ')}`);
  }
  if (publishedFromDoc.size) {
    log(`${publishedFromDoc.size} of the tracking sheet's postings are maintained here now ` +
        '(the maintainer edited or took them down); the workbook still decides whether they exist');
  }
  if (goneFromSheetDocs.length) {
    log(`${goneFromSheetDocs.length} posting(s) the maintainer had edited are no longer in the ` +
        'workbook — taken off the site with the rest of its removals');
  }

  /* A REMOVAL MUST NEVER TAKE A ROW SOMETHING ELSE JUST BUILT.

     Row ids are DERIVED — year, institution slug, posting date — and the `-2`
     that separates two postings from one school on one day is assigned among
     the rows built THAT RUN. So the moment one of a same-day pair is taken
     down, the survivor stops being `X-2` and becomes `X` … which is exactly
     the id the hidden document names. Reproduced end to end: taking down one
     Tulane posting deleted the OTHER one, silently and for good.

     A live document accounts for the row it built, so an id one of them now
     occupies is not a takedown, whatever a withdrawn document says about it. */
  const builtIds = new Set(freshVisible.map((r) => r.id));
  const applicable = removeSpecs.filter((x) => !x.id || !builtIds.has(x.id));
  const shadowed = removeSpecs.filter((x) => x.id && builtIds.has(x.id));
  if (shadowed.length) {
    log(`${shadowed.length} takedown(s) name an id a posting still being published now ` +
        'carries — a same-day sibling was renumbered; they are left alone');
  }

  /* ORPHANS — rows in the served file that no live document accounts for.

     Before the migration has run, that is every posting still only in the
     file, and rebuilding from the database alone would DELETE them. So they
     are carried instead, and reported: the file only ever shrinks because a
     posting was withdrawn or hidden, never because a document is missing.

     The consequence, which is deliberate: taking a posting down is a STATUS
     CHANGE (withdrawn/hidden), never deleting its document. Deleting the
     document would leave the row orphaned and therefore preserved — the
     opposite of what was intended. The rules reflect this: a poster may
     withdraw their own posting, and only the maintainer may delete outright. */
  const live_ids = new Set(fresh.map((f) => f.row.id));
  const orphans = existing.filter((r) =>
    !live_ids.has(r.id) &&
    !(sheetPresent && fromSheet(r)) &&
    !(pomsRead && fromPoms(r)) &&
    !applicable.some((x) => specMatches(x, r)));
  if (orphans.length) {
    warn(`${orphans.length} posting(s) in jobs.json have no document yet — carried ` +
         'unchanged. Run migrate-to-firestore.mjs to make them editable.');
  }

  /* A CARRIED ROW STILL HEARS ABOUT A RENAME. `orphans` are published from
     the previous data/jobs.json rather than rebuilt from a document, so an
     alias added to oa-schools.js today would never reach them — the site
     would list one school under two names for ever, AND the selftest's
     "every posting names its place the one way" guard would go red, which by
     design stops the build committing anything. healPlace is pure and
     idempotent, so a run with no new alias changes nothing. */
  const healed = orphans.map((r) => healPlace(r, fixes));
  const renamed = healed.filter((r, i) => r !== orphans[i]);
  if (renamed.length) {
    log(`${renamed.length} carried posting(s) renamed to the site's current spelling: ` +
        renamed.slice(0, 5).map((r) => r.institution).join(', '));
  }

  /* The site's own Universities directory. Read HERE rather than beside the
     vocabulary below, because the country heal needs it before the rows are
     written — see `campusCountries` in vocab.mjs. */
  const directory = await readJson(DIRECTORY, null);
  if (!Array.isArray(directory) || !directory.length) {
    warn(`${path.relative(process.cwd(), DIRECTORY)} is missing or unreadable — the ` +
         'posting form will only offer the universities that have posted here.');
  }

  const merged = mergeRows(healed, freshVisible, applicable);
  const visible = merged.rows.filter((r) => !hidden.has(r.id) && !hidden.has(r.ref) && !suppressedBySource(r, hide.sources));

  /* TWO SOURCES CAN MINT ONE ID, and the merge has just renamed whichever it
     saw second. An id is (market year, institution, posting date) and names no
     department, so a posting made through the form and an unclaimed row in the
     tracking workbook can derive the same one for one university on one day.
     The workbook's rows are LAST in `freshVisible`, so the row renamed is
     exactly the one whose id is a join key -- to its review-queue document, to
     its mirror, and to the maintainer's Edit and Take-down controls, none of
     which follow it.

     sourceId now preserves the editing link while the public permalink stays
     stable. Report both ids so collisions remain visible to maintainers. */
  for (const r of merged.renamed) {
    warn(`${r.from} was published as ${r.to}: two sources derived one id` +
         (r.source ? ` (this row came from ${r.source})` : '') +
         ' — the id is a join key; sourceId preserves its editing record');
  }

  /* EVERY ROW NAMES THE COUNTRY ITS UNIVERSITY IS IN.

     Applied to the merged set rather than to one source, because the fault it
     repairs did not come from a source: the Edit form's `country` box had no
     `autocomplete` attribute, so a browser filled the EDITOR'S own country
     over the stored one and nine postings — American, Canadian, Singaporean —
     published under Greece. The form no longer invites that
     (post-a-job.html); this makes the rows already carrying it right again,
     on every build, whichever writer produced them.

     Pure and idempotent, and silent when there is nothing to say: a run in
     which every posting already agrees with the site's own directory changes
     nothing and prints nothing. A university the directory has no single
     answer for — INSEAD, with a campus in France and one in Singapore — is
     never touched. */
  const byCountry = campusCountries(Array.isArray(directory) ? directory : []);
  /* …AND ITS SUGGESTED APPLY-BY, where its own prose states one. Applied to
     the merged set for the same reason as the country heal: the sentence
     lives in rows from every writer — the sheet, the form, the legacy import,
     a carried orphan — and healReviewDate is pure, idempotent and fill-empty,
     so a run in which every posting already says what it knows changes
     nothing. */
  // Backstop for every source. Comments are the public, poster-authored field.
  const healedRows = visible.map((r) => stripRowEmails(healReviewDate(healCountry(r, byCountry))));
  /* BY VALUE, not by identity. `healCountry` returns the row itself when it
     changes nothing, but `stripRowEmails` spreads unconditionally — so every
     row was a new object and this counted ALL of them, every run, then named
     the first eight as though they were the healed ones. It read
     "541 posting(s) healed … CUHK, PolyU, Tulane" on a run that healed none of
     them, which is worse than saying nothing. */
  const recountried = healedRows.filter((r, i) => serialise([r]) !== serialise([visible[i]]));
  if (recountried.length) {
    log(`${recountried.length} posting(s) healed against the directory or their own ` +
        'deadline prose: ' +
        recountried.slice(0, 8).map((r) => `${r.institution} (${r.country})`).join(', '));
  }

  /* …AND THE SEASONS EACH POSTING IS LISTED UNDER — `years`, the overlap
     (marketYearsOf in jobs-model.mjs, owner 2026-08-27). A posting advertised
     in May for a search closing in September is in the season under way AND in
     the one that opens in July, so it is listed under both; `year` still names
     the one it is FOR and never moves, because it is half the row's id.

     Over the MERGED SET, for the third time and for the same reason: a
     carried ORPHAN — a posting with no document behind it — never goes back
     through an ingest, so this is the only place it can gain a span.

     AFTER the heal count deliberately. `years` is derived from fields the row
     already carries, so the run that first writes it changes every row once,
     and counting that as a heal would name 569 innocent postings in the log —
     the mistake the comment above this one records. The admin change e-mail
     is clear of it for the same reason, in `diffRows`. */
  /* …AND EVERY COUNTRY EACH POSTING COVERS — `countries` (owner, 2026-09-18).
     A school advertising across its campuses names several, and `country`
     still names the one it is filed under and is the first of them.

     Over the MERGED SET for the same reason as the span above: a carried
     ORPHAN never goes back through an ingest, so this is the only place it
     can gain its list. AFTER the heal count, also for that reason — the field
     is derived from one the row already carries, so the run that first writes
     it touches every posting once, and counting that as a heal would name 617
     innocent postings in the log. The admin change e-mail is clear of it a
     different way: `diffRows` reads BOTH SIDES through `countriesOf`, so a
     row that predates the field answers its own single country and the first
     run reports nothing, while a poster genuinely adding a campus does. */
  const publishable = findAdvertRepeats(healedRows.filter(r => r.source === SHEET_SOURCE),
    healedRows.filter(r => r.source !== SHEET_SOURCE));
  const duplicateSheetIds = new Set(publishable.drop.map(d => d.row.id));
  for (const d of publishable.drop) log(`Suppressed duplicate sheet job ${d.row.id}: ${d.of.ref || d.of.id}`);
  const rows = healedRows.map(withMarketYears).map(withCountries).filter(r => !duplicateSheetIds.has(r.id)).map(row =>
    ownUniversitiesLink(row.furtherInfoUrl)
      ? {...row, furtherInfoUrl:universitiesLink(row.institution)} : row);

  /* A MULTI-COUNTRY POSTING IS EXEMPT FROM THE COUNTRY HEAL, so the one thing
     that heal would have caught is NAMED instead — reported, never repaired,
     the `backdatedDeadlines` discipline. A row naming several countries none
     of which is where its university is is either a search the directory has
     not heard of or the autofill fault at scale, and only a person can tell
     them apart. */
  const strayCountries = rows.filter((r) => {
    if (!Array.isArray(r.countries) || r.countries.length < 2) return false;
    const want = byCountry.get(SCHOOLS.institutionKey(r.institution || ''));
    return want && !r.countries.includes(want);
  });
  if (strayCountries.length) {
    log(`${strayCountries.length} posting(s) name several countries, none of them the one `
      + 'their university is in — check them: '
      + strayCountries.slice(0, 8).map((r) => `${r.id} (${r.countries.join(', ')})`).join(', '));
  }

  /* ------------------------------------- the form's option lists

     Built from the postings themselves plus the site's own Universities
     directory, so a name a poster entered today is offered to the next poster
     tomorrow with nobody curating a list — and a university's schools, and
     each school's departments, are offered as a cascade rather than as three
     flat lists of everything.

     The names are already one-spelling-per-place: every posting went through
     oa-schools.js's canonPlace() at ingest, and buildVocab puts the directory
     rows — which have never been through an ingest — through the same
     function. */
  /* A SECOND directory, beside the site's own: the operations and supply chain
     schools of the world (assets/oa-institutions.js, 178 of them). The site's
     Universities directory is a curated list of the places the maintainer has
     mapped, which is why a first-time poster from Bilkent, Cranfield, VinUniversity
     or Kühne Logistics still met a blank page — none of them is in it.

     It joins through the SAME `directory` argument, so it inherits everything
     that already applies to those rows: canonColumns() names each place the way
     the site publishes it, a place that is in both lists is one entry, and a
     seeded row counts for NOTHING — the "4 postings" note stays a posting count.
     Nothing else in the pipeline needs to know it exists. */
  const seeded = await withMembers(rows, [...(Array.isArray(directory) ? directory : []), ...institutionSeed()]);

  const vocab = buildVocab(rows, { generated: now.toISOString(), directory: seeded, fixes });

  /* THE PAGE shows only the market year under way (owner, 2026-08-16), but
     the FILE stays complete: it is the projection of every live document, the
     source the migration reads, and the archive previous seasons live in.
     The filtering is the page's (jobs.html mirrors inCurrentMarket(), and the
     selftest pins the two together) — the build only reports the split. */
  const onPage = rows.filter((r) => inCurrentMarket(r, now)).length;
  if (onPage < rows.length) {
    log(`${rows.length - onPage} of ${rows.length} posting(s) are previous-market and off the page`);
  }

  /* What changed AGAINST THE SERVED FILE — the comparison a reader of this log
     actually means. mergeRows' own counters compare against the orphan carry,
     so on a normal run ("every posting has a document") they read "+95 new"
     when one posting is new and six were edited. Computed once, used for both
     the log and the admin e-mail, so the two can never tell different
     stories.

     IT IS `rows`, NOT `freshVisible` — the rows about to be WRITTEN, not the
     raw ones read from the sources (owner, 2026-08-25: "too many emails daily
     with the title [OA] Job postings changed: 22 edited … you are not editing
     these jobs all the time, right?").

     `freshVisible` is what the documents and the workbook SAY; `rows` is what
     this file will CONTAIN — the same rows after the merge, the collapse and
     every heal the build applies on the way out (healCountry, healReviewDate,
     stripRowEmails, healPlace, and mergeRows' own preservation of `addedAt`).
     Those heals are the whole point: the source keeps saying what it always
     said, and the build keeps correcting it. So diffing the served file
     against the RAW rows reported every correction as a fresh edit, on every
     write, for ever — 23 of them at the time of writing, of which 17 were the
     `addedAt` bookkeeping stamp that mergeRows deliberately carries over, and
     the rest UCLA's two-deadline split, a canonicalised department, a
     regenerated "Further info" link. Nobody had touched any of them.

     The same slip made the log lie in the other direction: `+12 new` on a run
     that added 3, because nine of the twelve were duplicates the collapse
     folded away after the count was taken. Counting what is written says 3.

     A genuine edit still reports: if a poster changes a posting, `rows`
     differs from `existing` and the e-mail goes out — which is what it is
     for. */
  const changes = collectChanges(existing, rows, [],
    existing.filter((r) => applicable.some((x) => specMatches(x, r))).map((r) => r.id));

  const before = serialise(existing);
  const after = serialise(rows);

  if (before === after) {
    log('the dataset is already up to date — writing nothing.');
  } else {
    log(`jobs.json: +${changes.added} new, ${changes.edits.length} edited, ` +
        `${changes.takedowns.length} taken down  (${rows.length} total)`);
    const known = new Set(existing.map((r) => (r.ref ? 'ref:' + r.ref : 'id:' + r.id)));
    // `rows` again, for the reason above: a duplicate the collapse folded away
    // was never added, and listing it here named a posting nobody could find.
    for (const r of rows) {
      if (!known.has(r.ref ? 'ref:' + r.ref : 'id:' + r.id)) {
        log(`  + ${r.ref || r.id}  ${r.institution}`);
      }
    }
    if (DRY) {
      log('--dry-run: not writing.');
    } else {
      await writeFile(JOBS, after);
      await writeFile(
        META,
        JSON.stringify(buildMeta(rows, { generated: now.toISOString() }), null, 1) + '\n'
      );
      log(`wrote ${path.relative(process.cwd(), JOBS)} and jobs-meta.json`);
    }
  }

  /* ----------------------------------- postings filed under the wrong season

     WHICH MARKET YEAR A POSTING IS FOR is read off its deadline now, not off
     the day it went up (marketYearOf in jobs-model.mjs, owner 2026-08-26).
     That settles every posting from here on, and it deliberately does NOT
     re-file the ones already published: a row's `year` is half its `id`, and
     an id that moves is one `mergeRows` cannot match — the old row is carried
     on as an orphan beside the new one and the posting appears TWICE, with
     the card anchor and the Edit button's join key both pointing at a row
     nobody sees.

     So the disagreements are REPORTED, which is what the owner asked for:
     "flag me under review any job postings that were possibly posted under
     the previous job market year and were actually belonging to the current
     job market year". FORWARD ONLY — a stored year AHEAD of the cascade is
     the tracking sheet's tab cycle doing its documented job, and pulling one
     back would move a live posting into a season that has closed.

     It is a served file rather than a Firestore queue on purpose: it is
     DERIVED, so it needs no rules deploy, no document to fall out of step
     with the data, and no maintainer decision to store — the next build
     recomputes it, and a posting the maintainer settles simply leaves the
     list. Nothing in it is anything `data/jobs.json` does not already
     publish, which is what keeps it clear of the no-e-mail rule the served
     files are held to.

     Written on its OWN diff (`generated` excluded), so a run in which nothing
     disagrees commits nothing. */
  const yearCheck = marketYearReview(rows, { now });
  const bareCheck = (v) => JSON.stringify((v && v.postings) || []);
  const yearCheckDoc = { generated: now.toISOString(), postings: yearCheck };
  if (yearCheck.length) {
    log(`${yearCheck.length} posting(s) are filed under a season their own ` +
        'apply-by dates disagree with — listed on /admin-area for review:');
    for (const p of yearCheck.slice(0, 8)) {
      log(`  ? ${p.id}  ${p.stored} -> ${p.should} (${p.from})`);
    }
  }
  /* …AND THE ROWS WHOSE OWN DATES RUN BACKWARDS, which is a different report
     and has to be made HERE rather than left to a guard.

     A closing or first-review date before the day the advertisement went up
     is the one thing that can make the cascade's answer look wrong, and it
     reaches this file by roads the sheet's own `deadlineDay` never sees: the
     posting form refuses no date, a review-card edit types one, and either
     advertisement cache can fill one. `marketYearOf` now FLOORS such a row at
     the season it was advertised in, so it is filed where it is of use — but
     the date itself is still wrong, and only a person can correct it.

     Reported, never repaired, and never a guard over data/: that is the rule
     `backdatedDeadlines` was written under for the workbook, and the reason
     is the same one this build's own error message gives. A guard here fires
     on a date no commit can change, and a red re-check commits NOTHING — not
     the offending row, every posting. That is exactly what happened on
     2026-09-17, when one posting's backdated closing date crossed the July
     roll and held the whole site's data for the next ten hours. */
  const backwards = backdatedDeadlines(rows);
  if (backwards.length) {
    log(`${backwards.length} posting(s) carry a date BEFORE their own posting ` +
        'date — reported, never repaired; correct the date on the posting:');
    for (const b of backwards.slice(0, 8)) {
      log(`  ! ${b.id}  ${b.field} ${b.date} is before posted ${b.posted}`);
    }
  }

  if (bareCheck(await readJson(YEARCHECK, null)) === bareCheck(yearCheckDoc)) {
    // unchanged — say nothing, and above all write nothing
  } else if (DRY) {
    log('--dry-run: not writing jobs-yearcheck.json.');
  } else {
    await writeFile(YEARCHECK, JSON.stringify(yearCheckDoc, null, 1) + '\n');
    log(`wrote ${path.relative(process.cwd(), YEARCHECK)} (${yearCheck.length} to review)`);
  }

  /* vocab.json is written on ITS OWN diff, not with jobs.json: it also reads
     the Universities directory, which the legacy import can change on a day no
     posting moved. `generated` is ignored in the comparison, so an unchanged
     vocabulary commits nothing. */
  const vocabText = serialiseVocab(vocab);
  if (sameVocab(await readJson(VOCAB, null), vocab)) {
    log('the posting form\'s vocabulary is unchanged.');
  } else if (DRY) {
    log('--dry-run: not writing vocab.json.');
  } else {
    await writeFile(VOCAB, vocabText);
    log(`wrote ${path.relative(process.cwd(), VOCAB)} ` +
        `(${vocab.universities.length} universities, ${vocab.schools.length} schools, ` +
        `${vocab.units.length} departments)`);
  }

  /* data/name-fixes.json follows the same discipline as vocab.json: rewritten
     only from a SUCCESSFUL queue read (an unreachable queue changes nothing),
     and only when the fixes themselves changed — `generated` alone must not
     commit an identical file every run. It holds names only, never who
     suggested them: data/ is served to anyone who asks. */
  const fixesBare = (v) => JSON.stringify((v && v.fixes) || []);
  if (fixesFresh && fixesBare(committedFixes) !== fixesBare({ fixes })) {
    if (DRY) {
      log('--dry-run: not writing name-fixes.json.');
    } else {
      await writeFile(FIXES,
        JSON.stringify({ generated: now.toISOString(), fixes }, null, 1) + '\n');
      log(`wrote ${path.relative(process.cwd(), FIXES)} (${fixes.length} correction(s))`);
    }
  }

  /* ------------------------------------------ tell the admin what changed

     Every EDIT to a published posting, and every takedown, goes to the admin
     as a before/after — the owner's request: an edit goes live automatically,
     and the human finds out rather than having to notice. Computed from the
     rows (PUBLIC_FIELDS), so bookkeeping writes never produce an e-mail.

     Best-effort by design: with SMTP unset the mail plumbing PRINTS the
     message into this log instead — the record still exists, just not in an
     inbox — and a send failure never stops the publish; the change is already
     live, which is the point. */
  if (process.env.OA_CHANGE_REPORT && !DRY) {
    // Replace the pending report on every rebuild, including a no-change retry.
    await writeFile(process.env.OA_CHANGE_REPORT, 'null\n');
  }
  if (before !== after && !DRY && (!process.env.OA_REBUILD || process.env.OA_CHANGE_REPORT)) {
    try {
      if (changes.edits.length || changes.takedowns.length) {
        const mail = await import('./_mail.mjs');
        const tx = await mail.transport();
        const what = [
          changes.edits.length && `${changes.edits.length} edited`,
          changes.takedowns.length && `${changes.takedowns.length} taken down`,
        ].filter(Boolean).join(', ');
        /* WHO made each change (owner, 2026-09-02: "for each edit … the name
           and email of user who edited"). The honest answer this pipeline can
           give: the shared postedBy rule, over the posting's own document
           where one exists. A `ref` is issued by the form and by nothing
           else, so it is the join that can only ever find the poster's own
           document; a row without one is the crawler's or the legacy
           import's, and postedBy names the source. The day this shipped,
           all eight "edits" in the reported message were the tracking-sheet
           crawler republishing a degraded read — a fact the message gave the
           maintainer no way to see. */
        /* SCOPED TO THE OWNER, as every other join on `ref` here is (keyOf,
           removalSpecs): the reference is minted in the browser, bounded by
           length alone and published, so keyed on it alone a document
           carrying somebody else's reference named the wrong person in the
           maintainer's inbox. The row publishes its owner tag; a document
           that does not derive it is not the poster's own. */
        const docByRef = new Map();
        for (const d of live.concat(pulled)) {
          const v = d.data() || {};
          if (v.ref) docByRef.set(v.ref + '|' + (ownerTag(v.uid) || ''), v);
        }
        const whoFor = (row) => postedBy(
          (row && row.ref && docByRef.get(row.ref + '|' + String(row.owner || ''))) || null, row);
        const message = {
          to: process.env.ADMIN_NOTIFY || 'kstouras@gmail.com',
          subject: `[OA] Job postings changed: ${what}`,
          html: mail.shell({
            title: 'Job postings changed',
            bodyHtml: renderChangesHtml(changes, { whoFor }),
            manageUrl: null,
          }),
        };
        if (process.env.OA_CHANGE_REPORT) {
          await writeFile(process.env.OA_CHANGE_REPORT, JSON.stringify(message));
          log(`change report prepared: ${what}; notification waits for successful publication`);
        } else {
          await mail.send(tx, message);
          log(`change e-mail: ${what} -> ${process.env.ADMIN_NOTIFY || 'kstouras@gmail.com'}` +
              (tx ? '' : ' (printed only — SMTP is not configured)'));
        }
      }
    } catch (e) {
      warn(`change e-mail failed (${e.message}) — the changes are live regardless`);
    }
  }

  if (DRY) {
    if (db) await retireJobs(db, { now, publishedRows: existing, dryRun: true });
    return;
  }

  /* Only now stamp Firestore. A failure here is recoverable: the row is
     already in the file, and re-publishing it next run replaces it in place.

     CHUNKED, because Firestore caps a batched write at 500 documents: one
     batch would collect a whole backlog and then throw on commit — AFTER the
     file was written — leaving every submission queued and re-collected
     forever. */
  const writes = [];
  for (const f of fresh.filter((x) => x.queued)) {
    /* The id the row was PUBLISHED under. `uniqueIds` renames a same-day
       collision by returning a NEW object (`-2`, `-3`), so `f.row.id` is the
       id the row was born with, not the one in the file — and a takedown
       keyed on that stamp named the OTHER row and was refused for ever. */
    const published = rows.find((r) => f.row.ref
      ? (r.ref === f.row.ref && (r.owner || '') === (f.row.owner || ''))
      : ((r.id === f.row.id || r.id.indexOf(f.row.id + '-') === 0) &&
         r.posted === f.row.posted && r.department === f.row.department));
    writes.push([f.id, {
      status: 'published',
      publishedAt: new Date(),
      publishedId: (published && published.id) || f.row.id,
    }]);
  }

  /* A WITHDRAWAL IS RETIRED ONLY ONCE IT HAS ACTUALLY TAKEN EFFECT. `removed`
     takes the document out of the `withdrawn`/`hidden` query — it is the only
     handle the build has on that removal — so stamping one whose row is still
     published makes the failure PERMANENT, and silent: no later run can
     retry, and nothing anywhere says why the posting is still there. It used
     to be stamped unconditionally, which is what turned an owner-tag mismatch
     from one bad build into a posting that could never be taken down. */
  const stillThere = [];
  for (const d of pulled) {
    if (d.data().status !== 'withdrawn') continue;   // 'hidden' stays hidden
    const mine = removeSpecs.filter((x) => x.docId === d.id);
    if (mine.length && rows.some((r) => mine.some((x) => specMatches(x, r)))) {
      stillThere.push(d.data().ref || d.id);
      continue;
    }
    writes.push([d.id, { status: 'removed', removedAt: new Date() }]);
  }
  if (stillThere.length) {
    warn(`${stillThere.length} withdrawal(s) did not reach their posting and are left to ` +
         `retry rather than marked done: ${stillThere.slice(0, 5).join(', ')}`);
  }
  for (let i = 0; i < writes.length; i += 400) {
    const batch = db.batch();
    for (const [id, patch] of writes.slice(i, i + 400)) batch.update(col.doc(id), patch);
    await batch.commit();
  }
  if (writes.length) log(`stamped ${writes.length} submission(s) in Firestore`);
  const retired = db ? await retireJobs(db, { now, publishedRows: existing }) : { deleted: 0, wouldDelete: 0, stamped: 0 };
  if (retired.deleted || retired.wouldDelete || retired.stamped) {
    log(`30-day job retention: ${retired.deleted} deleted, ${retired.wouldDelete} would delete, ${retired.stamped} legacy clocks started`);
  }
}

/* Run only as the entry point, so the selftest can import syncSheetMirrors and
   drive it against a stand-in collection — the same guard migrate-to-firestore
   already uses. Importing this file used to RUN the build. */
/* `pathToFileURL`, not a template string: a raw path and a file URL are not the
   same text the moment the path holds a space or anything else a URL escapes
   (this repository carried a directory called `back up` until it was renamed
   `_backup`, and a checkout path can hold a space anywhere). Compared as
   strings, the two differ, main() is never called, and the process exits 0
   having printed nothing — a scheduled publish that goes green while
   publishing nothing, which is the worst failure available to it.

   The argv[1] guard is for `node -e`, where there is no entry script at all:
   pathToFileURL(undefined) throws, and this file is IMPORTED by the selftest
   as well as run. */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    // A build failure must not wedge the workflow into a red state forever; the
    // next scheduled run retries from the same queue.
    console.error('build-jobs failed:', err);
    process.exit(1);
  });
}
