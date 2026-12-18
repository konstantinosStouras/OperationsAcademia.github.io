/* ---------------------------------------------------------------------------
   Operations Academia — accounts (sign in / register / account menu).

   THE LIVE COPY (promoted from /v3/ on 2026-08-17; /v2/ keeps its own
   frozen one). Its presentation was decided on 2026-08-16:

     - the signed-out control is a proper "Sign in" pill;
     - the signed-in chip greets the person by NAME (owner, 2026-08-17); its
       menu opens with a "SIGNED IN AS <e-mail>" block and a link to
       account.html labelled "My personal area", then the section links —
       except for the maintainer, whose "Admin area" row sits ABOVE the
       personal area (owner, 2026-08-24: the review desk is what they open
       the menu for);
     - the sign-in / registration modal is redesigned: brand header, one mode
       at a time (sign in ⇄ create account), and registration collects the
       whole profile up front (first/last name and AFFILIATION, all three
       compulsory — the affiliation since 2026-09-05, owner; plus an optional
       website and an ORCID iD the card calls highly recommended — owner,
       2026-08-17; NO confirm-password field) with a Terms/Privacy consent,
       and a "Back to site" escape. The profile card is deliberately NOT held
       to the same rule on an ordinary Edit: it is the EDIT surface, and an
       account correcting its name or its photograph is not asked to invent
       an affiliation there. What DOES compel one, since 2026-09-28 for every
       account and since 2026-09-14 for a Google or ORCID one, is the GATE
       (needsProfile below): an account short of a name, an affiliation or an
       address is held at that same card, signed out for everything else,
       until it answers;
     - a successful REGISTRATION lands on account.html (the personal area
       welcome), while a plain sign-in stays where the reader was;
     - the off-canvas copy paints into this design's mobile SHEET, at its
       static #oa-np host — there is no main.js-built #navPanel here. (The
       2026 design archived at /v2/ keeps its own copy of this file, which
       still does the #navPanel dance its pages need.)

   Modelled on the /lit/ accounts core, reduced to what OA needs. Loads on every
   page that includes it and paints a header control in #oa-account.

   Two invariants carried over from /lit/, both learned the hard way there:

   1. A SIGNED-IN USER IS NEVER SHOWN THE SIGN-IN MODAL AGAIN. Firebase resolves
      the session asynchronously, so between first paint and onAuthStateChanged
      the app does not yet know who you are. We paint from a localStorage hint
      (oaAuthHint) during that window, oaOpenAuth() no-ops while signed in, and
      any action taken mid-restore is QUEUED by whenSignedIn() instead of
      bouncing the user to a sign-in box they do not need.

   2. INERT UNTIL CONFIGURED. With no Firebase project the control renders a
      disabled, explanatory state — never a broken one.

   It also carries the DUPLICATE-ACCOUNT MERGE (see the long comment above
   openMerge). Sign-in offers Google, ORCID and e-mail/password, and those are
   three different identities as far as Firebase is concerned: the same person
   registering with Google in October and with ORCID in November ends up with
   two accounts, each holding half of their alerts and postings. So do two
   different Gmail addresses. The repair is user-initiated and provable, and
   the prevention is provider linking.
   --------------------------------------------------------------------------- */
(function () {
  'use strict';

  var HINT_KEY = 'oaAuthHint';
  /* The picture is kept in a key of its OWN, not in the hint, for two
     reasons that both matter more than the tidiness of one object:

     1. every page's <head> parses HINT_KEY before the first paint, to decide
        whether to reserve the chip's space. A 25 KB JPEG data URL inside that
        object would be parsed there too, on the main thread, in front of
        everything — spending the very milliseconds this is all trying to save.
     2. the archived /v2/ tree is the same origin and writes HINT_KEY in its
        own (frozen) shape. A field it does not know about is a field it
        silently deletes; a separate key is one it never touches. */
  var PHOTO_KEY = 'oaAcctPhoto';
  /* The uid of a password account whose address is not confirmed yet. It
     exists because the archived /v2/ tree shares this origin and writes the
     hint for ANY signed-in user, pending ones included (its accounts module
     is frozen and knows nothing of the gate), so a pending account that
     opened one archived page would paint the next live page signed in, cards
     unlocked, until the SDK contradicted it. A hint naming this uid is read
     as no hint at all (readHint), here and in every page's <head> snippet.
     The marker is cleared the moment that account becomes usable. */
  var PENDING_KEY = 'oaAuthPending';
  /* `pending`: the session is a password account whose address has not been
     confirmed yet. It is SIGNED OUT for everything but the "Check your inbox"
     card, which is what the branches below on state.pending are for. */
  var state = { user: null, resolved: false, profile: null, failed: false, pending: false };
  var queue = [];
  var listeners = [];
  /* Set the instant a sign-up navigates to the personal area, so nothing opens
     a modal on the page being left behind (see finish() in openAuth). */
  var leaving = false;

  /* A REGISTRATION IN FLIGHT. The SDK tells its auth listeners about a new
     account BEFORE createUserWithEmailAndPassword resolves, and the listener's
     own answer to a pending account is to open the "Check your inbox" card
     with the lede that says nothing was sent and a live "Send the e-mail"
     button. So for the length of the profile write that card was drawn OVER
     the still-open register form and then replaced by the right one, a flash
     on a fast connection and the wrong card for good on a slow one. The
     register card opens its own; while this is set the listener opens none.
     Cleared on every path out of the chain, the refusal included. */
  var regBusy = false;

  /* ------------------------------------------------------------------ utils */

  function $(sel, root) { return (root || document).querySelector(sel); }

  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function readHint() {
    try {
      var h = JSON.parse(localStorage.getItem(HINT_KEY) || 'null');
      // a hint the archive wrote for an account that is still pending
      if (h && h.uid && localStorage.getItem(PENDING_KEY) === h.uid) return null;
      return h;
    } catch (e) { return null; }
  }

  /** Remember that this account is pending (see PENDING_KEY), or that it no
      longer is. Only the account named is ever cleared: a marker for some
      other uid is somebody else's business on a shared machine. */
  function markPending(uid, pending) {
    try {
      if (pending) localStorage.setItem(PENDING_KEY, uid);
      else if (localStorage.getItem(PENDING_KEY) === uid) localStorage.removeItem(PENDING_KEY);
    } catch (e) { /* private mode */ }
  }

  /* A profile photo is a 192x192 JPEG data URL (see the canvas in openProfile),
     which is ~10-25 KB — small enough to keep beside the name, and worth
     keeping: it is what lets the FIRST paint of the chip be the right picture
     instead of the initials disc that used to sit there until Firestore
     answered. The cap is a belt: a provider URL is a few hundred bytes, and a
     data URL that has somehow grown past this is dropped rather than risking
     the whole hint against localStorage's quota. */
  var HINT_PHOTO_MAX = 96 * 1024;

  /** `name` overrides what we store for the next page load. Firebase gives a
      password account no displayName, so the name we display comes from the
      Firestore profile — pass it in once that read has landed, or the hint
      would only ever carry an empty string.

      The photo and the chip's measured width are carried for the same reason
      as the name: everything the header needs to paint ITS FINAL FORM on the
      first frame, before Firebase has said a word. Both are optional and both
      are re-derived from the truth (the Firestore profile) as soon as it
      lands, so a stale one is corrected within the same page load. */
  /** Keep the pre-paint reserve in step with what is actually painted.

      The snippet in every page's <head> stamps this attribute once, from the
      hint, before the first paint — which is the whole point of it. But it is
      then a statement about a page that goes on living: sign out at a wide
      window and the chip becomes a 96px "Sign in" button while the attribute
      still says 'in', so the stylesheet holds a 186px floor open and the
      button floats 90px in from the edge with a hole beside it. The same
      shape appears when the hint says signed-in and Firebase says otherwise —
      an expired or revoked session. Whoever changes the answer says so. */
  function stampAuthState(signedIn) {
    try {
      document.documentElement.setAttribute('data-oa-auth', signedIn ? 'in' : 'out');
      document.querySelectorAll('[data-oa-home-jobs]').forEach(function (link) {
        link.setAttribute('href', signedIn ? 'jobs' : '#jobs');
      });
    } catch (e) { /* nothing sane to do */ }
  }

  function writeHint(u, name) {
    stampAuthState(!!u);
    try {
      if (u) {
        var prev = readHint();
        var mine = prev && prev.uid === u.uid ? prev : null;
        if (name === undefined) {
          // Called before the profile read has landed. Keep whatever name the
          // previous visit resolved for this same account rather than blanking
          // it — otherwise the hint can never carry a name at all.
          name = (mine && mine.name) || '';
        }
        localStorage.setItem(HINT_KEY, JSON.stringify({
          uid: u.uid, email: u.email || '', name: name || u.displayName || '',
          w: (mine && mine.w) || 0
        }));
        markPending(u.uid, false);       // a hint is only written for a usable session
        writePhotoHint(u);
      } else {
        localStorage.removeItem(HINT_KEY);
        localStorage.removeItem(PHOTO_KEY);
      }
    } catch (e) { /* private mode — the hint is an optimisation, not a requirement */ }
  }

  /** Remember (or forget) this account's picture, from the loaded profile —
      the truth — and never from what was remembered before.

      THREE cases, not two, and the third is the guard: the profile has not
      been read yet, in which case we know NOTHING and must leave whatever the
      last visit stored exactly where it is. Writing '' there would put the
      initials disc back for one page load, which is the whole bug; carrying
      the old value forward when the profile HAS been read and says there is no
      photo would resurrect a picture the user had just removed. */
  function writePhotoHint(u) {
    var own = u && state.user && u.uid === state.user.uid;
    var p = own ? state.profile : null;
    if (!p) return;                                   // unknown — leave it alone
    var ph = hintablePhotoSrc(p.photo || (u && u.photoURL) || '');
    try {
      if (!ph) { localStorage.removeItem(PHOTO_KEY); return; }
      localStorage.setItem(PHOTO_KEY, JSON.stringify({ uid: u.uid, photo: ph }));
    } catch (e) {
      /* Out of quota, or private mode. The picture is the biggest thing we
         store and the least important — dropping it costs one initials disc on
         the next load and nothing else, so it must never take the name with
         it (which is why it is not in the same setItem as the name). */
      try { localStorage.removeItem(PHOTO_KEY); } catch (e2) { /* nothing to do */ }
    }
  }

  /** The remembered picture for THIS account, or ''. Validated on the way out
      as well as on the way in, so the two can never disagree about what is
      allowed into an `img src`. */
  function readPhotoHint(uid) {
    if (!uid) return '';
    try {
      var rec = JSON.parse(localStorage.getItem(PHOTO_KEY) || 'null');
      if (!rec || rec.uid !== uid) return '';
      return hintablePhotoSrc(rec.photo);
    } catch (e) { return ''; }
  }

  /** A picture is only remembered if it is one we would be willing to put in
      an `img src` on the next page load, before any of this code has run.
      localStorage is same-origin, so this is not a boundary against an
      attacker who already has script on the page — it is a boundary against
      ourselves: whatever ends up in that key is painted by the head snippet's
      reserve and by avatarHTML, so it must be an image and nothing else. */
  function hintablePhotoSrc(ph) {
    ph = String(ph || '');
    if (!ph || ph.length > HINT_PHOTO_MAX) return '';
    if (ph.slice(0, 11).toLowerCase() === 'data:image/') return ph;
    if (ph.slice(0, 8).toLowerCase() === 'https://') return ph;
    return '';
  }

  /** What the chip measured last time, so the space it will occupy can be
      reserved BEFORE it exists (see the inline snippet in every page's head).
      Written only from a chip that is showing the name — the compact
      avatar-only chip the narrow layout paints would under-reserve the wide
      one, and an under-reserve is the shift this is here to prevent. */
  function rememberChipWidth(px) {
    if (!(px > 0)) return;
    try {
      var h = readHint();
      if (!h || !state.user || h.uid !== state.user.uid) return;
      var w = Math.ceil(px);
      if (h.w === w) return;
      h.w = w;
      localStorage.setItem(HINT_KEY, JSON.stringify(h));
    } catch (e) { /* private mode */ }
  }

  /** THE ACCOUNT'S REAL NAME, or nothing. The profile's own two fields first,
      then the name the PROVIDER handed over (Google's is a real name; ORCID
      need not send one at all) — and there the chain stops. It is deliberately
      the short half of `displayName` below: that one must always answer
      something, because it names the header chip, while this one is what goes
      on the maintainer's roster, where a guess is worse than a dash.
      The roster asked the chip for the name until 2026-09-16 and so could be
      told 'Account' or the left-hand half of an e-mail address, which then
      read as a complete row for ever — `gapsOf` in oa-users.js counts a row
      with a name as one that has answered, and the "N incomplete" figure
      beside it is the one number saying whether the asking is working. */
  function rosterName(u) {
    if (!u) return '';
    var p = state.profile;
    var full = p && [p.firstName, p.lastName].filter(Boolean).join(' ').trim();
    return full || u.name || u.displayName || '';
  }

  function displayName(u) {
    if (!u) return '';
    var real = rosterName(u);
    if (real) return real;
    // Auth has resolved but the profile read has not. A password account
    // carries no displayName, so without the hint the chip would drop from
    // "Jane Doe" to "jane.doe" for the length of one Firestore round trip, on
    // every single page load.
    var h = !state.profile && readHint();
    var hinted = (h && h.uid === u.uid && h.name) || '';
    return hinted || (u.email || '').split('@')[0] || 'Account';
  }

  /** Two letters for the avatar: the initials of the name we show, falling
      back to the first letter of the e-mail. Never empty — a blank disc reads
      as a broken image. */
  function initialsFrom(label, fallback) {
    var parts = String(label || '').replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/);
    var s = parts.length > 1
      ? parts[0].charAt(0) + parts[parts.length - 1].charAt(0)
      : (parts[0] || fallback || '?').slice(0, 2);
    return s.toUpperCase();
  }

  function initials(u) { return initialsFrom(displayName(u), u && u.email); }

  /** Initials for SOMEONE ELSE'S account — the one being merged into. It must
      not go through displayName(), which reads the signed-in account's own
      profile and would label the other account with this one's name. */
  function otherInitials(user) {
    user = user || {};
    return initialsFrom(user.displayName || (user.email || '').split('@')[0], user.email);
  }

  /** A stable colour per account, so the disc is recognisably "yours" and does
      not change between pages or sessions. Hue from a hash of the uid; the
      saturation and lightness are fixed, so every avatar has the same weight
      and the white initials always clear 4.5:1. */
  function avatarHue(u) {
    var s = String((u && (u.uid || u.email)) || ''), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
    return h;
  }

  /** The picture shown for the SIGNED-IN account: the one they set on their
      profile, else the one their provider (Google/ORCID) supplied, else
      nothing — the caller falls back to the initials disc. Only consults the
      loaded profile for the signed-in user's own account, so a merge dialog
      can never wear this account's photo on another account's row. */
  function profilePhoto(u, allowHint) {
    var own = u && state.user && u.uid === state.user.uid;
    var p = own ? state.profile : null;
    /* A LOADED PROFILE IS THE WHOLE ANSWER, which is what this function's own
       docstring says and what `photoSeeded` was added to make true. Falling
       through to the provider's picture meant Remove wrote `photo: ''` and
       every surface went on painting `u.photoURL` — and the Remove button,
       drawn only when `p.photo` is set, vanished with it, leaving the account
       showing a picture it had no control to take down. seedProfileFromUser
       still restores a provider picture for a profile that was never seeded,
       so nothing legitimate is lost. */
    if (p) return p.photo || '';
    if (u && u.photoURL) return u.photoURL;
    /* Nothing known yet — the restore window, and the ONLY place the
       remembered picture may speak. Three conditions, each load-bearing:

       - `allowHint`, passed by the header chip and by nothing else. The
         profile CARD draws its own avatar beside a Remove button that is
         drawn from the real profile, so a remembered picture there would
         offer no way to remove itself; the merge dialog draws ANOTHER
         account's row.
       - the uid matches, so this account's face can never appear on another
         account's row even where the hint is allowed.
       - `p` is null. A profile that HAS loaded and carries no photo is an
         account with no photo, and falling through there would resurrect a
         picture the user had just removed. */
    if (allowHint && !p && u && u.uid) return readPhotoHint(u.uid);
    return '';
  }

  /** The avatar disc: the photo when there is one, the initials otherwise
      (owner, 2026-08-17 — pre-fill from the provider, let the user set their
      own, fall back to the initials disc we already draw). */
  function avatarHTML(u, xl, allowHint) {
    var cls = 'oa-avatar' + (xl ? ' oa-avatar-xl' : '');
    var ph = profilePhoto(u, allowHint);
    if (ph) {
      /* The disc's size comes from CSS (.oa-avatar is a fixed square and the
         image fills it), so these attributes settle nothing about layout —
         they state the 1:1 ratio and the painted size, which is what keeps a
         slow-decoding image from being drawn at some other shape first.
         `fetchpriority=high` because this is the header's only image and it is
         above the fold; a profile photo is a data URL, so it costs no request
         at all, and a provider URL is one small request worth making early. */
      var px = xl ? 56 : 32;
      return '<span class="' + cls + '" aria-hidden="true"><img class="oa-avatar-img" ' +
        'src="' + esc(ph) + '" alt="" width="' + px + '" height="' + px + '" ' +
        'decoding="async" fetchpriority="high" referrerpolicy="no-referrer"></span>';
    }
    return '<span class="' + cls + '" aria-hidden="true" style="--oa-hue:' + avatarHue(u) + '">' +
      esc(initials(u)) + '</span>';
  }

  /* ------------------------------------------------------ identity helpers

     An OA account can be reached by three different sign-in methods, and the
     merge and the duplicate detection both need to reason about WHICH ones a
     given account carries. `providerData` is the only honest source for that —
     the profile document is user-editable and the auth e-mail is absent on an
     ORCID sign-in. */

  var PROVIDER_LABEL = {
    'google.com': 'Google',
    'oidc.orcid': 'ORCID',
    'password': 'e-mail and password'
  };

  function providerIds(u) {
    var pd = ((u || state.user || {}).providerData) || [];
    var out = [];
    for (var i = 0; i < pd.length; i++) if (pd[i] && pd[i].providerId) out.push(pd[i].providerId);
    return out;
  }

  function hasProvider(id, u) { return providerIds(u).indexOf(id) !== -1; }

  /** A password account whose address has not been confirmed. Only the
      password provider is gated: Google arrives verified by Google, and an
      ORCID sign-in carries no e-mail claim at all, so `emailVerified` there
      is false for ever and would lock the account out for nothing. The rules
      make the same distinction (verified() in _firestore.rules). */
  function needsVerification(u) {
    return !!(u && u.emailVerified === false && hasProvider('password', u));
  }

  /** AN ACCOUNT THAT HAS NOT SAID WHO IT IS, whichever way it signs in.
      Owner, 2026-09-14: "A registered new user should be able to log in with
      gmail or with their ORCID only after they have provided name and
      affiliation"; and 2026-09-28, of a roster row with dashes: "For any user
      that we don't have email and affiliation, create a pop-up window asking
      them to fill this information to their profile next time they join in
      order to be able to use this website. Else, they won't be able to see
      any of the non-public areas of the website." The answers are collected
      on the card that follows the sign-in, and until they are given the
      account is signed out for everything but that card, the shape the e-mail
      verification gate already has. Keyed on the same profileGaps the card is
      keyed on, so the gate and the card cannot disagree about what is owed:
      the name and the affiliation for everybody, and an address where the
      sign-in shares none (ORCID's does not), which is the 2026-09-12 rule.

      Until 2026-09-28 only a Google or ORCID account was held (providerOnly),
      and a password account with a gap was asked once a session on a card it
      could close, on the reasoning that it had answered a form at creation.
      The owner's second sentence ends that: the roster showed password
      accounts with dashes too, and an ask that can be closed is not what "in
      order to be able to use this website" asks for. providerOnly stays as a
      fact about the account (exported, and the selftest pins it); it no
      longer decides anything here. */
  function providerOnly(u) {
    return !!u && providerIds(u).length > 0 && !hasProvider('password', u);
  }
  function needsProfile(u, p) {
    return !!u && profileGaps(u, p).length > 0;
  }

  /** How the account is described to its owner: "Google", "ORCID", "Google
      and e-mail and password". Never a raw provider id. */
  function providerSummary(u) {
    var names = providerIds(u).map(function (p) { return PROVIDER_LABEL[p] || p; });
    if (!names.length) return 'this browser';
    if (names.length === 1) return names[0];
    return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
  }

  /** True when ORCID is the ONLY way into this account — the shape a duplicate
      registration takes, because ORCID's OIDC shares no e-mail address for
      Firebase to match an existing account on. */
  function isOrcidOnly(u) {
    var ids = providerIds(u);
    return ids.length === 1 && ids[0] === 'oidc.orcid';
  }

  /** The ORCID iD Firebase itself vouches for: the OIDC `sub`, which ORCID
      sets to the iD, surfaces as the provider record's uid. */
  function orcidFromProvider(u) {
    var pd = ((u || state.user || {}).providerData) || [];
    for (var i = 0; i < pd.length; i++) {
      if (pd[i] && pd[i].providerId === 'oidc.orcid') return normOrcid(pd[i].uid);
    }
    return '';
  }

  /**
   * Canonical ORCID iD, or '' when the input is not one.
   *
   * The last character is an ISO 7064 MOD 11-2 check digit, so a typo is
   * caught here rather than becoming an identity key that silently matches
   * nobody — which is the failure mode that matters: a mistyped iD would make
   * the duplicate detection quietly stop working for that account.
   */
  function normOrcid(v) {
    var s = String(v == null ? '' : v).toUpperCase().replace(/[^0-9X]/g, '');
    if (s.length !== 16) return '';
    var total = 0;
    for (var i = 0; i < 15; i++) {
      var d = s.charCodeAt(i) - 48;
      if (d < 0 || d > 9) return '';
      total = (total + d) * 2;
    }
    var check = (12 - (total % 11)) % 11;
    if (s.charAt(15) !== (check === 10 ? 'X' : String(check))) return '';
    return s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8, 12) + '-' + s.slice(12, 16);
  }

  /** Hex SHA-256, for the e-mail identity key. The key is HASHED so the
      accountKeys collection — which every signed-in user may read a single
      document of — never becomes a list of the site's e-mail addresses. */
  function sha256Hex(s) {
    if (!(window.crypto && crypto.subtle && window.TextEncoder)) {
      return Promise.reject(new Error('no-subtle-crypto'));
    }
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) {
        return ('0' + b.toString(16)).slice(-2);
      }).join('');
    });
  }

  function emailKey(addr) {
    var e = String(addr || '').trim().toLowerCase();
    if (!e) return Promise.resolve('');
    return sha256Hex(e).then(function (h) { return 'email:' + h; });
  }

  /* ------------------------------------------------------------------- chrome */

  var ICON = {
    post: '&#128221;',
    admin: '&#128736;',
    mine: '&#128203;',
    alerts: '&#9993;',
    messages: '&#128172;',
    profile: '&#128100;',
    feedback: '&#128172;',
    // the graduation cap account.html's candidate card already wears, so the
    // menu row and the card read as one thing
    cand: '&#127891;',
    // the forum (forum.html): two rooms under one handle scheme
    forum: '&#128488;'
  };

  /* THE FORUM IS BUILT AND NOT ANNOUNCED (owner, 2026-09-05: "do not add it
     on the top bar yet and don't mention it anywhere on the website yet. I
     want to pre-populate it with certain topics"). forum.html is served and
     reachable by typing its address, which is how the maintainer seeds the
     guide and the first threads; nothing on the site points at it.

     This is the ONE switch. Flipping it to true draws the Forum row on both
     menus, and the announce step named in CLAUDE.md puts the home page's
     button and its FAQ answer back in the same change. A hidden row is NOT
     the answer here: this site's own rule is that nothing merely hidden
     counts as withheld, so the markup is not written at all. */
  var FORUM_ANNOUNCED = true;

  /* Whether to DRAW the maintainer's menu entry. From the resolved session
     it is OAAccounts.isAdmin()'s exact test, verified address included; while
     the header still paints from the localStorage hint the address alone
     decides, because the hint does not carry verification. That is safe for
     the same reason every other admin gate here is: drawing a link grants
     nothing — the rules are the authorisation — and the hint only ever
     exists for a session that HAS resolved on this browser before. It also
     keeps the menu's FIRST paint its final form: the row does not pop in a
     second later when Firebase confirms what the hint already said. */
  function adminish(u) {
    if (!u || !window.OAFB || !OAFB.adminEmail) return false;
    if (String(u.email || '').toLowerCase() !== String(OAFB.adminEmail).toLowerCase()) return false;
    return u === state.user ? !!u.emailVerified : true;
  }

  function paint() {
    if (window.OAFeatureBadges) setTimeout(OAFeatureBadges.refresh, 0);
    // The off-canvas copy first: it must follow every state change even on a
    // page without #oa-account, and even down the early-return branches below.
    paintPanel();
    /* paint() REPLACES the menu's markup, so the badges have to be written
       back after every one of its branches — hence the deferral rather than a
       call beside the markup itself. Cheap: it reads localStorage, no network. */
    // (a pending account has no menu and no counts to paint)
    var countsFor = state.pending ? null : (state.user || readHint());   // the hint window paints its final form too
    if (countsFor && countsFor.uid) setTimeout(function () { paintCounts(readCounts(countsFor.uid)); }, 0);

    var host = $('#oa-account');
    if (!host) return;

    /* BOTH OF THESE DRAW A PILL, NOT A NAME CHIP, so both stamp the reserve
       OUT. The head's inline script has already guessed from the remembered
       hint, and these two branches returned without correcting it: a reader
       whose last visit was signed in got a 186px floor held open beside a
       96px pill, with a hole where the chip would have been. Whoever changes
       the answer says so, which is what stampAuthState is for. */
    if (!window.OAFB || !OAFB.enabled) {
      stampAuthState(false);
      host.innerHTML =
        '<span class="oa-acct-off" title="Sign-in is not switched on yet — ' +
        'the site is still being set up.">Sign in</span>';
      return;
    }

    if (state.failed) {
      stampAuthState(false);
      host.innerHTML =
        '<span class="oa-acct-off" title="We could not reach the sign-in ' +
        'service. Check your connection and reload.">Sign-in unavailable</span>';
      return;
    }

    /* An unverified password account gets neither the "Sign in" pill (it has
       an account) nor the name chip (it cannot use it yet): a distinct
       pending control that opens the "Check your inbox" card. The reserve is
       stamped OUT, since the control is a pill and not the chip. */
    if (state.pending && state.user) {
      stampAuthState(false);
      host.innerHTML =
        '<button type="button" class="oa-acct-btn oa-acct-pending" id="oa-verify-chip" ' +
          'title="' + esc(pendingTitle()) + '">' +
          (state.pending === 'profile' ? 'Finish registering' : 'Verify your e-mail') + '</button>';
      $('#oa-verify-chip').addEventListener('click', function () { openPendingCard(); });
      return;
    }

    var u = state.user || (!state.resolved ? readHint() : null);
    /* …and the reserve follows the control, not the other way round: the head
       stamped its guess from the hint before any of this ran, and this is the
       first moment anything KNOWS. */
    if (state.resolved || u) stampAuthState(!!u);
    if (!u) {
      host.innerHTML = '<button type="button" class="oa-acct-btn" id="oa-signin">Sign in</button>';
      $('#oa-signin').addEventListener('click', openAuth);
      return;
    }

    var hue = avatarHue(u);
    host.innerHTML =
      '<div class="oa-acct-wrap">' +
        // the chip greets the person by NAME (owner, 2026-08-17); the menu it
        // opens keeps "My personal area" as its first destination — except
        // for the maintainer, whose Admin area row leads (owner, 2026-08-24)
        '<button type="button" class="oa-acct-chip" id="oa-chip" aria-haspopup="menu" ' +
          'aria-expanded="false" title="My personal area">' +
          avatarHTML(u, false, true) +
          '<span class="oa-acct-n oa-message-badge" data-count="messages" hidden></span>' +
          '<span class="oa-acct-name">' + esc(displayName(u)) + '</span>' +
          '<span class="oa-caret" aria-hidden="true"></span>' +
        '</button>' +
        '<div class="oa-acct-menu" id="oa-menu" role="menu" hidden>' +
          '<div class="oa-acct-as">' +
            '<span class="oa-acct-eyebrow">Signed in as</span>' +
            '<strong>' + esc(displayName(u)) + '</strong>' +
            (u.email ? '<span class="oa-acct-mail">' + esc(u.email) + '</span>' : '') +
          '</div>' +
          /* Relative, like every link this design writes: that is what let
             the whole tree be previewed under a directory before it was
             promoted to the root, and what will let the next one do the same. */
          /* the maintainer's own row LEADS the menu (owner, 2026-08-24: the
             review desk, with how many items are waiting on it, sits above
             the personal area — it is what the maintainer opens the menu
             for). Every other visitor's menu is unchanged. */
          (adminish(u) ?
            '<div class="oa-acct-group">' +
              '<a role="menuitem" href="admin-area">' +
                '<span class="oa-mi" aria-hidden="true">' + ICON.admin + '</span>Admin area' +
                '<span class="oa-acct-n" data-count="admin" hidden></span></a>' +
            '</div>' : '') +
          '<div class="oa-acct-group">' +
            '<a role="menuitem" class="oa-acct-primary" href="account">' +
              '<span class="oa-mi" aria-hidden="true">&#128100;</span>My personal area</a>' +
            '<a role="menuitem" href="profile-analytics?type=candidate" data-held="cands" hidden><span class="oa-mi" aria-hidden="true">&#128202;</span>Profile Analytics <span class="oa-nav-new" data-profile-analytics-new hidden>New</span></a><a role="menuitem" href="profile-analytics?type=job" data-held="postings" hidden><span class="oa-mi" aria-hidden="true">&#128202;</span>Job Posting Analytics <span class="oa-nav-new" data-profile-analytics-new hidden>New</span></a>' +
          '</div>' +
          '<div class="oa-acct-group">' +
            '<a role="menuitem" href="post-a-job">' +
              '<span class="oa-mi" aria-hidden="true">' + ICON.post + '</span>Post a job</a>' +
            /* The two rows an account may not HOLD anything for (owner,
               2026-09-04: "my job postings should appear in the account menu
               of a user who has posted, otherwise it shouldn't show it
               there", and the same for a candidate profile). Both are born
               `hidden` and carry data-held; paintCounts — the one place that
               knows how many of each the account has — reveals a row under
               the SAME rule as its badge: the count is KNOWN and more than
               zero. A count not known yet draws neither row, rather than a
               row that may be wrong; the once-per-session refresh lands
               within a second, and the cache paints the final form before
               that on every later page. */
            '<a role="menuitem" href="my-postings" data-held="postings" hidden>' +
              '<span class="oa-mi" aria-hidden="true">' + ICON.mine + '</span>My postings' +
              '<span class="oa-acct-n" data-count="postings" hidden></span></a>' +
            /* post-a-candidate.html sends an owner straight to their own
               profile (redirectToOwnProfile in oa-candidateform.js), so the
               row needs no document id — which the count() aggregate could
               not give it anyway. */
            '<a role="menuitem" href="post-a-candidate" data-held="cands" hidden>' +
              '<span class="oa-mi" aria-hidden="true">' + ICON.cand + '</span>My candidate profile' +
              '<span class="oa-acct-n" data-count="cands" hidden></span></a>' +
            '<a role="menuitem" href="alerts">' +
              '<span class="oa-mi" aria-hidden="true">' + ICON.alerts + '</span>E-mail alerts' +
              '<span class="oa-acct-n" data-count="alerts" hidden></span></a>' +
            /* The one badge here that does NOT count the cards its page
               lists: it counts what is UNREAD, because a conversation you
               have read is not an empty one. messages.html says so. */
            '<a role="menuitem" href="messages">' +
              '<span class="oa-mi" aria-hidden="true">' + ICON.messages + '</span>Messages' +
              '<span class="oa-acct-n" data-count="messages" hidden></span></a>' +
            /* The forum. An ordinary row like Messages, drawn for every
               signed-in account, because the Open forum admits every
               verified account: the page itself decides which rooms the
               reader may enter (forumJoin answers that), so the menu needs
               no profile read and no data-held rule. The badge is born hidden
               and stays so in step 1; step 3 (private messages) fills it
               under the same rule as every other badge here. */
            (FORUM_ANNOUNCED
              ? '<a role="menuitem" href="forum">' +
                  '<span class="oa-mi" aria-hidden="true">' + ICON.forum + '</span>Forum' +
                  '<span class="oa-acct-n" data-count="forum" hidden></span></a>'
              : '') +
            '<button role="menuitem" type="button" id="oa-editprofile">' +
              '<span class="oa-mi" aria-hidden="true">&#9998;</span>Edit profile</button>' +
            '<a role="menuitem" href="feedback">' +
              '<span class="oa-mi" aria-hidden="true">' + ICON.feedback + '</span>Send feedback</a>' +
          '</div>' +
          '<button class="oa-acct-out" role="menuitem" type="button" id="oa-signout">' +
            '<span class="oa-mi" aria-hidden="true">&#8618;</span>Sign out</button>' +
        '</div>' +
      '</div>';

    var chip = $('#oa-chip'), menu = $('#oa-menu');
    measureChip(chip);
    function close() { menu.hidden = true; chip.setAttribute('aria-expanded', 'false'); }
    chip.addEventListener('click', function () {
      menu.hidden = !menu.hidden;
      chip.setAttribute('aria-expanded', menu.hidden ? 'false' : 'true');
    });
    document.addEventListener('mousedown', function (e) {
      if (!menu.hidden && !menu.contains(e.target) && !chip.contains(e.target)) close();
    }, true);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
    var so = $('#oa-signout');
    if (so) so.addEventListener('click', signOut);
    var ep = $('#oa-editprofile');
    // Through the queue, like every other mid-restore action (invariant 1).
    // This chip is painted from the localStorage hint BEFORE Firebase has
    // restored the session, so state.user is still null while the menu is on
    // screen — calling openProfile() directly showed a signed-in reader the
    // "Sign in to Operations Academia" box and threw their click away.
    if (ep) ep.addEventListener('click', function () { close(); whenSignedIn(function () { openProfile(); }); });
  }

  /** Remember how wide this chip actually is, for the reserve the next page
      load makes before the chip exists (the inline snippet in every <head>).

      TWICE, and the second time is the one that matters: the name is set in
      Inter, which arrives from Google Fonts AFTER first paint, and a chip
      measured in the fallback face is a chip measured at the wrong width. A
      re-measure once document.fonts has settled is what makes the remembered
      number the real one.

      Only where the name is SHOWN — the narrow header paints an avatar and its
      padding, a fixed size that has nothing to do with the name, and storing
      that would under-reserve the wide header, which is the shift this is here
      to prevent.

      ASK THE NAME, do not guess a breakpoint. This used to test
      `(min-width: 901px)`, which is the breakpoint v3.css uses — but oa-ui.css
      is loaded on these pages too and hides .oa-acct-name from 841px all the
      way to 980px, so between 901 and 980 the guard passed while the chip was
      avatar-only, and the width remembered from a laptop at 975px would
      under-reserve every wider window afterwards. A computed style cannot
      drift from the stylesheets the way a copied number can. */
  function measureChip(chip) {
    if (!chip) return;
    var nameEl = $('.oa-acct-name', chip);
    if (!nameEl || getComputedStyle(nameEl).display === 'none') return;
    var take = function () {
      if (!document.body.contains(chip)) return;   // a later paint replaced it
      rememberChipWidth(chip.getBoundingClientRect().width);
    };
    take();
    if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
      document.fonts.ready.then(take).catch(function () { /* no font API — the first measure stands */ });
    }
  }

  /* The same control, in the off-canvas panel. main.css hides #header-wrapper
     outright at ≤840px and main.js rebuilds the menu as #navPanel from #nav
     ALONE, so on a phone #oa-headnav — and with it the site's only sign-out —
     does not exist. CSS cannot rescue a subtree that is display:none from an
     ancestor, so the account control is painted a second time, into the
     panel. `link depth-0` are main.css's own panel classes; the identity line
     (.oa-np-as) is styled in oa-ui.css. main.js builds the panel at
     DOM-ready, which is AFTER this script's first paint — hence the one
     deferred retry. The panel's hideOnClick closes it after a tap for us. */
  function paintPanel() {
    // v3: the mobile sheet ships a STATIC #oa-np host in its footer — there
    // is no main.js off-canvas panel to wait for, so no polling either. A v3
    // page without the sheet simply has no panel copy.
    var box = document.getElementById('oa-np');
    if (!box) return;

    // Not configured, or unreachable: no entry at all. A dead "Sign in" link
    // in the panel would be the same silent no-op the header just fixed.
    if (!window.OAFB || !OAFB.enabled || state.failed) { box.innerHTML = ''; return; }

    // the pending control, mirrored into the sheet (same rule as the header)
    if (state.pending && state.user) {
      box.innerHTML = '<a class="link depth-0" id="oa-np-verify" href="#">' +
        (state.pending === 'profile' ? 'Finish registering' : 'Verify your e-mail') + '</a>';
      $('#oa-np-verify').addEventListener('click', function (e) {
        e.preventDefault();
        openPendingCard();
      });
      return;
    }

    var u = state.user || (!state.resolved ? readHint() : null);
    if (!u) {
      box.innerHTML = '<a class="link depth-0" id="oa-np-signin" href="#">Sign in</a>';
      $('#oa-np-signin').addEventListener('click', function (e) {
        e.preventDefault();
        openAuth();
      });
      return;
    }

    box.innerHTML =
      '<span class="oa-np-as"><strong>' + esc(displayName(u)) + '</strong>' +
        esc(u.email || '') + '</span>' +
      // the maintainer's Admin area leads here too, above the personal area
      // (owner, 2026-08-24) — the same order the header menu draws
      (adminish(u) ? '<a class="link depth-0" href="admin-area">Admin area</a>' : '') +
      '<a class="link depth-0" href="account">My personal area</a>' +
      '<a class="link depth-0" href="profile-analytics?type=candidate" data-held="cands" hidden>Profile Analytics <span class="oa-nav-new" data-profile-analytics-new hidden>New</span></a><a class="link depth-0" href="profile-analytics?type=job" data-held="postings" hidden>Job Posting Analytics <span class="oa-nav-new" data-profile-analytics-new hidden>New</span></a>' +
      // the same two held rows as the header menu, under the same rule —
      // hidden until paintCounts knows the account holds one (see paint())
      '<a class="link depth-0" href="my-postings" data-held="postings" hidden>My postings</a>' +
      '<a class="link depth-0" href="post-a-candidate" data-held="cands" hidden>My candidate profile</a>' +
      '<a class="link depth-0" href="messages">Messages</a>' +
      (FORUM_ANNOUNCED ? '<a class="link depth-0" href="forum">Forum</a>' : '') +
      '<a class="link depth-0" id="oa-np-profile" href="#">Edit profile</a>' +
      '<a class="link depth-0" id="oa-np-signout" href="#">Sign out</a>';
    $('#oa-np-profile').addEventListener('click', function (e) {
      e.preventDefault();
      whenSignedIn(function () { openProfile(); });
    });
    $('#oa-np-signout').addEventListener('click', function (e) {
      e.preventDefault();
      signOut();
    });
  }

  /* --------------------------------------------------------------- modals */

  /** Escape closes an open dialog. Both cards claim role="dialog"
      aria-modal="true", and a box a keyboard user cannot leave is not a modal
      — it is a trap. The only Escape handler in the file used to be the
      account menu's, registered only when the signed-in chip is painted, so a
      signed-out visitor's sign-in box had no key handler at all. */
  var FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]';

  /** The controls inside a card a keyboard can reach, in document order. */
  function focusables(card) {
    return Array.prototype.filter.call(card.querySelectorAll(FOCUSABLE), function (el) {
      return !el.disabled && !el.hidden && el.getAttribute('tabindex') !== '-1'
        && el.offsetParent !== null;
    });
  }

  function wireModalKeys(wrap, close) {
    document.addEventListener('keydown', function (e) {
      if (!wrap.parentNode || wrap.hidden) return;      // already closed
      if (e.key === 'Escape') { close(); return; }
      /* aria-modal="true" promises a dialog the keyboard cannot leave by
         Tab, and the browser does nothing to keep that promise: Tab walked
         out of the card into the locked page behind it. So the last control
         wraps to the first and the first back to the last. */
      if (e.key !== 'Tab') return;
      var card = $('.oa-modal-card', wrap) || wrap;
      var items = focusables(card);
      if (!items.length) return;
      var first = items[0], last = items[items.length - 1], active = document.activeElement;
      var outside = !card.contains(active);
      if (e.shiftKey && (outside || active === first)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (outside || active === last)) { e.preventDefault(); first.focus(); }
    });
  }

  /** Take a card out of the page and put the keyboard back where it was:
      on the control that opened it when there is one, so closing a dialog
      never leaves focus on <body> behind a locked page. */
  function removeModal(wrap, backTo) {
    var inside = wrap.contains(document.activeElement);
    if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
    if (!inside) return;
    var back = backTo && $(backTo);
    if (back && typeof back.focus === 'function') back.focus();
  }

  /** A plain, honest box for when there is nothing to sign in WITH: the SDK
      never loaded, or the project is not configured yet. The gates on
      post-a-job and alerts put a prominent "Sign in" button in front of the
      reader; pressing it and having literally nothing happen — no modal, no
      message — is the one failure mode this site is not allowed to have. */
  function openNotice(text) {
    var old = $('#oa-notice');
    if (old) old.parentNode.removeChild(old);

    var wrap = document.createElement('div');
    wrap.className = 'oa-modal';
    wrap.id = 'oa-notice';
    wrap.innerHTML =
      '<div class="oa-modal-card" role="dialog" aria-modal="true" aria-labelledby="oa-notice-h">' +
        '<button type="button" class="oa-modal-x" aria-label="Close">&times;</button>' +
        '<h3 id="oa-notice-h">Sign-in is unavailable</h3>' +
        '<p class="oa-modal-lede">' + text + '</p>' +
        '<div class="oa-auth-actions">' +
          '<button type="button" class="button blue" id="oa-notice-ok">Close</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(wrap);

    function close() { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }
    wrap.addEventListener('click', function (e) { if (e.target === wrap) close(); });
    $('.oa-modal-x', wrap).addEventListener('click', close);
    $('#oa-notice-ok', wrap).addEventListener('click', close);
    wireModalKeys(wrap, close);
    $('#oa-notice-ok', wrap).focus();
  }

  /* ------------------------------------------------------------ profile card

     The name on the chip comes from here. Firebase gives us an e-mail and
     nothing else for a password account, so without this the header would
     greet everyone by the left-hand half of their address. Stored at
     profiles/{uid}, which the deployed rules already make owner-only — no
     rules change is needed to switch this on. */

  /* ---------------------------------------------- how many of each you have

     The menu says "My postings" and "E-mail alerts"; how MANY is the thing a
     reader actually wants from a menu, and the number is what tells them the
     page is worth opening at all.

     Three rules, because a menu is on every page of a static site and a read
     per page per visitor is a real cost:

       1. PAINT FROM THE CACHE FIRST. The count is remembered per account in
          localStorage beside the name hint, so the badge is there in the same
          frame as the menu rather than appearing a second later.
       2. REFRESH ONCE PER SESSION, not per page. A count() aggregate is a
          single read whatever the collection holds; sessionStorage keeps a
          walk around the site to one of them.
       3. AN EXACT COUNT IS FREE WHERE THE DATA IS ALREADY LOADED. The
          postings and alerts pages hold the real list, so they call
          OAAccounts.setCount() and the cache is corrected with no read at all
          — which is also what keeps the badge honest the moment you take a
          posting down.

     A count we do not KNOW shows nothing: no badge is honest, a 0 is not.
     Zero is also nothing to show — an empty badge beside "My postings" reads
     as a fault rather than as "none yet".

       4. A ROW IS DRAWN ONLY FOR WHAT THE ACCOUNT HOLDS (owner, 2026-09-04).
          "My postings" is listed only for an account that has made a job
          posting, and "My candidate profile" only for one that has filed a
          profile — a withdrawn profile still exists and is its owner's to
          restore, so nothing is excluded by status. The rows carry
          `data-held` and are hidden in the markup; paintCounts reveals one
          under the badge's own rule (known, and more than zero), so a count
          that is not known yet draws NEITHER row — never a row that may be
          wrong. The two decisions are one function on purpose: a row and its
          badge cannot disagree about whether there is anything there. */

  var COUNT_KEY = 'oa-acct-counts';
  var COUNT_SESSION = 'oa-acct-counts-fresh';

  function readCounts(uid) {
    if (!uid) return {};
    try {
      var all = JSON.parse(localStorage.getItem(COUNT_KEY) || 'null');
      return (all && all.uid === uid && all.n) || {};
    } catch (e) { return {}; }
  }

  function writeCounts(uid, counts) {
    if (!uid) return;
    try {
      localStorage.setItem(COUNT_KEY, JSON.stringify({ uid: uid, n: counts }));
    } catch (e) { /* private mode — the cache is an optimisation */ }
  }

  function paintCounts(counts) {
    /* ONE rule for a badge and for the row it sits on: the count is KNOWN
       and more than zero. */
    function held(what) {
      var n = counts[what];
      return typeof n === 'number' && n > 0 ? n : 0;
    }
    var nodes = document.querySelectorAll('.oa-acct-n[data-count]');
    Array.prototype.forEach.call(nodes, function (el) {
      var n = held(el.getAttribute('data-count'));
      var show = n > 0;
      el.textContent = show ? String(n) : '';
      el.hidden = !show;
      if (el.classList.contains('oa-message-badge')) {
        el.setAttribute('aria-label', show ? n + (n === 1 ? ' unread message' : ' unread messages') : '');
      }
    });
    /* …and the rows drawn only for what the account holds (rule 4): the
       header menu's and the phone sheet's alike, since both are in the
       document. Not a list of ids — whatever carries data-held follows. */
    var rows = document.querySelectorAll('[data-held]');
    Array.prototype.forEach.call(rows, function (el) {
      el.hidden = !held(el.getAttribute('data-held'));
    });
  }

  /** Exported: a page that has just loaded the real list corrects the cache. */
  function setCount(what, n) {
    var u = state.user;
    if (!u || typeof n !== 'number' || n < 0) return;
    var counts = readCounts(u.uid);
    if (counts[what] === n) return;
    counts[what] = n;
    writeCounts(u.uid, counts);
    paintCounts(counts);
  }

  /** One more of something, for a page that has just CREATED it and does not
      hold the list. The count may not be known yet — the once-a-session
      refresh may not have landed — and then one is the honest answer: the
      account holds at least the thing it has just made. The menu row that
      row governs appears from this moment rather than from the next
      session's refresh, which is what `data-held` promises. */
  function addCount(what, by) {
    var u = state.user;
    if (!u) return;
    var counts = readCounts(u.uid);
    var had = typeof counts[what] === 'number' ? counts[what] : 0;
    setCount(what, Math.max(0, had + (typeof by === 'number' ? by : 1)));
  }

  /** One read per collection, and only once per session. */
  function countOf(ref) {
    /* count() is an aggregate — one read whatever the collection holds. An
       older SDK without it falls back to fetching the documents, which is
       what the pages themselves do anyway. */
    if (typeof ref.count === 'function') {
      return ref.count().get().then(function (snap) {
        var d = snap && typeof snap.data === 'function' ? snap.data() : null;
        return d && typeof d.count === 'number' ? d.count : null;
      });
    }
    return ref.get().then(function (snap) { return snap ? snap.size : null; });
  }

  var messageUnsubscribe = null;
  var messageWatchVersion = 0;

  function watchMessages(u) {
    var version = ++messageWatchVersion;
    if (messageUnsubscribe) messageUnsubscribe();
    messageUnsubscribe = null;
    if (!u) return;
    OAFB.ready().then(function (fb) {
      if (version !== messageWatchVersion || !state.user || state.user.uid !== u.uid) return;
      messageUnsubscribe = fb.firestore().collection(OAFB.col.messages).doc(u.uid)
        .onSnapshot(function (snap) {
          if (version !== messageWatchVersion || !state.user || state.user.uid !== u.uid) return;
          var n = snap && snap.exists ? (snap.data() || {}).userUnread : 0;
          setCount('messages', typeof n === 'number' && isFinite(n) ? Math.max(0, Math.floor(n)) : 0);
        }, function () { /* Keep the last known count if the connection fails. */ });
    }).catch(function () { /* The next session can reconnect. */ });
  }

  function loadCounts(u) {
    if (!u) return;
    var uid = u.uid;
    watchMessages(u);
    paintCounts(readCounts(uid));

    var fresh = false;
    try { fresh = sessionStorage.getItem(COUNT_SESSION) === uid; } catch (e) { /* ignore */ }
    if (fresh) return;

    OAFB.ready().then(function (fb) {
      var db = fb.firestore();
      return Promise.all([
        countOf(db.collection(OAFB.col.jobSubmissions).where('uid', '==', uid))
          .catch(function () { return null; }),
        countOf(db.collection(OAFB.col.users).doc(uid).collection(OAFB.col.alerts))
          .catch(function () { return null; }),
        adminish(state.user) ? adminPending() : Promise.resolve(null),
        // The live thread listener owns this count; never overwrite it with a stale get.
        Promise.resolve(null),
        /* Candidate profiles — the row of the menu that exists only when
           there is something behind it (rule 4). The SAME query the
           candidate form's own one-profile check and account.html issue,
           which the rules already allow the owner
           (read: isOwner(resource.data.uid)); no status filter, because a
           withdrawn profile still exists and is its owner's to restore. */
        countOf(db.collection(OAFB.col.candidateSubmissions).where('uid', '==', uid))
          .catch(function () { return null; }),
      ]);
    }).then(function (r) {
      if (!state.user || state.user.uid !== uid) return;   // signed out mid-flight
      var counts = readCounts(uid);
      if (typeof r[0] === 'number') counts.postings = r[0];
      if (typeof r[1] === 'number') counts.alerts = r[1];
      if (typeof r[2] === 'number') counts.admin = r[2];
      if (typeof r[3] === 'number') counts.messages = r[3];
      if (typeof r[4] === 'number') counts.cands = r[4];
      writeCounts(uid, counts);
      paintCounts(counts);
      try { sessionStorage.setItem(COUNT_SESSION, uid); } catch (e) { /* ignore */ }
    }).catch(function () { /* no badge is the honest answer; never show a 0 */ });
  }

  /* ------------------------------------------- what is waiting for the admin

     The number beside "Admin area": pending job postings + candidate profiles
     held for the reveal + open feedback tickets + updates awaiting
     publication. Counted by assets/oa-adminarea.js
     (OAAdminArea.pendingCounts) — THE SAME function the Admin area page draws
     its summary tiles from, so the menu can never promise a different number
     than the page shows — and oa-news.js rides along because the news share
     must be decided through the one module every consumer of those decisions
     reads. Both scripts are fetched on demand, in the maintainer's own
     browser only: every other visitor pays nothing for this. */
  function adminPending() {
    return Promise.all([
      loadScript('assets/oa-news.js', 'OANews'),
      // the reveal instant (assets/oa-reveal.js): oa-adminarea's held-profiles
      // count asks it whether the profiles are out yet, and a page that never
      // loaded it would throw there and read the badge as null
      loadScript('assets/oa-reveal.js', 'OAReveal'),
      loadScript('assets/oa-adminarea.js', 'OAAdminArea')
    ]).then(function () {
      return window.OAAdminArea.pendingCounts();
    }).then(function (c) {
      return c && typeof c.total === 'number' ? c.total : null;
    }).catch(function () { return null; });
  }

  /** Load one of our own scripts once. A page that already carries the tag
      (admin-area.html, whats-new.html) may not have EXECUTED it yet — the
      tags are deferred — so an existing tag is waited on, by watching for the
      global it defines, rather than duplicated or trusted; a second oa-news
      execution would replace window.OANews and orphan its mounted lists.
      Relative like every asset URL here: all live pages sit at the root. */
  function loadScript(src, globalName) {
    if (window[globalName]) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      if (!document.querySelector('script[src="' + src + '"], script[src^="' + src + '?"]')) {
        var el = document.createElement('script');
        el.src = src;
        el.onerror = function () { reject(new Error('could not load ' + src)); };
        document.head.appendChild(el);
      }
      var waited = 0;
      (function poll() {
        if (window[globalName]) return resolve();
        waited += 50;
        if (waited > 10000) return reject(new Error(src + ' never defined ' + globalName));
        setTimeout(poll, 50);
      })();
    });
  }

  /* The text fields the profile form edits. `contactEmail` is drawn only
     where the sign-in shares no address of its own, so the loop that reads
     them back SKIPS a field the card did not render — a missing key leaves
     the stored value alone, which is what a merge write means. */
  var PROFILE_FIELDS = ['firstName', 'lastName', 'affiliation', 'website',
    'contactEmail'];
  /* Every key this file ever writes to profiles/{uid}: the five the form
     edits, the ORCID trio, and the picture with its seeded flag. The rules
     (profileKeys() in _firestore.rules) allow exactly these and no more,
     pinned both ways by the selftest, because the profile is the one write
     an account may make before its address is verified. */
  var PROFILE_DOC_KEYS = ['firstName', 'lastName', 'affiliation', 'website',
    'contactEmail', 'orcid', 'orcidVerified', 'orcidSeeded', 'photo',
    'photoSeeded'];

  /* ---------------------------------------------------------------------
     WHAT AN ACCOUNT STILL OWES — ONE DEFINITION, AND EVERYTHING READS IT.

     Owner, 2026-09-12, over a screenshot of the roster showing a row with no
     e-mail and a row with no affiliation: "during registration, no matter the
     registration way chosen, always ask for name, affiliation and an email.
     there are users without full data. update and merge."

     Three roads reach an account and only ONE of them asked all three
     questions. The password form asks for the name, the affiliation and the
     address, and has since 2026-09-05. A Google or ORCID sign-up answers
     nothing at all — the account is made by a popup with no fields — and was
     asked on the welcome card ONCE, with the mark spent whether or not the
     card was answered, so closing it left the gap open for ever. And ORCID's
     OIDC carries no e-mail claim, so the site never had an address for those
     accounts and nothing anywhere asked for one: the card SAID the provider
     shares no address and left it at that.

     So the ask is keyed on WHAT IS MISSING rather than on how the account was
     made, which also answers the "update" half — every account already
     registered is asked for whatever it never gave.

     `name` is the FIRST name alone. The password form goes on requiring a
     last name too, because that is a create-time rule and it can; this is the
     test that decides whether to ask AGAIN, and a person who goes by one name
     must not be asked for a second one every session for ever. Nagging is
     what makes a profile prompt hated, so the rule that repeats is the
     narrower one.

     `email` is the address the site can actually reach the person at: the
     sign-in address where there is one, else the one they typed. Never both
     — a card with two e-mail boxes is a card asking a question it has already
     answered. --------------------------------------------------------- */

  /** The address the site can reach this account at, or '' — the sign-in
      address first, because that one is Firebase's own word and the roster
      rule pins it; then the one the person typed, which is all an ORCID
      account can ever have. */
  function contactAddress(u, p) {
    return String((u && u.email) || '').trim() ||
      String((p || {}).contactEmail || '').trim();
  }

  /** What is still missing, in the order the card asks for it: any of
      'name', 'affiliation', 'email'. Empty means the account is complete. */
  function profileGaps(u, p) {
    p = p || {};
    var gaps = [];
    if (!String(p.firstName || '').trim()) gaps.push('name');
    if (!String(p.affiliation || '').trim()) gaps.push('affiliation');
    if (!contactAddress(u, p)) gaps.push('email');
    return gaps;
  }

  /** How each gap is named to the reader, and joined into one sentence. */
  var ASK_WORD = { name: 'your name', affiliation: 'your affiliation',
    email: 'an e-mail address' };

  function listWords(words) {
    words = words.filter(Boolean);
    if (words.length < 2) return words[0] || '';
    return words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1];
  }

  /* ------------------------------------------- the affiliation, from a list

     Owner, 2026-10-01: "When users register and need to provide us and write
     down their affiliation, show them a list of universities as a drop down
     menu for them to choose from, and also allow 'Add Other' for them to add
     anything not listed", the list being the site's own Universities page.

     ONE field, drawn the one way on every card that asks it (the registration
     card, the profile card's ask and its ordinary edit), and a REAL
     `<label for>` rather than a label wrapped round the box: the picker
     (assets/oa-combo.js) puts its list and its live status beside the box,
     and inside a wrapping label both would be read as part of the box's own
     name, and a press that lands on the label's note under a closing list
     would re-open it through the label's own activation.

     The picker itself is assets/oa-affiliation.js, loaded on demand with
     oa-combo.js and oa-schools.js the moment a card draws this field: every
     page carries this file, and only a card that asks the question should pay
     for the list. Until it lands, and wherever it cannot, the box is the plain
     text box it always was, so nothing here can stop anybody registering. */
  function affFieldHTML(o) {
    return '<div class="oa-aff-field' + (o.missing ? ' oa-missing' : '') + '">' +
      '<label for="' + o.id + '">Affiliation' +
        (o.optional ? ' <span class="oa-opt">(optional)</span>' : '') + (o.mark || '') + '</label>' +
      '<input type="text" id="' + o.id + '" name="affiliation" maxlength="160" ' +
        (o.required ? 'required aria-required="true" ' : '') +
        'autocomplete="organization" placeholder="Start typing your university" ' +
        'aria-describedby="' + o.id + '-note" value="' + esc(o.value || '') + '">' +
      '<span class="oa-opt oa-fine" id="' + o.id + '-note">' + o.note + '</span>' +
    '</div>';
  }

  /** What the field's note says: how the list works, and, where the card asks
      it of somebody new, where the answer goes. */
  var AFF_HOW = 'Choose your university from the list, or type its name and choose &ldquo;Add other&rdquo;.';
  var AFF_WHERE = ' Never shown with your name; a university new to our list is added to it.';

  function mountAffiliation(wrap, input) {
    if (!wrap || !input) return;
    loadScript('assets/oa-schools.js', 'OASchools')
      .then(function () { return loadScript('assets/oa-affiliation.js', 'OAAffiliation'); })
      .then(function () { return window.OAAffiliation.mount(input, { load: loadScript }); })
      .then(function (combo) {
        if (!combo) return;
        if (!wrap.isConnected) { combo.destroy(); return; }
        wrap.__oaAff = combo;
      })
      .catch(function () { /* the plain box is the answer */ });
  }

  /** The card is going: the picker's one document-level listener goes with it. */
  function dropAffiliation(wrap) {
    if (!wrap || !wrap.__oaAff) return;
    try { wrap.__oaAff.destroy(); } catch (e) { /* already gone */ }
    wrap.__oaAff = null;
  }

  /** The affiliation as it will be stored: the listed university the text
      names where it names one (the picker's own rule), else the text. A
      submit that races the list goes as typed, and the affiliation pass
      (_scraper/affiliations.mjs) settles it later on the same terms. */
  function settleAffiliation(v) {
    var t = String(v || '').trim();
    return window.OAAffiliation && t ? window.OAAffiliation.settleLoaded(t) : t;
  }

  /* A LOOSE, DELIBERATELY UNCLEVER ADDRESS TEST. It is asked of a box the
     reader typed into, on a field nothing authorises on, so the cost of
     refusing a legitimate address is far higher than the cost of accepting an
     odd one: something, an @, something, a dot, something, and no spaces. The
     browser's own type="email" check runs in front of it; this is what stops
     a box holding only spaces, which `required` accepts — the pair the
     affiliation and the two name fields already carry. */
  function looksLikeEmail(v) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
  }

  function profileDoc(fb, uid) {
    return fb.firestore().collection(OAFB.col.profiles).doc(uid);
  }

  /* THE ROSTER ROW. `registeredUsers` is a contentless tally by contract —
     and on the sibling /lit/ the same collection is PUBLIC-read — so the
     maintainer could count accounts and learn nothing else about them: the
     address is in the Firebase Auth record, which no browser can read for
     anyone but itself, and profiles/{uid} is owner-only. This writes the one
     row the Admin area's roster lists, and the rules pin `email` to
     request.auth.token.email so a row says what the account really signs in
     as rather than whatever its owner typed.

     ONCE PER SESSION, like the tally beside it and for the same reason — this
     is a flat multi-page site and a per-page write would cost a signed-in
     reader ten writes an visit. It costs one extra READ, which the tally does
     not, because `first` is write-once in the rules and the browser has to
     send back the value already stored; that read is the account's own row,
     which is why the rule lets a person read the row the site keeps on them.

     …AND THE AFFILIATION RIDES WITH THE NAME (owner, 2026-09-08: "show
     their affiliation in that list"). It is the profile's own field, read
     off `state.profile`, which loadProfile has settled before it calls this;
     written only when there IS one, since an affiliation is optional on the
     profile card for every account that predates the compulsory box. A
     profile SAVE calls this again with `again` set, past the once-a-session
     latch, so a corrected affiliation reaches the roster at once rather than
     at the next session; and the daily sync (sync-user-directory.mjs) copies
     the profile's value whole, which is also what CLEARS a roster row's
     affiliation once its owner blanks theirs — a merge here cannot remove a
     key, and a person who removed the field should not stay listed under it.

     Best-effort throughout: an undeployed rule, a private-mode storage
     exception or an offline moment must never block a sign-in, so every leg
     swallows its error exactly as the tally does. */
  function syncDirectoryRow(u, again) {
    if (!u || !window.OAFB) return;
    var latch = 'oaDir:' + u.uid;
    if (!again) {
      try { if (sessionStorage.getItem(latch)) return; } catch (e) { /* private mode */ }
    }
    var email = String(u.email || '');
    var affiliation = String((state.profile || {}).affiliation || '').trim();
    /* …and the address the person GAVE, where the sign-in shares none. It
       rides beside `email` rather than in it: the rules pin `email` to
       request.auth.token.email precisely so a roster row cannot lie about
       what an account signs in as, and an ORCID account has no such claim to
       pin. So the roster carries both and marks which is which. */
    var contactEmail = String((state.profile || {}).contactEmail || '').trim();
    try { sessionStorage.setItem(latch, '1'); } catch (e) { /* private mode */ }

    OAFB.ready().then(function (fb) {
      var ref = fb.firestore().collection(OAFB.col.userDirectory).doc(u.uid);
      var now = Date.now();
      return ref.get().then(function (snap) {
        var had = snap && snap.exists ? (snap.data() || {}) : null;
        var row = {
          /* `rosterName`, never `displayName`: the chip's last two rungs are
             the hint and the e-mail's local part, and a roster that prints
             "jane.doe" as a name says that account has answered when it has
             not. A row with no name reads as a dash, which is true. */
          name: String(rosterName(u) || '').slice(0, 200),
          seen: now,
          // write-once: send back what is stored, or open the row at now
          first: had && typeof had.first === 'number' ? had.first : now
        };
        /* Only when there IS one. A provider sign-in need not carry an e-mail
           claim (ORCID's does not), and the rules refuse an address that is
           not the caller's own — so sending an empty string would leave
           exactly those accounts off the roster entirely. They get a row with
           a name and their dates, and the roster shows "—". */
        if (email) row.email = email.slice(0, 200);
        if (affiliation) row.affiliation = affiliation.slice(0, 300);
        if (contactEmail) row.contactEmail = contactEmail.slice(0, 200);
        return ref.set(row, { merge: true });
      });
    }).catch(function () {
      /* rule not deployed yet, or offline — never block sign-in. Drop the
         latch so the next page load in this session tries again. */
      try { sessionStorage.removeItem(latch); } catch (e) { /* private mode */ }
    });
  }

  function loadProfile(u, preloaded) {
    state.profile = null;                // never carry the previous account's
    if (!u) return;
    var uid = u.uid;

    /** The account can change while the read is in flight — sign out, then
        sign in as someone else. Without this the older read wins and pins the
        previous person's name above the current person's e-mail, for the rest
        of the page's life. */
    function stillOurs() { return !!(state.user && state.user.uid === uid); }

    /* settleAccount has usually read the document already, to decide whether
       the account may enter at all, and hands it over here rather than paying
       the read twice on every page a member opens. */
    (preloaded !== undefined
      ? Promise.resolve({ exists: !!preloaded, data: function () { return preloaded; } })
      : OAFB.ready().then(function (fb) { return profileDoc(fb, uid).get(); }))
      .then(function (snap) {
        if (!stillOurs()) return;
        /* An EMPTY snapshot keeps whatever this session already holds for the
           same account: registration sets state.profile the moment the
           document is written, and this read — started by the auth event a
           beat earlier — usually lands first and used to null it, so on the
           pages that do not navigate after registering (the forms, alerts)
           the profile, and the ORCID typed into it, were gone for the page's
           life. A previous ACCOUNT's profile cannot survive here: this
           function nulls it on entry, before the read. */
        state.profile = (snap && snap.exists ? snap.data() : null) || state.profile || null;
        paint();
        // Write the name we actually SHOW back into the hint. Firebase leaves
        // displayName null for a password account, so without this the chip
        // changed identity on every page load — "jane.doe", then "Jane Doe"
        // once the profile read landed. On a flat static site that is every
        // navigation.
        writeHint(state.user, displayName(state.user));   // and the picture with it
        /* …and the roster row, from HERE rather than beside the tally, so it
           carries the name the site actually shows. Written before the seed
           below, which only ever fills a profile that was empty. */
        syncDirectoryRow(state.user);
        // A provider sign-in hands us the person's name and picture — seed
        // them into the profile FIRST (fill-empty, never overwriting typed
        // values), so a Google account arrives pre-filled and the first-run
        // prompt below only fires when there was truly nothing to seed.
        return seedProfileFromUser().then(function () {
          if (!stillOurs()) return;
          // A first-run account has no name yet. Ask once, and never again —
          // being nagged on every visit is what makes a profile prompt hated.
          // Keyed on the uid: a browser-wide flag meant the SECOND account on
          // a shared or lab machine was never asked at all, and stayed known
          // by the left-hand half of its e-mail address for ever.
          try {
            /* Taken FIRST and unconditionally, so the mark is spent whether or
               not the card ends up opening. It no longer DECIDES the ask —
               what is missing does (profileGaps above) — and what is left of
               its job is real: it is the credential's own word that this
               sign-in CREATED the account, which is what makes the card say
               "Welcome" rather than reopening as "My profile". */
            var fresh = !leaving && takeAskAffiliation(uid);
            var greeted = !!localStorage.getItem('oaProfileAsked:' + uid);
            var gaps = profileGaps(state.user, state.profile);
            /* ONCE A SESSION WHILE ANYTHING IS MISSING — not once per account,
               and not once per page. Once per ACCOUNT is what let a dismissed
               welcome card leave a gap open for ever, which is the defect this
               replaces; once per PAGE would be a modal on every navigation of
               a flat multi-page site, which is the nag the old rule was
               written to avoid. A session is the middle, and the card still
               closes on its X, on Escape and on the backdrop: the reader is
               asked again next time rather than trapped now.

               SINCE 2026-09-28 THIS IS THE FALLBACK, NOT THE RULE. An account
               with a gap is held at its card by settleAccount before it gets
               here at all, on arrival and on the lift that confirms its
               address alike, so this reaches only an account admitted because
               its profile could not be read then (and read fine a beat
               later), or entered without the SDK at all. */
            if (!leaving && gaps.length && takeSessionAsk(uid)) {
              localStorage.setItem('oaProfileAsked:' + uid, '1');
              openProfile(fresh || !greeted, { require: gaps });
            }
          } catch (e) { /* private mode */ }
          return seedOrcidFromProvider();
        });
      })
      .then(function () { claimAccountKeys(); })
      .catch(function () { /* rules not deployed yet — the chip still works */ });
  }

  /* Someone who registered WITH ORCID has already proved the iD to orcid.org,
     so record it without asking — it is what makes the duplicate detection
     below able to see that this sign-in and their older Google account are the
     same person. Written exactly once (`orcidSeeded`), so clearing the field
     later is respected rather than undone on the next page load. */
  /** Pre-fill the profile from what the sign-in provider already told us —
      Google supplies displayName and photoURL, ORCID a name (owner,
      2026-08-17). Fill-empty per field: a name or photo the person typed or
      uploaded themselves is never overwritten. */
  function seedProfileFromUser() {
    var u = state.user;
    if (!u) return Promise.resolve();
    var p = state.profile || {};
    var patch = {};
    if (!p.firstName && !p.lastName && u.displayName) {
      var parts = String(u.displayName).trim().split(/\s+/);
      if (parts.length > 1) {
        patch.firstName = parts.slice(0, -1).join(' ').slice(0, 300);
        patch.lastName = parts[parts.length - 1].slice(0, 300);
      } else if (parts[0]) {
        patch.firstName = parts[0].slice(0, 300);
      }
    }
    /* ONCE, and remembered — exactly as seedOrcidFromProvider does it. Testing
       `!p.photo` alone cannot tell "never seeded" from "the user pressed
       Remove", so a Google or ORCID account had its provider picture written
       straight back on the next page load and Remove could never stick. */
    if (!p.photo && !p.photoSeeded && u.photoURL) {
      patch.photo = String(u.photoURL).slice(0, 2000);
      patch.photoSeeded = true;
    }
    if (!Object.keys(patch).length) return Promise.resolve();
    return OAFB.ready()
      .then(function (fb) { return profileDoc(fb, u.uid).set(patch, { merge: true }); })
      .then(function () {
        if (!state.user || state.user.uid !== u.uid) return;
        state.profile = Object.assign({}, state.profile || {}, patch);
        paint();
        writeHint(state.user, displayName(state.user));
      })
      .catch(function () { /* best effort — the profile card can still ask */ });
  }

  function seedOrcidFromProvider() {
    var p = state.profile || {};
    var iD = orcidFromProvider();
    if (!iD || p.orcid || p.orcidSeeded) return Promise.resolve();
    var patch = { orcid: iD, orcidVerified: true, orcidSeeded: true };
    return OAFB.ready()
      .then(function (fb) { return profileDoc(fb, state.user.uid).set(patch, { merge: true }); })
      .then(function () {
        state.profile = Object.assign({}, state.profile || {}, patch);
        paint();
      })
      .catch(function () { /* best effort — never block sign-in on it */ });
  }

  /* A GOOGLE OR ORCID SIGN-UP NEVER SEES THE REGISTRATION FORM (owner,
     2026-09-05, having been shown that the compulsory affiliation reached one
     of the three ways in). Its account is created by a popup with no fields at
     all, and `seedProfileFromUser` then writes the provider's name, which makes
     `state.profile` truthy — so the first-run prompt below, keyed on having no
     profile, could never fire for exactly these accounts either. They are asked
     once, on the WELCOME card, and the ask is keyed on the SIGN-IN rather than
     on the account's shape: `isNewUser` is the credential's own word for "this
     account did not exist a moment ago", which is what "brand new" means here.
     Nothing else qualifies — a later sign-in, a provider LINKED to an existing
     account, and every account made before today are all untouched, which is
     the same "an edit must stay correctable" rule the profile card is held to.

     It is a MARK rather than a call because the sign-up usually navigates: the
     new account lands on its personal area, so the card has to open on the page
     it arrives at. Per uid, like `oaProfileAsked`, and taken exactly once. */
  var ASK_AFF = 'oaAskAffiliation:';

  function markAskAffiliation(uid) {
    try { localStorage.setItem(ASK_AFF + uid, '1'); } catch (e) { /* private mode */ }
  }

  /** True ONCE per account: reading it clears it, so the card asks and moves on. */
  function takeAskAffiliation(uid) {
    try {
      if (localStorage.getItem(ASK_AFF + uid) === null) return false;
      localStorage.removeItem(ASK_AFF + uid);
      return true;
    } catch (e) { return false; }
  }

  /* THE REPEAT, and its bound. `sessionStorage` is per tab-session, so an
     account that still owes something is asked when it arrives and then left
     alone for the rest of the visit however many pages it reads. Private
     mode throws on both calls; answering FALSE there is the safe direction —
     a browser that cannot remember being asked would otherwise be asked on
     every single page. */
  var ASK_SESSION = 'oaAskProfile:';

  function takeSessionAsk(uid) {
    try {
      if (sessionStorage.getItem(ASK_SESSION + uid)) return false;
      sessionStorage.setItem(ASK_SESSION + uid, '1');
      return true;
    } catch (e) { return false; }
  }

  function openProfile(firstRun, opts) {
    /* WHAT THIS CARD IS COMPELLING, and nothing else compels it: `require` is
       the caller's list (profileGaps' own answer), so every ORDINARY edit —
       the account page's Edit profile, the header chip — passes none and the
       card keeps its optional chips exactly as it always has. An account that
       predates a rule must stay able to correct its name or its photograph
       without answering a question it was never asked. */
    var req = (opts && opts.require) || [];
    function must(k) { return req.indexOf(k) >= 0; }
    var mustName = must('name'), mustAff = must('affiliation'), mustMail = must('email');
    var u = state.user;
    // a pending account has nothing to edit yet: the card that opens is the
    // one that lifts its gate, which under the profile gate is this card
    if (state.pending && !(opts && opts.gate)) { openPendingCard(); return; }
    if (!u) {
      // Belt and braces for invariant 1: mid-restore we do not yet know who
      // this is, so queue rather than bounce a signed-in reader to a sign-in
      // box. Only once auth has genuinely resolved to "signed out" is the
      // modal the right answer.
      if (!state.resolved) { whenSignedIn(function () { openProfile(firstRun, opts); }); return; }
      openAuth();
      return;
    }
    var old = $('#oa-profile');
    if (old) { dropAffiliation(old); old.parentNode.removeChild(old); }

    var p = state.profile || {};
    /* The picture and its two buttons, drawn from the profile AS IT STANDS,
       so a saved photo can be repainted in place (savePhoto below) rather
       than by reopening the whole card. */
    function photoSideHTML() {
      var pp = state.profile || {};
      return avatarHTML(u, true) +
        '<div class="oa-photo-row">' +
          '<button type="button" id="oa-photo-set">' +
            (profilePhoto(u) ? 'Change photo' : 'Add a photo') + '</button>' +
          (pp.photo ? '<button type="button" id="oa-photo-del">Remove</button>' : '') +
          '<input type="file" id="oa-photo-file" accept="image/*" hidden>' +
        '</div>';
    }
    var gated = !!(opts && opts.gate);
    /* THE ASK IS THE WHOLE CARD (owner, 2026-09-14, of a screenshot of the full
       profile card opening over the home page: "it's not clear to me that I
       would have to fill up a certain field here so that I don't see this
       popup again"). While something is being asked for, the card draws THAT
       and nothing else: the heading names it, the lede says why and who sees
       it, the missing box is outlined and holds the keyboard, and the button
       says what pressing it ends. The photograph, the website, the ORCID field
       and the connect rows wait for Edit account, where they belong. */
    var asking = req.length > 0;
    var owed = listWords(req.map(function (k) { return ASK_WORD[k]; }));
    var heading = asking
      ? (gated ? (firstRun ? 'Welcome! One more step' : 'One more step before you continue')
               : 'One thing we are missing')
      : (firstRun ? 'Welcome' : 'My profile');
    var lede = asking
      ? '<p class="oa-modal-lede oa-profile-ask">' +
          (gated
            ? 'To finish registering, please give ' + esc(owed) + '. You can use the site with your ' +
              esc(providerSummary(u)) + ' sign-in as soon as ' + (req.length > 1 ? 'they are' : 'it is') +
              ' saved. '
            : 'Please add ' + esc(owed) + ' below, so the site knows who has registered. ') +
          'What you give here is never published; only you and the site&rsquo;s maintainer ever see it.</p>'
      : '<p class="oa-modal-lede">Your name is how you appear in the header and on ' +
          'anything you post. Your affiliation is never shown with your name.</p>';
    function needMark() { return '<span class="oa-need" aria-hidden="true">needed</span>'; }
    /* Only the FIRST name is ever compelled here, for the reason profileGaps
       gives: this card can reopen, and a person who goes by one name must not
       meet a box they cannot satisfy. The password registration form still
       asks for both. */
    var nameRow = (!asking || mustName)
      ? '<div class="oa-prow' + (mustName ? ' oa-missing' : '') + '">' +
          '<label>First name' + (mustName ? needMark() : '') +
            '<input name="firstName" maxlength="80" autocomplete="given-name" ' +
            (mustName ? 'required ' : '') +
            'value="' + esc(p.firstName || '') + '"></label>' +
          '<label>Last name<input name="lastName" maxlength="80" autocomplete="family-name" ' +
            'value="' + esc(p.lastName || '') + '"></label>' +
        '</div>'
      : '';
    /* The affiliation is compulsory here only when the card is ASKING for it
       (a provider account that has not given one, the registration form's
       question put to the accounts that never saw the form). Every ordinary
       edit keeps the chip and keeps the box optional. */
    var affRow = mustAff
      ? affFieldHTML({ id: 'oa-prof-aff', missing: true, required: true, mark: needMark(),
          value: p.affiliation, note: AFF_HOW + AFF_WHERE })
      : (asking ? '' : affFieldHTML({ id: 'oa-prof-aff', optional: true,
          value: p.affiliation, note: AFF_HOW + AFF_WHERE }));
    var websiteRow = asking ? '' :
      '<label>Website <span class="oa-opt">(optional)</span>' +
        '<input name="website" maxlength="300" placeholder="https://…" type="url" ' +
          'value="' + esc(p.website || '') + '"></label>';
    /* ONE e-mail row, and which one depends on whether the site already has
       an address. A sign-in address is Firebase's own word and is shown as
       the fact it is; where the provider shares none (ORCID's OIDC does not)
       the row becomes a BOX, because until 2026-09-12 those accounts were
       simply unreachable and the card said so without ever asking. Never
       both: a second box beside an address the site already holds is a
       question already answered. Under an ask the row is drawn only when it
       is the thing being asked for. */
    var mailRow = (!asking || mustMail) ? emailRowHTML(u, p, mustMail) : '';
    if (mustMail) mailRow = mailRow.replace('class="oa-email-row"', 'class="oa-email-row oa-missing"');

    var wrap = document.createElement('div');
    wrap.className = 'oa-modal';
    wrap.id = 'oa-profile';
    wrap.innerHTML =
      '<div class="oa-modal-card oa-profile-card' + (asking ? ' oa-profile-asking' : '') + '" ' +
        'role="dialog" aria-modal="true" aria-labelledby="oa-profile-h">' +
        /* Under the gate the card is the one thing this account can use, so
           it has no X: answering, or signing out, is how it goes. */
        (gated ? '' : '<button type="button" class="oa-modal-x" aria-label="Close">&times;</button>') +
        '<div class="oa-profile-head">' +
          (asking ? '' : '<div class="oa-photo-side">' + photoSideHTML() + '</div>') +
          '<div>' +
            '<h3 id="oa-profile-h">' + heading + '</h3>' +
            lede +
          '</div>' +
        '</div>' +
        '<form id="oa-profile-form">' +
          nameRow + affRow + websiteRow + mailRow +
          /* …and the ORCID row is MASTER's (#173, the same owner message the
             day before): it points at the card's own Continue-with-ORCID
             pill, which creates the account WITH the iD, rather than arming a
             link against an account that does not exist yet. */
          (asking ? '' : orcidFieldHTML(p, u)) +
          '<div class="oa-auth-actions">' +
            '<button type="submit" class="button blue">' +
              (asking ? 'Save and continue' : 'Save profile') + '</button>' +
            /* Withheld while anything is required, since answering is what the
               card is for. Under the gate the only other way out is signing
               out, and the card says so; on the fallback ask (an account
               admitted before its profile could be read, see loadProfile) the
               X, Escape and the backdrop still close it, and the next page's
               gate is what makes postponing safe. */
            (gated
              ? '<button type="button" class="oa-linkbtn" id="oa-profile-signout">Sign out instead</button>'
              : (firstRun && !req.length
                  ? '<button type="button" class="oa-linkbtn" id="oa-profile-later">Not now</button>' : '')) +
          '</div>' +
        '</form>' +
        ((firstRun || asking) ? '' : otherAccountsHTML(p, u)) +
        '<p class="oa-auth-msg" id="oa-profile-msg" role="alert"></p>' +
      '</div>';
    document.body.appendChild(wrap);

    /* Under the gate nothing but answering (or signing out) closes the card:
       the backdrop and Escape are refused rather than unwired, because
       wireModalKeys still has to keep Tab inside it. `gated` is cleared by
       the save that lifts the gate, so the close that follows it goes through. */
    function close() { if (gated) return; wrap.hidden = true; }
    wrap.addEventListener('click', function (e) { if (e.target === wrap) close(); });
    var xBtn = $('.oa-modal-x', wrap);
    if (xBtn) xBtn.addEventListener('click', close);
    wireModalKeys(wrap, close);
    var later = $('#oa-profile-later', wrap);
    if (later) later.addEventListener('click', close);
    var leave = $('#oa-profile-signout', wrap);
    if (leave) leave.addEventListener('click', function () { signOut(); });
    wireOtherAccounts(wrap, close);
    // the affiliation is chosen from the site's own list (affFieldHTML)
    mountAffiliation(wrap, $('#oa-prof-aff', wrap));

    /* the keyboard lands in the first box that is being asked for */
    var first = $('#oa-profile-form .oa-missing input:not([disabled])', wrap) ||
      $('#oa-profile-form input', wrap);
    if (first) first.focus();

    /* ---- the profile picture: pick a file, crop square client-side, store a
       small data URL on the profile doc (~15 KB at 192px — no Storage bucket
       needed); Remove falls back to the initials disc everywhere. */
    function savePhoto(data) {
      var msg = $('#oa-profile-msg', wrap);
      if (msg) { msg.className = 'oa-auth-msg'; msg.textContent = 'Saving photo…'; }
      OAFB.ready()
        .then(function (fb) {
          return profileDoc(fb, state.user.uid).set({ photo: data }, { merge: true });
        })
        .then(function () {
          state.profile = Object.assign({}, state.profile || {}, { photo: data });
          /* The picture the NEXT page load paints from is derived from the
             profile, so it has to be re-derived here as well — every other
             writer of state.profile does it (loadProfile, seedProfileFromUser,
             the form submit). Without it, Remove left the old face in
             localStorage and the next navigation painted it again for the
             length of a Firestore read; a newly-added picture flashed as
             initials for the same window. */
          writeHint(state.user, displayName(state.user));
          paint();
          /* THE PICTURE IS REPAINTED IN PLACE. This used to call openProfile()
             with no arguments, which redrew the card from scratch: unsaved
             typing in the form went with it, and a WELCOME card compelling an
             affiliation came back as an ordinary card with the compulsion
             gone and the once-a-session ask already spent. Only the photo
             side changed, so only the photo side is redrawn. */
          var side = $('.oa-photo-side', wrap);
          if (side) { side.innerHTML = photoSideHTML(); wirePhoto(); }
          if (msg) { msg.className = 'oa-auth-msg is-ok'; msg.textContent = data ? 'Photo saved.' : 'Photo removed.'; }
          var set = $('#oa-photo-set', wrap);
          if (set) set.focus();
        })
        .catch(function () {
          if (msg) {
            msg.className = 'oa-auth-msg is-err';
            msg.textContent = 'We could not save the photo just now. Please try again.';
          }
        });
    }
    function wirePhoto() {
    var photoFile = $('#oa-photo-file', wrap);
    var photoSet = $('#oa-photo-set', wrap);
    if (photoSet) photoSet.addEventListener('click', function () { photoFile.click(); });
    if (photoFile) photoFile.addEventListener('change', function () {
      var file = photoFile.files && photoFile.files[0];
      if (!file) return;
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var S = 192;
        var c = document.createElement('canvas');
        c.width = S; c.height = S;
        var side = Math.min(img.naturalWidth, img.naturalHeight);
        c.getContext('2d').drawImage(img,
          (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2,
          side, side, 0, 0, S, S);
        URL.revokeObjectURL(url);
        savePhoto(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = function () { URL.revokeObjectURL(url); };
      img.src = url;
    });
    var photoDel = $('#oa-photo-del', wrap);
    if (photoDel) photoDel.addEventListener('click', function () { savePhoto(''); });
    }
    wirePhoto();

    $('#oa-profile-form', wrap).addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target, out = {};
      var msg = $('#oa-profile-msg', wrap);
      /* A field the card did not RENDER is skipped rather than read as an
         empty string: `contactEmail` is drawn only where the sign-in shares
         no address, and writing '' for it would blank an address the person
         gave on a card that never showed it to them. */
      PROFILE_FIELDS.forEach(function (k) {
        if (!f[k]) return;
        out[k] = String(f[k].value || '').trim().slice(0, 300);
      });
      /* the listed university the box names, the name the Universities page
         shows, where it names one (settleAffiliation) */
      if (out.affiliation) out.affiliation = settleAffiliation(out.affiliation).slice(0, 300);

      // The card's own lede says the profile is how you appear "on anything
      // you post", i.e. this field exists to be rendered as a link one day.
      // type="url" happily accepts `javascript:alert(1)` as a valid absolute
      // URL, so refuse anything we would not be willing to put in an href
      // rather than storing a stored-XSS seed for the first renderer.
      /* THE GUARDS FOR THE THREE COMPELLED BOXES, in the order the card asks
         them, each the pair the registration form already carries: `required`
         refuses an EMPTY box in the browser and is perfectly satisfied by one
         holding three spaces, which is exactly the value that would store an
         empty answer on a field the card has just insisted on. */
      if (mustName && !out.firstName) {
        msg.className = 'oa-auth-msg is-err';
        msg.textContent = 'Please give your name, so the site knows who you are.';
        f.firstName.focus();
        return;
      }

      if (mustAff && !out.affiliation) {
        msg.className = 'oa-auth-msg is-err';
        msg.textContent = 'Please give your affiliation, the university or company you are at.';
        f.affiliation.focus();
        return;
      }

      /* Checked whenever the box holds anything, required or not — a typed
         address the site cannot use is worse than none, because the roster
         then lists one and writing to it bounces. */
      if (f.contactEmail) {
        if (mustMail && !out.contactEmail) {
          msg.className = 'oa-auth-msg is-err';
          msg.textContent = 'Please give an e-mail address, so the site can reach you. ' +
            'You sign in with ' + providerSummary(u) + ', which does not share one with us.';
          f.contactEmail.focus();
          return;
        }
        if (out.contactEmail && !looksLikeEmail(out.contactEmail)) {
          msg.className = 'oa-auth-msg is-err';
          msg.textContent = 'That does not look like an e-mail address. ' +
            'It reads like you@university.edu.';
          f.contactEmail.focus();
          return;
        }
      }

      if (out.website && !/^https?:\/\//i.test(out.website)) {
        msg.className = 'oa-auth-msg is-err';
        msg.textContent = 'Please give a website address starting with http:// or https://.';
        return;
      }

      // The iD is only editable while it is UNVERIFIED — one we were handed by
      // an ORCID sign-in is shown as a chip and left alone.
      var orcidInput = f.orcid;
      if (orcidInput) {
        var typed = String(orcidInput.value || '').trim();
        if (typed) {
          var iD = normOrcid(typed);
          if (!iD) {
            msg.className = 'oa-auth-msg is-err';
            msg.textContent = 'That does not look like an ORCID iD. It has 16 digits, ' +
              'like 0000-0002-1825-0097 — copy it from your ORCID record.';
            orcidInput.focus();
            return;
          }
          out.orcid = iD;
        } else if ((state.profile || {}).orcidVerified) {
          /* AN EMPTY BOX MUST NOT WIPE A VERIFIED iD, and the welcome card is
             where that really happens: the card is drawn before
             seedOrcidFromProvider has landed (the ask fires between the two),
             so an ORCID sign-up meets a typed box, its iD arrives from the
             provider a beat later, and saving the card would then blank the
             one thing that sign-in proved. A verified iD is shown as a chip
             with no box at all, so the only way to reach this is that race,
             and the answer is to leave the field alone rather than to send an
             empty string for it. */
          delete out.orcid;
        } else {
          out.orcid = '';
        }
      }

      msg.className = 'oa-auth-msg';
      msg.textContent = 'Saving…';
      OAFB.ready()
        .then(function (fb) { return profileDoc(fb, state.user.uid).set(out, { merge: true }); })
        .then(function () {
          state.profile = Object.assign({}, state.profile || {}, out);
          /* THE GATE LIFTS HERE, and only here: an answer with nothing left
             owing is what "provided name and affiliation" means, and the
             account enters exactly as the auth event would have entered it. */
          if (gated && state.pending === 'profile' && !profileGaps(state.user, state.profile).length) {
            gated = false;
            liftGate(state.user);
          }
          paint();
          writeHint(state.user, displayName(state.user));   // the next page starts with the new name
          // …and the roster row follows the profile: the name it shows and
          // the affiliation it names, past the once-a-session latch.
          syncDirectoryRow(state.user, true);
          accountKeysChecked = false;      // a new iD is a new identity to claim
          claimAccountKeys();
          close();
        })
        .catch(function () {
          msg.className = 'oa-auth-msg is-err';
          msg.textContent = 'We could not save your profile just now. Please try again.';
        });
    });
  }

  /* The profile card's ONE e-mail row (see the note where it is drawn). A
     function because a link can change the answer while the card is open: an
     ORCID account that connects Gmail gains an address from Google, and the
     box asking for one must then give way to the address the account now
     signs in with. `mustMail` is the card's own compulsion, kept across the
     repaint by reading it off the row being replaced. */
  function emailRowHTML(u, p, mustMail) {
    if (u && u.email) {
      return '<label class="oa-email-row">E-mail' +
        '<input value="' + esc(u.email) + '" disabled>' +
        '<span class="oa-opt oa-fine">This is the address you sign in with.' +
        '</span></label>';
    }
    return '<label class="oa-email-row">E-mail address' +
      '<input type="email" name="contactEmail" maxlength="160" ' +
        (mustMail ? 'required ' : '') +
        'autocomplete="email" placeholder="you@university.edu" ' +
        'value="' + esc((p || {}).contactEmail || '') + '">' +
      '<span class="oa-opt oa-fine">You sign in with ' +
        esc(providerSummary(u)) + ', which does not share an address ' +
        'with us. This is how the site reaches you; it is never ' +
        'published, and it is not a way to sign in.</span></label>';
  }

  /* ORCID iD: a chip when an ORCID sign-in vouched for it; otherwise the
     CONNECT BUTTON FIRST and the box under it.

     Owner, 2026-09-12: "here users dont know their ORCID. Instead, have a
     button to connect it for sure and directly." A bare box asking for sixteen
     digits is a question most readers cannot answer from memory, so they skip
     it — and the iD is the one identifier that lets this site recognise the
     same person across two registrations. One press signs them in at orcid.org
     and fills the iD in VERIFIED, which is the answer the site actually wants;
     the machinery was already here (linkProvider), it was simply sitting in
     the "Your other accounts" section below the form, framed as a second way
     in rather than as the way to answer this question, and drawn nowhere at
     all on the WELCOME card, which is the first card a new account meets.

     The box stays. A typed iD is still a real route — `accountKeys/orcid:<iD>`
     is claimed from `profiles.orcid` whatever put it there — and it is the
     only way to CORRECT or CLEAR one. The button is withheld where the account
     already signs in with ORCID: linkWithPopup would answer
     `provider-already-linked`, and seedOrcidFromProvider has filled the iD in
     already. */
  function orcidFieldHTML(p, u) {
    /* THE iD AN ORCID SIGN-IN PROVED IS A CHIP WHETHER OR NOT THE PROFILE HAS
       CAUGHT UP. The welcome card is drawn before seedOrcidFromProvider has
       written the iD, so an ORCID sign-up used to meet "Your iD" over an EMPTY
       box, and a save then wrote whatever was typed over the one thing that
       sign-in had proved. The provider record carries the iD itself, and it
       is what the seed writes a beat later, so it is read directly. */
    var proved = (p.orcid && p.orcidVerified) ? p.orcid
      : (hasProvider('oidc.orcid', u) ? orcidFromProvider(u) : '');
    if (proved) {
      return '<div class="oa-field-static">' +
        '<span class="oa-flabel">ORCID iD</span>' +
        '<span class="oa-orcid-chip">' + esc(proved) + '</span>' +
        '<span class="oa-verified">&#10003; verified</span>' +
        '<span class="oa-opt oa-fine">You signed in with ORCID, so we know this iD is yours.</span>' +
        '</div>';
    }
    var canConnect = !hasProvider('oidc.orcid', u);
    return '<div class="oa-orcid-field">' +
      '<span class="oa-flabel">ORCID iD ' +
        '<span class="oa-opt">(highly recommended but optional)</span></span>' +
      (canConnect
        ? '<button type="button" class="oa-auth-provider oa-orcid-connect" ' +
            'id="oa-orcid-connect">' + PROVIDER.orcid.icon +
            '<span>Connect my ORCID</span></button>' +
          '<span class="oa-opt oa-fine">One press, a sign-in at orcid.org, and we fill your ' +
            'iD in and mark it verified. You do not need to know the number, and you can ' +
            'then sign in with ORCID as well.</span>'
        : '') +
      '<label class="oa-orcid-type">' +
        (canConnect ? 'Or type it, if you know it' : 'Your iD') +
        '<input name="orcid" maxlength="40" autocomplete="off" ' +
          'placeholder="0000-0002-1825-0097" value="' + esc(p.orcid || '') + '">' +
        '<span class="oa-opt oa-fine">Recording it lets us recognise you if you ever sign in ' +
          'with ORCID instead, rather than starting you a second account.</span></label>' +
      '</div>';  }

  /* The account's OTHER ways in, and the way out of having two of them.
     The connect rows use the SAME provider pills as the sign-in screen
     (owner, 2026-08-17) — a familiar button nudges far better than a line of
     text — and ORCID is offered even before an iD is recorded, because
     connecting is exactly how the verified iD gets onto the profile. */
  function otherAccountsHTML(p, u) {
    var rows = '';

    /* GMAIL ONLY, HERE. The ORCID connect button lives in the iD field above
       (orcidFieldHTML), on the card this section is drawn on, and it ran the
       same call as the row this section used to carry beside it: two buttons
       doing one thing on one card, which reads as a choice where there is
       none. The field's own line says the sign-in half. What the row says is
       the MEMBER's reason for connecting, and it is worded for the sign-ins
       the account really has: "instead of typing your e-mail and password"
       is a promise to an account that has a password. */
    if (!hasProvider('google.com', u)) {
      rows += '<p class="oa-acct-linkrow">' +
        '<button type="button" class="oa-auth-provider" id="oa-link-google">' +
          PROVIDER.google.icon + '<span>Connect Gmail</span></button>' +
        '<span class="oa-opt oa-fine">Then signing in with Google brings you straight ' +
          'here, ' + (hasProvider('password', u)
            ? 'instead of typing your e-mail and password'
            : 'as well as with ' + esc(providerSummary(u))) +
          ', and it can never start you a second account by mistake.</span></p>';
    }

    /* THE HEADING LEADS WITH WHAT CONNECTING BUYS (owner, 2026-09-12: "Allow
       users that have already registered to OA to connect their ORCID and/or
       the Gmail to facilitate faster/alternative ways to login"). The rows
       themselves have been here since the connect buttons shipped, so nothing
       had to be built for an existing member. What was missing is that the
       section called itself "Your other accounts" and explained itself as a
       way to avoid duplicate accounts, which is the maintainer's reason for
       it rather than the member's. */
    return '<div class="oa-acct-other">' +
      (rows
        ? '<h4>Sign in faster next time</h4>' +
          '<p class="oa-opt oa-fine oa-acct-signedin">You sign in to this account with ' +
            esc(providerSummary(u)) + '. Connect another and you can use either, whichever ' +
            'is to hand.</p>'
        : '<h4>Your other accounts</h4>' +
          '<p class="oa-opt oa-fine oa-acct-signedin">You sign in to this account with ' +
            esc(providerSummary(u)) + '.</p>') +
      rows +
      '<p class="oa-acct-mergelede">Signed up more than once — with Google and again with ' +
        'ORCID, or with two different e-mail addresses? They are separate accounts, each ' +
        'holding its own alerts and postings — jobs, candidate profile, placements. ' +
        'Merging moves everything on ' +
        '<strong>this</strong> account into the one you keep, and removes this one.</p>' +
      '<button type="button" class="oa-mergebtn" id="oa-merge-open">' +
        '&#128260; Merge this account into another of mine&hellip;</button>' +
      '</div>';
  }

  function wireOtherAccounts(wrap, closeProfile) {
    var open = $('#oa-merge-open', wrap);
    if (open) open.addEventListener('click', function () { closeProfile(); openMerge(); });

    var lg = $('#oa-link-google', wrap);
    if (lg) lg.addEventListener('click', function () { linkProvider('google.com', wrap, closeProfile); });

    /* The ORCID button that sits IN the form, beside the iD box, runs the SAME
       call as the row below it. Two copies of one link flow is the drift every
       shared definition in this repository exists to prevent — and the two
       would be answering one question, which is worse. */
    var fc = $('#oa-orcid-connect', wrap);
    if (fc) fc.addEventListener('click', function () { linkProvider('oidc.orcid', wrap, closeProfile); });
  }

  /* What a successful link made stale on an OPEN profile card: the ORCID field
     (an iD we have just been given is a verified chip, not a box to type in)
     and the connect rows below it (providerData has changed). Repainted IN
     PLACE, and nothing else touched.

     Reopening the whole card was the old answer and is no longer safe. The form
     may hold unsaved typing — a name half corrected — and now holds a link
     button of its own, so the press that reopens it is a press the reader made
     INSIDE the form; and `openProfile()` with no arguments redraws a WELCOME
     card as an ordinary one, losing the compulsory-affiliation branch a brand
     new provider account is there to answer. */
  function repaintAfterLink(wrap, u, closeProfile) {
    var p = state.profile || {};
    function swap(sel, html) {
      var old = $(sel, wrap);
      if (!old || !old.parentNode) return;
      var box = document.createElement('div');
      box.innerHTML = html;
      if (box.firstChild) old.parentNode.replaceChild(box.firstChild, old);
    }
    /* AN iD HALF TYPED SURVIVES A GMAIL LINK. The field is redrawn from the
       profile, which does not hold what is in the box, so a Google link
       landing while the reader was typing an iD wiped it. Carried across
       where the redrawn field still has a box; where it has become a chip,
       an ORCID sign-in has just proved the iD and the typed one gives way. */
    var typedBox = $('input[name="orcid"]', wrap);
    var typed = typedBox ? String(typedBox.value || '').trim() : '';
    swap('.oa-orcid-field', orcidFieldHTML(p, u));
    var newBox = $('input[name="orcid"]', wrap);
    if (newBox && typed && typed !== String(p.orcid || '')) newBox.value = typed;
    /* the address row too: a Gmail link gives an ORCID account the address
       it signs in with, and the box asking for one is then a question the
       account has answered */
    var oldMail = $('.oa-email-row', wrap);
    if (oldMail) swap('.oa-email-row', emailRowHTML(u, p, !!oldMail.querySelector('input[required]')));
    swap('.oa-acct-other', otherAccountsHTML(p, u));
    wireOtherAccounts(wrap, closeProfile || function () {});
  }

  /* Attach a sign-in to ONE NAMED ACCOUNT and, for ORCID, record the iD it has
     just proved. The ONE definition, because two callers need it from very
     different places: the profile card's connect rows, which have a card to
     repaint and a line to write into, and the REGISTRATION card, where the
     account is a second old, `state.user` may not have been set by the auth
     event yet and there is no card at all. Two copies of "link, then store the
     verified iD" would drift, and the half that drifted would be the one
     nobody is looking at.

     A fresh ORCID link PROVES the iD, so it is recorded verified on the
     profile (upgrading any hand-typed, unverified one) — that is what
     "connect" adds beyond a second way in, and what lets the duplicate check
     recognise this person across accounts. The profile write is best effort:
     the link itself has already succeeded, and `seedOrcidFromProvider` will
     fill the iD in on the next sign-in if this write did not land. */
  function linkTo(fb, u, id) {
    var p = id === 'google.com' ? new fb.auth.GoogleAuthProvider()
                                : new fb.auth.OAuthProvider(id);
    return u.linkWithPopup(p).then(function (cred) {
      var linked = (cred && cred.user) || u;
      var iD = id === 'oidc.orcid' ? orcidFromProvider(linked) : '';
      if (!iD) return { user: linked, orcid: '' };
      var patch = { orcid: iD, orcidVerified: true, orcidSeeded: true };
      return profileDoc(fb, u.uid).set(patch, { merge: true })
        .then(function () {
          state.profile = Object.assign({}, state.profile || {}, patch);
        })
        .catch(function () { /* best effort — the link itself succeeded */ })
        .then(function () { return { user: linked, orcid: iD }; });
    });
  }

  /* Attach a second sign-in method to THIS account. This is the PREVENTION half
     of the duplicate problem: an account reachable by both buttons can never
     have a second one created for it. */
  function linkProvider(id, wrap, closeProfile) {    var msg = $('#oa-profile-msg', wrap);
    var linked = null;
    msg.className = 'oa-auth-msg';
    msg.textContent = 'Opening the sign-in window…';
    OAFB.ready().then(function (fb) {
      return linkTo(fb, state.user, id);
    }).then(function (r) {
      linked = (r && r.user) || state.user;
      msg.className = 'oa-auth-msg is-ok';
      msg.textContent = id === 'oidc.orcid' && (state.profile || {}).orcid
        ? 'Connected. Your ORCID iD is on your profile, and we can vouch for it.'
        : 'Done. That button now signs in to this account.';
      // providerData changed, and so may the iD, so both go stale together.
      repaintAfterLink(wrap, linked || state.user, closeProfile);
    }).catch(function (err) {
      var c = (err && err.code) || '';
      if (LINK_TAKEN.indexOf(c) !== -1) {
        // The duplicate the connect buttons exist to prevent already exists:
        // hand straight over to the merge flow instead of describing it.
        msg.className = 'oa-auth-msg is-err';
        msg.textContent = 'That sign-in already belongs to another Operations Academia ' +
          'account. Opening the merge tool so you can fold the two together.';
        setTimeout(function () {
          var card = $('#oa-profile');
          if (card && card.parentNode) card.parentNode.removeChild(card);
          openMerge();
        }, 1600);
        return;
      }
      /* Every other refusal is worded by the ONE function the verify card's
         connect block reads (connectFailedSays), so a blocked window is named
         here too rather than printed as a bare code. A window the reader
         closed is not an error, so it is said in the plain voice. */
      var closed = c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request';
      msg.className = 'oa-auth-msg' + (closed ? '' : ' is-err');
      msg.textContent = connectFailedSays(err);
    });
  }

  /** The codes that mean "that sign-in is somebody else's account already":
      the credential itself, an account under a different provider with the
      same address, and, documented for linkWithPopup and handled by nothing
      here until 2026-09-14, the plain e-mail-already-in-use. */
  var LINK_TAKEN = ['auth/credential-already-in-use',
    'auth/account-exists-with-different-credential', 'auth/email-already-in-use'];

  /* -------------------------------------------------------------- auth modal */

  /* Provider buttons, matching the ones on /lit/. The marks are inline SVG
     rather than image files: the pages load no third-party assets, so an icon
     fetched from a CDN would be the only such request on the site — and would
     leave a blank square whenever that CDN is slow or blocked. */
  var PROVIDER = {
    google: {
      label: 'Continue with Google',
      icon: '<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">' +
        '<path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.91c1.7-1.57 2.69-3.88 2.69-6.62z"/>' +
        '<path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.91-2.26c-.81.54-1.84.86-3.05.86-2.35 0-4.34-1.58-5.05-3.71H.96v2.33A9 9 0 0 0 9 18z"/>' +
        '<path fill="#FBBC05" d="M3.95 10.71a5.41 5.41 0 0 1 0-3.42V4.96H.96a9 9 0 0 0 0 8.08l2.99-2.33z"/>' +
        '<path fill="#EA4335" d="M9 3.58c1.32 0 2.51.45 3.44 1.35l2.58-2.59C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.96l2.99 2.33C4.66 5.16 6.65 3.58 9 3.58z"/>' +
        '</svg>'
    },
    orcid: {
      label: 'Continue with ORCID',
      icon: '<svg viewBox="0 0 256 256" width="18" height="18" aria-hidden="true">' +
        '<circle cx="128" cy="128" r="128" fill="#A6CE39"/>' +
        '<path fill="#fff" d="M86.3 186.2H70.9V79.1h15.4v107.1zM78.6 66.9a9.9 9.9 0 1 1 0-19.8 9.9 9.9 0 0 1 0 19.8z"/>' +
        '<path fill="#fff" d="M108.9 79.1h41.6c39.6 0 57 28.3 57 53.6 0 27.5-21.5 53.6-56.8 53.6h-41.8V79.1zm15.4 93.3h24.5c34.9 0 42.9-26.5 42.9-39.7 0-21.5-13.7-39.7-43.7-39.7h-23.7v79.4z"/>' +
        '</svg>'
    }
  };

  /** A sign-in error in the reader's own words. Module-scope because the merge
      dialog runs the very same sign-in calls and must not report them
      differently from the sign-in modal. */
  function friendly(err) {
    var c = (err && err.code) || '';
    if (c === 'auth/invalid-credential' || c === 'auth/wrong-password') return 'That e-mail and password do not match an account.';
    if (c === 'auth/user-not-found') return 'We could not find an account with that e-mail address.';
    if (c === 'auth/invalid-email') return 'That does not look like an e-mail address.';
    if (c === 'auth/too-many-requests') return 'Too many attempts — please wait a few minutes and try again.';
    if (c === 'auth/email-already-in-use') return 'There is already an account with that e-mail — try signing in.';
    if (c === 'auth/weak-password') return 'Please choose a password of at least 6 characters.';
    if (c === 'auth/popup-blocked') return 'Your browser blocked the sign-in window. Allow pop-ups and try again.';
    if (c === 'auth/popup-closed-by-user') return '';
    /* Firebase asks for a session to be re-proved before it will delete it or
       change its address. Without a line here it fell through to the generic
       'Sign-in failed' below, which is the wrong sentence entirely: nothing
       has failed, the person is simply being asked to prove it is them. */
    if (c === 'auth/requires-recent-login') {
      return 'For safety, please sign in again and then try that once more.';
    }
    if (c === 'auth/operation-not-allowed') {
      return 'That sign-in method is not switched on for this site yet. ' +
        'Please use one of the others for now.';
    }
    if (c === 'auth/unauthorized-domain') {
      return 'Sign-in is not allowed from this address. If you are the site ' +
        'owner, add it under Authentication > Settings > Authorized domains.';
    }
    if (c === 'auth/account-exists-with-different-credential') {
      return 'You already have an account with this e-mail, created through a ' +
        'different sign-in method. Use that one, and you can link the two afterwards.';
    }
    if (c === 'auth/network-request-failed') return 'We could not reach the sign-in service. Check your connection.';
    // the two answers a verification link can come back with (verify-email.html)
    if (c === 'auth/expired-action-code') return 'That link has expired. Ask for a new one below.';
    if (c === 'auth/invalid-action-code') {
      return 'That link is not valid any more. It may have been used already, or copied incompletely.';
    }
    if (/sdk-load-failed|not-configured/.test(err && err.message || '')) {
      return 'We could not load the sign-in service. If you use an ad blocker, ' +
        'allow gstatic.com and reload.';
    }
    // the verification mailer (a Cloud Function) is the one thing here that
    // is not a sign-in, so its errors must not be reported as one
    if (/^functions\//.test(c)) {
      return 'We could not send the message just now. Try again in a minute, ' +
        'or press the button below to have it sent again.';
    }
    return 'Sign-in failed. Please try again.' + (c ? ' (' + c + ')' : '');
  }

  /** `skip` drops providers that cannot lead anywhere new. It is used by the
      merge dialog: one ORCID iD always resolves to the same Firebase account,
      so offering ORCID to an ORCID account can only ever come back with "that
      is the account you are already in". Google is never dropped — a second
      Gmail address is a genuinely different account, and the commonest
      duplicate of all. */
  function providerButtonsHTML(skip) {
    skip = skip || [];
    return (OAFB.providers || [])
      .filter(function (p) { return p !== 'password' && PROVIDER[p] && skip.indexOf(p) === -1; })
      .map(function (p) {
        return '<button type="button" class="oa-auth-provider" data-provider="' + p + '">' +
          PROVIDER[p].icon + '<span>' + esc(PROVIDER[p].label) + '</span></button>';
      }).join('');
  }

  /** mode: 'register' opens the same box worded for someone who has no
      account yet. Both buttons stay on either wording — someone who came to
      register and turns out to have an account must not have to close the box
      and find another button. */
  function openAuth(mode) {
    // a pending account IS signed in as far as this box is concerned; what it
    // needs is the card that lifts its gate
    if (state.pending) { openPendingCard(); return; }
    if (state.user) return;                      // invariant 1
    if (!window.OAFB || !OAFB.enabled) {
      openNotice('Sign-in is not switched on for this site yet. ' +
        'Everything else on the page works as usual.');
      return;
    }
    if (state.failed) {
      // The SDK never loaded. Say so — a prominent button that does nothing
      // at all when pressed is worse than the sentence explaining why.
      openNotice('We could not load the sign-in service. If you use an ad ' +
        'blocker, allow <code>gstatic.com</code> and reload the page. ' +
        'Otherwise check your connection and try again.');
      return;
    }
    var registering = mode === 'register';

    // Rebuilt on every open, like the profile card. Reusing the node carried
    // the FIRST open's heading for the rest of the page's life ("Create an
    // account" then "Sign in" still read "Create your … account"), left the
    // previous attempt's red error on screen attached to nothing, and — on a
    // shared or lab machine — handed the previous person's e-mail and typed
    // password to whoever opened the box next.
    var old = $('#oa-auth');
    if (old) old.parentNode.removeChild(old);

    var third = providerButtonsHTML();

    /* Where a brand-new account lands: the personal area welcome — UNLESS the
       reader is mid-task on a gated page (posting a job, an alert…), where
       whisking them away would lose the very form they signed up to fill. */
    function firstRunDestination() {
      var here = location.pathname;
      if (/post-a-|alerts|feedback|my-postings/.test(here)) return '';
      return 'account?welcome=1';
    }

    var wrap = document.createElement('div');
    wrap.className = 'oa-modal';
    wrap.id = 'oa-auth';
    wrap.innerHTML =
      '<div class="oa-modal-card oa-auth-card" role="dialog" aria-modal="true" aria-labelledby="oa-auth-h">' +
        '<button type="button" class="oa-modal-x" aria-label="Close">&times;</button>' +

        '<div class="oa-auth-brand">' +
          '<span class="v3-logo"><span class="v3-mark" aria-hidden="true">OA</span> ' +
          '<span class="v3-words"><span class="v3-w1">Operations</span> <span class="v3-w2">Academia<span class="v3-org">.org</span></span></span></span>' +
          '<p class="oa-auth-tag">Matching supply with demand<br>in the Operations job market</p>' +
        '</div>' +

        '<h3 id="oa-auth-h">' + (registering ? 'Create your account' : 'Sign in') + '</h3>' +

        '<form id="oa-auth-form">' +
          // Registration collects the WHOLE profile up front (owner,
          // 2026-08-17) — the same fields Edit profile manages — so a new
          // account never starts as the left half of an e-mail address and
          // the first-run profile prompt has nothing left to ask.
          (registering
            ? '<div class="oa-prow">' +
                '<label>First name' +
                  '<input type="text" name="firstName" maxlength="80" ' +
                    'autocomplete="given-name" required></label>' +
                '<label>Last name' +
                  '<input type="text" name="lastName" maxlength="80" ' +
                    'autocomplete="family-name" required></label>' +
              '</div>' +
              // Affiliation is COMPULSORY on a new account (owner, 2026-09-05).
              // A bare label is how this card says "required" — the chip is
              // what marks the optional ones — and the pair of guards is the
              // one the two name fields already carry: `required` refuses an
              // EMPTY box in the browser, and the submit guard below refuses a
              // box holding only spaces, which `required` accepts.
              /* CHOSEN FROM THE SITE'S OWN LIST (owner, 2026-10-01), with
                 "Add other" for anything it does not carry: affFieldHTML and
                 the picker mounted on it below. The card asks for a personal
                 field and compels it, so the note under it says where the
                 field goes, in the phrase the profile card's lede uses ("never
                 shown with your name"): profiles are owner-read, the roster is
                 the maintainer's, and the one public trace of an answer is a
                 university new to the list joining it, without anybody's name. */
              affFieldHTML({ id: 'oa-reg-aff', required: true, note: AFF_HOW + AFF_WHERE }) +
              '<label>Website <span class="oa-opt">(optional)</span>' +
                '<input type="url" name="website" maxlength="300" ' +
                  'autocomplete="url" placeholder="https://…"></label>'
            : '') +
          '<label>E-mail' +
            '<input type="email" name="email" autocomplete="email" ' +
              'placeholder="you@university.edu" required></label>' +
          '<label>Password' +
            '<input type="password" name="password" minlength="6" required ' +
              'autocomplete="' + (registering ? 'new-password' : 'current-password') + '" ' +
              'placeholder="' + (registering ? 'At least 6 characters' : 'Your password') + '"></label>' +
          (registering
            ? '<div class="oa-connect-field">' +
                '<span class="oa-flabel">Connect your other sign-ins ' +
                  '<span class="oa-opt">(optional)</span></span>' +
                /* WHY THE SIGN-UP PILLS ARE NOT ON THIS CARD, and these are.
                   Owner, 2026-09-12: "a new user registers the 'regular' way
                   filling up all those fields including name, affiliation,
                   email, password, website as it is now. Then, the user is
                   asked to (optionally but highly recommended) connect his
                   ORCID and also to optionally connect his Gmail too …
                   upon registering and verifying their email, such a user can
                   login to OA either by their gmail, ORCID, or email/password
                   given earlier", with the card's own "or continue with"
                   block struck through.

                   Registering is therefore ALWAYS the full form. That is the
                   completion of the previous ruling rather than a new one: a
                   provider sign-up answers none of the three questions above,
                   and an ORCID one carries no e-mail address at all, so a
                   pill offering to skip the form was the site steering people
                   into exactly the account shape those fields exist to close.
                   The SIGN IN card keeps all three pills, which is what makes
                   "log in by Gmail, ORCID or e-mail and password" true.

                   These two ARM. Nothing can be linked to an account that
                   does not exist, and the owner's own word is "THEN" — so the
                   connecting happens on the card that follows, where each
                   press is a real press and a browser can never block the
                   window. What a press here buys is that the next card opens
                   with the answer already given. */
                '<span class="oa-opt oa-fine">You can sign in with these instead of your ' +
                  'e-mail and password. Choose them here, and you connect them once your ' +
                  'account is made: one press each, on the next screen.</span>' +
                /* THE LABEL NEVER CHANGES. These are aria-pressed toggles, and a
                   toggle's name is what it does, not which way it is set: a
                   screen reader announces "Connect my ORCID, pressed", where a
                   label rewritten to say "yes, connect it" both moves the name
                   and says the state twice. The pressed style, a tick the
                   assistive tree does not read, and the line under the button
                   carry the state. */
                '<button type="button" class="oa-auth-provider oa-connect-btn" ' +
                  'id="oa-reg-orcid" aria-pressed="false">' + PROVIDER.orcid.icon +
                  '<span>Connect my ORCID</span>' +
                  '<span class="oa-connect-armedmark" aria-hidden="true" hidden>&#10003;</span></button>' +
                '<span class="oa-opt oa-fine" id="oa-reg-orcid-note" aria-live="polite">' +
                  'Highly recommended. We take your iD straight from ORCID, verified, so ' +
                  'you never have to look the number up, and you can then sign in ' +
                  'with ORCID as well.</span>' +
                '<button type="button" class="oa-auth-provider oa-connect-btn" ' +
                  'id="oa-reg-google" aria-pressed="false">' + PROVIDER.google.icon +
                  '<span>Connect my Gmail</span>' +
                  '<span class="oa-connect-armedmark" aria-hidden="true" hidden>&#10003;</span></button>' +
                '<span class="oa-opt oa-fine" id="oa-reg-google-note" aria-live="polite">' +
                  'We link your Google account to this one, so signing in with Gmail is a ' +
                  'faster alternative to typing your e-mail and password.</span>' +
              '</div>' +
              '<label class="oa-terms-row"><input type="checkbox" name="terms">' +
                '<span>I agree to the <a href="/terms-and-conditions" target="_blank" ' +
                  'rel="noopener">Terms of Use</a> and <a href="/privacy-policy" ' +
                  'target="_blank" rel="noopener">Privacy Policy</a>.</span></label>'
            : '') +
          '<div class="oa-auth-actions">' +
            '<button type="submit" class="button blue">' +
              (registering ? 'Create account' : 'Sign in') + '</button>' +
          '</div>' +
          // said BEFORE the account exists: the address must be confirmed
          // from a link we e-mail, and until it is the account does nothing
          (registering
            ? '<p class="oa-auth-fine oa-auth-verify-note">We will e-mail you a link to ' +
              'confirm your address. Nothing works until you click it.</p>'
            : '') +
        '</form>' +

        '<div class="oa-auth-links">' +
          (registering
            ? '<button type="button" id="oa-mode-signin">Sign in instead</button>'
            : '<button type="button" id="oa-mode-register">Create account</button>' +
              '<button type="button" id="oa-reset">Forgot password?</button>') +
        '</div>' +

        /* SIGNING IN ONLY. On the register card these pills were a way to make
           an account without answering a single one of the questions above,
           which is what the owner struck through; here they are the whole
           point, since connecting either during registration is what makes
           them work (see the connect field above). */
        (third && !registering
          ? '<div class="oa-or">or continue with</div>' +
            '<div class="oa-auth-providers">' + third + '</div>'
          : '') +

        '<p class="oa-auth-msg" id="oa-auth-msg" role="alert"></p>' +
        '<div class="oa-auth-back">' +
          '<button type="button" id="oa-auth-close">Back to site</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(wrap);

    function close() { dropAffiliation(wrap); if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }
    wrap.addEventListener('click', function (e) { if (e.target === wrap) close(); });
    $('.oa-modal-x', wrap).addEventListener('click', close);
    $('#oa-auth-close', wrap).addEventListener('click', close);
    wireModalKeys(wrap, close);
    // the affiliation is chosen from the site's own list (affFieldHTML)
    if (registering) mountAffiliation(wrap, $('#oa-reg-aff', wrap));
    /* the keyboard lands on the FIRST box: on the register card that is the
       first name, not the e-mail five fields down */
    var firstBox = $('#oa-auth-form input', wrap);
    if (firstBox) firstBox.focus();

    /* ARMED OR NOT, for this card only: switching mode rebuilds the whole card,
       so the answer can never outlive the form it was given on. One table for
       the two, because a second copy of "toggle, reword" is the drift every
       shared definition here exists to prevent, and the two buttons ask one
       question. The label is left alone (see the markup). */
    var want = { 'oidc.orcid': false, 'google.com': false };
    var ARM = [
      { id: 'oa-reg-orcid', provider: 'oidc.orcid',
        offNote: 'Highly recommended. We take your iD straight from ORCID, verified, so ' +
          'you never have to look the number up, and you can then sign in with ORCID ' +
          'as well.',
        onNote: 'Ready. We will set ORCID up as soon as your account is made. Press again ' +
          'if you would rather not.' },
      { id: 'oa-reg-google', provider: 'google.com',
        offNote: 'We link your Google account to this one, so signing in with Gmail is a ' +
          'faster alternative to typing your e-mail and password.',
        onNote: 'Ready. We will set Gmail up as soon as your account is made. Press again ' +
          'if you would rather not.' }
    ];
    ARM.forEach(function (a) {
      var btn = $('#' + a.id, wrap);
      if (!btn) return;
      btn.addEventListener('click', function () {
        var on = !want[a.provider];
        want[a.provider] = on;
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        var mark = $('.oa-connect-armedmark', btn);
        var note = $('#' + a.id + '-note', wrap);
        if (mark) mark.hidden = !on;
        if (note) note.textContent = on ? a.onNote : a.offNote;
      });
    });

    // mode switches rebuild the card, so no stale heading, fields or errors
    var toReg = $('#oa-mode-register', wrap);
    if (toReg) toReg.addEventListener('click', function () { openAuth('register'); });
    var toIn = $('#oa-mode-signin', wrap);
    if (toIn) toIn.addEventListener('click', function () { openAuth(); });

    function say(msg, ok) {
      // Scoped to THIS card, and null-safe: close() removes the node now, and
      // a slow rejection can land after the reader has closed the box.
      var m = $('#oa-auth-msg', wrap);
      if (!m) return;
      m.textContent = msg;
      m.className = 'oa-auth-msg' + (ok ? ' is-ok' : msg ? ' is-err' : '');
    }

    /** A brand-new account is greeted in its personal area; an existing one
        stays exactly where it was. */
    function finish(isNewUser) {
      var dest = isNewUser && firstRunDestination();
      close();
      /* The profile read this sign-in kicked off lands asynchronously, so
         without this the welcome card could open on the page we are in the act
         of leaving and be destroyed by the navigation, spending the mark for
         nothing. */
      if (dest) { leaving = true; location.href = dest; }
    }

    /* THE SIGN-IN PILLS ONLY, and the container is what says so. The ORCID
       ARMING button one field up wears the same `.oa-auth-provider` pill —
       deliberately, so the two cards offer one recognisable control — and a
       bare `.oa-auth-provider` sweep would wire it to `signInWithPopup`, so
       pressing "Connect my ORCID" in the middle of filling the registration
       form would sign the reader in as a brand new ORCID account with no
       e-mail address, abandoning everything they had typed. That is precisely
       the road this change was made to stop steering people down. */
    Array.prototype.forEach.call(
      wrap.querySelectorAll('.oa-auth-providers .oa-auth-provider'), function (b) {
      b.addEventListener('click', function () {
        say('');
        OAFB.ready().then(function (fb) {
          var p;
          if (b.dataset.provider === 'google') p = new fb.auth.GoogleAuthProvider();
          else p = new fb.auth.OAuthProvider('oidc.orcid');
          return fb.auth().signInWithPopup(p);
        }).then(function (cred) {
          var fresh = !!(cred && cred.additionalUserInfo && cred.additionalUserInfo.isNewUser);
          /* A brand new Google or ORCID account has answered no questions at
             all, so it is asked for its affiliation on the welcome card. Marked
             before finish(), which may navigate. */
          if (fresh && cred.user && cred.user.uid) markAskAffiliation(cred.user.uid);
          finish(fresh);
        }).catch(function (e) { say(friendly(e)); });
      });
    });

    $('#oa-auth-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target;
      /* ONE ATTEMPT AT A TIME. Create account could be pressed again while
         the first request was in flight, and the second answered
         "There is already an account with that e-mail" over a registration
         that was succeeding. The button is disabled for the length of the
         request, and the handler refuses a submit that arrives anyway
         (requestSubmit, or Enter in a box). */
      var submitBtn = $('button[type="submit"]', f);
      if (submitBtn && submitBtn.disabled) return;
      function busy(on) { if (submitBtn) submitBtn.disabled = !!on; }
      say('');

      if (registering) {
        var first = String(f.firstName.value || '').trim();
        var last = String(f.lastName.value || '').trim();
        if (!first || !last) {
          say('Please give your first and last name.');
          (first ? f.lastName : f.firstName).focus();
          return;
        }
        /* Compulsory since 2026-09-05, and guarded HERE as well as with the
           `required` attribute: `required` is satisfied by a box holding only
           spaces, which would store an empty affiliation on a field the card
           has just insisted on. Trimmed once, and the trimmed value is what
           the profile is built from below. */
        var affiliation = String(f.affiliation.value || '').trim();
        if (!affiliation) {
          say('Please give your affiliation, the university or company you are at.');
          f.affiliation.focus();
          return;
        }
        /* the listed university the box names, the name the Universities
           page shows, where it names one (settleAffiliation) */
        affiliation = settleAffiliation(affiliation);
        if (!f.email.value || !f.password.value) {
          say('Enter an e-mail address and a password of at least 6 characters.');
          return;
        }
        // same guards as the profile card — this IS the profile, asked earlier
        var website = String(f.website.value || '').trim();
        if (website && !/^https?:\/\//i.test(website)) {
          say('Please give a website address starting with http:// or https://.');
          f.website.focus();
          return;
        }
        if (!f.terms.checked) {
          say('Please agree to the Terms of Use and Privacy Policy first.');
          return;
        }
        var prof = {
          firstName: first.slice(0, 300),
          lastName: last.slice(0, 300),
          affiliation: affiliation.slice(0, 300),
          website: website.slice(0, 300)
        };
        var created = null;
        busy(true);
        regBusy = true;
        OAFB.ready()
          .then(function (fb) {
            return fb.auth().createUserWithEmailAndPassword(f.email.value, f.password.value)
              .then(function (cred) {
                var u = cred && cred.user;
                if (!u) return;
                created = u;
                // The profile arrives WITH the account: silence the first-run
                // "add your name" prompt before the Firestore write races the
                // auth-state profile read, and store the profile. A failed
                // store never blocks the registration, Edit profile can
                // re-enter it. The profile write is the ONE write the rules
                // allow before the address is confirmed.
                //
                // No hint is written here any more. A password account is
                // unusable until its address is confirmed, and a hint would
                // paint the next page signed in, cards unlocked, until the
                // SDK contradicted it.
                try { localStorage.setItem('oaProfileAsked:' + u.uid, '1'); } catch (e2) { /* private mode */ }
                state.profile = prof;
                /* WHAT WAS ARMED IS HANDED TO THE NEXT CARD, which is where
                   the connecting happens: one press each, and a press is the
                   only thing a browser reliably lets open an OAuth window.

                   The FIRST of them is also tried here, and as early as here
                   for one reason: a browser lets a popup through while the
                   press that asked for it still counts as activating the
                   page, and that press was Create account a moment ago. So
                   when it works the reader is saved a press. It is not
                   awaited — a registration must not hang on a window somebody
                   may never finish — and it cannot fail one: whatever does
                   not land is simply a button the next card still offers.
                   Only the first, because two popups at once is one popup and
                   one refusal. */
                connectWanted = ARM.filter(function (a) { return want[a.provider]; })
                  .map(function (a) { return a.provider; });
                if (connectWanted.length) {
                  connectTried = connectWanted[0];
                  /* SETTLED, NEVER LEFT TO REJECT. Nothing reads this promise
                     until the card that follows is drawn, which is after the
                     profile write below has returned, and a blocked or closed
                     window rejects long before that: an unhandled rejection
                     in the console on the commonest way the bonus fails. So
                     the outcome is folded into a value here, and the card
                     reads {ok, r} or {ok, err} rather than attaching a
                     handler to a promise that has already given up waiting
                     for one. */
                  connectOutcome = linkTo(fb, u, connectTried).then(
                    function (r) { return { ok: true, r: r }; },
                    function (err) { return { ok: false, err: err }; });
                }
                /* WAITED FOR, BUT NOT FOR EVER. A Firestore write with the
                   channel down neither resolves nor rejects, and everything
                   after this waited on it: no card, no message, the register
                   form sitting on "Create account" for good. The write is
                   given a few seconds to land, since a fast one should be on
                   the document before the next page reads it, and the chain
                   goes on without it after that. Edit account re-enters a
                   profile that did not land. */
                var stored = profileDoc(fb, u.uid).set(prof, { merge: true })
                  .catch(function () { /* rules not deployed / offline, see above */ });
                return Promise.race([stored, pause(PROFILE_WRITE_WAIT_MS)]);
              });
          })
          .then(function () {
            if (!created || !needsVerification(created)) {
              // no verify card will open, so nothing here can report an armed
              // link; drop it rather than leave it for a later card to claim
              connectWanted = [];
              connectTried = '';
              connectOutcome = null;
              regBusy = false;
              finish(true);
              return;
            }
            /* The account exists and is not usable yet. Close this box, open
               the "Check your inbox" card, and send the message. The auth
               event may or may not have fired by now, which is why the user
               is handed over rather than read off state. */
            close();
            openVerifyPanel('sent', created);
            regBusy = false;
            return sendVerification(created)
              .then(function (r) { verifySent(r, created); })
              .catch(function (err) { verifyUnsent(); verifySay(friendly(err)); });
          })
          .catch(function (err) {
            regBusy = false;
            busy(false);
            /* a card the auth listener was told not to open, on an account
               that now exists and is pending, would otherwise open nowhere */
            if (created && needsVerification(created) && !$('#oa-verify')) {
              close();
              openVerifyPanel(null, created);
              return;
            }
            say(friendly(err));
          });
        return;
      }

      busy(true);
      OAFB.ready()
        .then(function (fb) {
          return fb.auth().signInWithEmailAndPassword(f.email.value, f.password.value);
        })
        .then(close)
        .catch(function (err) { busy(false); say(friendly(err)); });
    });

    var reset = $('#oa-reset', wrap);
    if (reset) reset.addEventListener('click', function () {
      var f = $('#oa-auth-form');
      if (!f.email.value) { say('Enter your e-mail address first.'); return; }
      OAFB.ready()
        .then(function (fb) { return fb.auth().sendPasswordResetEmail(f.email.value); })
        .then(function () { say('Check your inbox for a password reset link.', true); })
        .catch(function (err) { say(friendly(err)); });
    });
  }

  /* =========================================================================
     E-MAIL VERIFICATION (owner, 2026-09-04)

     A person who registers with an e-mail address and a password must press
     a link in a message before the account can be used. The rules enforce it
     (verified() in _firestore.rules reads the token); what is here is the
     browser's half of the same decision:

       PENDING     needsVerification(u) above. While it holds, the session is
                   signed out for everything but the card below: user()
                   answers null, hint() answers 'out', onChange fires null,
                   nothing writes the hint, the roster row, the tally, the
                   identity keys or the counts, and the chip reads "Verify
                   your e-mail". Anything less leaves a flash of unlocked
                   cards on the next page, painted from a remembered hint the
                   SDK then contradicts.
       THE CARD    openVerifyPanel(): "Check your inbox", naming the address,
                   with Send again, I have verified it, and a way out.
       THE MESSAGE sendVerification(): the site's own message, from the Cloud
                   Function sendVerificationEmail, which mints the link with
                   the Admin SDK and lands it on verify-email.html. When the
                   function cannot be reached (not deployed, down, or the SDK
                   failed to load) it FALLS BACK to Firebase's own
                   sendEmailVerification, so nobody is ever stranded; that
                   message comes from Firebase's address and lands on the same
                   page with no code.
       THE LIFT    confirmVerified(): reload the user, then getIdToken(true).
                   The second call is not optional. reload() updates
                   emailVerified on the object, but the rules read the ID
                   TOKEN, which is cached for up to an hour, and without a
                   fresh one the roster row, the tally and the profile read
                   all bounce with permission-denied that looks exactly like
                   undeployed rules.
     ========================================================================= */

  var SITE = 'https://www.operationsacademia.org';
  var VERIFY_SENDER = 'operations.academia@gmail.com';
  var VERIFY_FALLBACK_SENDER = 'noreply@operations-academia.firebaseapp.com';
  /* The callable's answers that mean "not available", each one a reason to
     use Firebase's own message instead: never deployed, temporarily down, or
     failed inside (an SMTP refusal, say), or took longer than its 30 seconds
     (a slow mailbox), which reaches the browser as deadline-exceeded. A
     throttle is NOT one of them: the message went a moment ago and sending a
     second from another address would only confuse. */
  var VERIFY_FALLBACK_CODES = ['functions/not-found', 'functions/unavailable',
    'functions/internal', 'functions/deadline-exceeded'];

  /* The control that opened the card, for the keyboard to go back to. */
  var VERIFY_BACK = '#oa-verify-chip, #oa-np-verify';

  /* WHERE THE CONNECTING ACTUALLY HAPPENS (owner, 2026-09-12: "Then, the user
     is asked to (optionally but highly recommended) connect his ORCID and also
     to optionally connect his Gmail too"). The register card takes the ANSWER;
     this card takes the PRESS, and that split is not a nicety: an OAuth window
     opens reliably only from a real press, so a card of live buttons connects
     every time where an armed link can be blocked by the browser and silently
     do nothing.

     `connectWanted` is what was armed, `connectTried` the one the registration
     already attempted inside its own activation window, and `connectOutcome`
     that attempt's promise. All three are read exactly once, by the card that
     opens next. */
  var connectWanted = [];
  var connectTried = '';
  var connectOutcome = null;

  var CONNECT = [
    { provider: 'oidc.orcid', key: 'orcid', name: 'ORCID',
      why: 'Takes your iD from ORCID, verified, and lets you sign in with ORCID.' },
    { provider: 'google.com', key: 'google', name: 'Gmail',
      why: 'Lets you sign in with Google instead of your e-mail and password.' }
  ];

  /* A PRESS IN FLIGHT, per provider. The block is redrawn whole whenever
     anything lands, and a redraw that did not know about a window still open
     put the pressed button back LIVE under it: a second press then answered
     cancelled-popup-request, and the first window's outcome landed on a block
     that had forgotten it was asked. So what is in flight is state the redraw
     reads: the button stays disabled, the line keeps saying the window is
     open, and "Use a different account" waits, or a link could land on an
     account the reader had just walked away from. Reset on sign-out. */
  var connectBusy = {};
  function connectBusyAny() {
    return Object.keys(connectBusy).some(function (k) { return connectBusy[k]; });
  }

  /* Whether the card was opened by the REGISTRATION (the address and password
     were chosen a moment ago) or on a later visit of a pending session, where
     "you have just chosen" is untrue and reads as the site having lost track. */
  var connectFresh = false;

  function connectName(id) {
    var c = CONNECT.filter(function (x) { return x.provider === id; })[0];
    return c ? c.name : 'that sign-in';
  }

  /** The block's rows, and HOW MANY OF THEM ARE OFFERS, which is not the same
      as how many rows there are, and conflating the two made the "nothing left
      to connect" state unreachable: a connected sign-in draws a row too, so
      `rows` is never empty once anything has landed. `offers` is what decides
      whether this block is still asking for something. */
  function connectRowsHTML(u, out) {
    var rows = '';
    if (out) out.offers = 0;
    CONNECT.forEach(function (c) {
      if (hasProvider(c.provider, u)) {
        /* THE ROW STATES IT, never a message beside it. `paintConnect` replaces
           this block's markup every time something lands, so anything written
           into a transient line, the iD above all, is wiped by the very
           repaint that records the success. What a reader needs to keep has to
           be part of the drawn state. */
        var iD = c.provider === 'oidc.orcid'
          ? (orcidFromProvider(u) || (state.profile || {}).orcid || '')
          : '';
        rows += '<p class="oa-connect-row is-done" data-connect-done="' + c.key + '">' +
          '<span class="oa-connect-tick">&#10003;</span> ' + esc(c.name) +
          ' is connected' + (iD ? ', iD ' + esc(iD) + ', verified' : '') +
          '. You can sign in with it.</p>';
        return;
      }
      if (out) out.offers++;
      rows += '<p class="oa-connect-row">' +
        '<button type="button" class="oa-auth-provider oa-connect-btn" ' +
          'id="oa-connect-' + c.key + '" data-connect="' + c.provider + '"' +
          (connectBusy[c.provider] ? ' disabled' : '') + '>' +
          PROVIDER[c.key].icon + '<span>Connect ' + esc(c.name) + '</span></button>' +
        '<span class="oa-opt oa-fine">' + esc(c.why) + '</span></p>';
    });
    return rows;
  }

  /** The block's own line: a refusal, a window still open, or a success said
      so a screen reader hears it (the row above states it, the line announces
      it; role=alert is what makes the announcement). */
  function connectSay(text, ok) {
    var m = $('#oa-connect-msg');
    if (!m) return;
    m.textContent = text || '';
    m.className = 'oa-auth-msg' + (ok ? ' is-ok' : text ? ' is-err' : '');
  }

  /** Redraw the block against the account as it now stands, and re-wire it.
      `opts.focus` puts the keyboard back on the block after a press has
      replaced the button it was on: the next offer, or the card's own
      "I have verified it" when nothing is left to offer. */
  function paintConnect(u, opts) {
    var host = $('#oa-verify-connect');
    if (!host) return;
    var count = {};
    var rows = connectRowsHTML(u, count);
    var chosen = connectFresh
      ? 'the e-mail address and password you have just chosen'
      : 'your e-mail address and password';
    host.innerHTML = count.offers
      ? '<h4 class="oa-connect-h">Connect your other sign-ins <span class="oa-opt">(optional)</span></h4>' +
        '<p class="oa-opt oa-fine">One press each. Afterwards you can sign in with any of ' +
        'them, or with ' + chosen + '. You can also do this later, from Edit account.</p>' + rows +
        '<p class="oa-auth-msg" id="oa-connect-msg" role="alert"></p>'
      /* nothing left to ask for: the rows stop being an offer and become the
         answer, so the heading and the lede go with the offer */
      : '<h4 class="oa-connect-h">Your sign-ins</h4>' + rows +
        '<p class="oa-opt oa-fine">All connected. You can sign in with any of them, or with ' +
        chosen + '.</p>' +
        '<p class="oa-auth-msg" id="oa-connect-msg" role="alert"></p>';
    if (connectBusyAny()) connectSay('Opening the sign-in window\u2026');
    var out = $('#oa-verify-out');
    if (out) {
      out.disabled = connectBusyAny();
      out.title = out.disabled ? 'Finish or close the sign-in window first.' : '';
    }
    Array.prototype.forEach.call(host.querySelectorAll('[data-connect]'), function (b) {
      b.addEventListener('click', function () {
        var id = b.dataset.connect;
        connectBusy[id] = true;
        b.disabled = true;
        connectSay('Opening the sign-in window\u2026');
        var outBtn = $('#oa-verify-out');
        if (outBtn) { outBtn.disabled = true; outBtn.title = 'Finish or close the sign-in window first.'; }
        OAFB.ready()
          /* `u` FIRST: this card is opened by the registration path with the
             account it has just created, and the auth event may not have fired
             yet, so `state.user` can still be null at this instant. */
          .then(function (fb) { return linkTo(fb, u || state.user, id); })
          .then(function (r) {
            connectBusy[id] = false;
            connectLanded((r && r.user) || u || state.user, id);
          })
          .catch(function (err) {
            connectBusy[id] = false;
            paintConnect(u || state.user, { focus: id });
            connectSay(connectFailedSays(err));
          });
      });
    });
    if (opts && opts.focus) {
      var next = $('[data-connect="' + opts.focus + '"]') || $('#oa-verify-connect [data-connect]')
        || $('#oa-verify-check');
      if (next && typeof next.focus === 'function') next.focus();
    }
  }

  /** A link landed on the verify card: redraw, say so, and ask Firebase
      whether it confirmed the address as it did so. */
  function connectLanded(u, id) {
    var user = u || state.user;
    paintConnect(user, { focus: true });
    connectSay(connectName(id) + ' is connected. You can sign in with it.', true);
    /* A GMAIL LINK WITH THE SAME ADDRESS CONFIRMS IT. Google vouches for the
       address it hands over, and Firebase marks an account whose address
       matches as verified the moment the link lands. Until 2026-09-14 the
       card went on telling that reader to press a link in an e-mail that no
       longer had anything to prove, and nothing lifted the gate until they
       pressed "I have verified it" themselves. So every landed link asks,
       through the one function that lifts the gate: a reload, a fresh token
       (the rules read the token), and the card closes if the address is
       confirmed. An ORCID link, or a Gmail address that differs, confirms
       nothing, the check answers false, and the card stands. */
    if (state.pending || needsVerification(user)) {
      confirmVerified(user)['catch'](function () { /* the card stands, one press from checking again */ });
    }
  }

  function connectFailedSays(err) {
    var c = (err && err.code) || '';
    if (c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request') {
      return 'That window was closed, so nothing was connected. Press again when you are ready.';
    }
    if (c === 'auth/popup-blocked') {
      return 'Your browser blocked the window. Allow pop-ups for this site and press again.';
    }
    if (LINK_TAKEN.indexOf(c) !== -1) {
      /* Said to a reader who may be PENDING, and a pending account can open
         nothing but this card: so the way out named is the other account
         itself, never a personal area this account cannot reach. */
      return 'That sign-in already belongs to another Operations Academia account, so it was ' +
        'not attached to this one. If that account is yours, sign in to it instead; once this ' +
        'address is confirmed, Edit account can merge the two.';
    }
    if (c === 'auth/provider-already-linked') return 'That sign-in is already attached to this account.';
    if (c === 'auth/operation-not-allowed') return 'That sign-in is not switched on for this site yet.';
    return 'We could not connect that just now.' + (c ? ' (' + c + ')' : '');
  }

  /** The armed attempt is a BONUS the reader did not press for, so a window
      the browser blocked or the reader closed is said in the plain voice and
      points at the button; a refusal that a press could not fix is worded by
      the same function a press's refusal is. Nothing about it is silent:
      the first build reverted the row without a word, which read as the
      window never having been tried. */
  function armedFailedSays(id, err) {
    var c = (err && err.code) || '';
    if (c === 'auth/popup-blocked' || c === 'auth/popup-closed-by-user'
        || c === 'auth/cancelled-popup-request') {
      return 'We could not open the ' + connectName(id) + ' window on its own. ' +
        'Press the button to connect it.';
    }
    return connectFailedSays(err);
  }

  /** Draw the block, and report the one attempt the registration already made. */
  function verifyConnect(u) {
    var host = $('#oa-verify-connect');
    if (!host) return;
    var pending = connectOutcome;
    var tried = connectTried;
    connectWanted = [];
    connectTried = '';
    connectOutcome = null;             // one registration, one report
    if (pending && tried) connectBusy[tried] = true;
    paintConnect(u);
    if (!pending) return;
    /* `pending` is the SETTLED shape the registration builds ({ok, r} or
       {ok, err}); the catch is belt and braces for a raw promise. */
    Promise.resolve(pending).then(function (res) {
      connectBusy[tried] = false;
      if (res && res.ok) {
        connectLanded((res.r && res.r.user) || u || state.user, tried);
        return;
      }
      paintConnect(u || state.user);
      connectSay(armedFailedSays(tried, res && res.err));
    })['catch'](function (err) {
      connectBusy[tried] = false;
      paintConnect(u || state.user);
      connectSay(armedFailedSays(tried, err));
    });
  }

  function closeVerifyPanel() {
    var old = $('#oa-verify');
    if (old) removeModal(old, VERIFY_BACK);
  }

  /** A promise that resolves after `ms`, for bounding a wait on a write that
      may never come back. */
  function pause(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  var PROFILE_WRITE_WAIT_MS = 4000;

  /** The 'sent' lede promised a message that then failed to go: the promise is
      taken back where it was made, not only in the line under the buttons,
      and the button stops saying "again" about a message that never went. */
  function verifyUnsent() {
    var lede = $('#oa-verify .oa-modal-lede');
    if (lede) {
      lede.textContent = 'Your account is created, but we could not send the confirmation ' +
        'message yet. Press the button below to send it. Until the address is confirmed ' +
        'nothing on the site works for this account.';
    }
    var send = $('#oa-verify-send');
    if (send) send.textContent = 'Send the e-mail';
  }

  function verifySay(msg, ok) {
    var m = $('#oa-verify-msg');
    if (!m) return;
    m.textContent = msg || '';
    m.className = 'oa-auth-msg' + (ok ? ' is-ok' : msg ? ' is-err' : '');
  }

  /** What the card says once a send has come back. */
  function verifySent(r, who) {
    var u = state.user || who;
    if (!r) return;
    if (r.throttled) {
      // the function refuses for two reasons (too soon, and enough for the
      // day) and says which; only when it said nothing is the short one assumed
      verifySay(r.reason || 'The last message was sent a moment ago. Give it a minute and look again.');
      return;
    }
    if (r.alreadyVerified) {
      // the function refused because the address IS confirmed: lift the gate
      /* WITH ITS OWN CATCH: this chain is started inside the send handler's
         .then and its promise is discarded, so the handler's catch cannot
         reach it, and confirmVerified's reload and token refresh are both
         network calls. Unhandled, a lost connection left the card reading
         "Sending." for ever. */
      confirmVerified(u).then(function (done) {
        if (!done) verifySay('Not confirmed yet. Press the link in the message first, then try again.');
      }).catch(function (err) {
        verifySay('We could not check the address just now (' + (friendly(err) || 'a connection problem') + '). Reload the page and try again.');
      });
      return;
    }
    if (r.via === 'fallback') {
      var from = $('#oa-verify-from');
      if (from) {
        from.textContent = 'Look in spam too. This message comes from ' + VERIFY_FALLBACK_SENDER +
          ', on behalf of Operations Academia.';
      }
    }
    verifySay('Sent to ' + ((u && u.email) || 'your address') + '. Look in your inbox.', true);
  }

  /** The "Check your inbox" card. Rebuilt on every open, like the sign-in
      box, so a stale message never survives a reopen. `who` covers the
      registration path, where the auth event may not have fired yet. `auto`
      says the SITE opened it (the auth handler, on every page a pending
      session lands on) rather than a press: on verify-email.html the card is
      not drawn on its own, since that page confirms the address itself and a
      modal over it would cover the confirmation, but a press on the chip
      there must still open it, or the one account control in the header
      does nothing when pressed. */
  function openVerifyPanel(status, who, auto) {
    var u = state.user || who;
    if (!u) return;
    if (auto && document.querySelector('[data-oa-verify-page]')) return;
    closeVerifyPanel();
    connectFresh = status === 'sent';

    var wrap = document.createElement('div');
    wrap.className = 'oa-modal';
    wrap.id = 'oa-verify';
    wrap.innerHTML =
      '<div class="oa-modal-card" role="dialog" aria-modal="true" aria-labelledby="oa-verify-h">' +
        '<button type="button" class="oa-modal-x" aria-label="Close">&times;</button>' +
        '<h3 id="oa-verify-h">Check your inbox</h3>' +
        /* Two ledes, because only one path has just sent anything. The
           registration path (status 'sent') has: the message is on its way.
           Every other path, a sign-in with an unconfirmed account or a page
           load in a pending session, has sent nothing, and an account made
           before the gate existed was never sent one at all, so that lede
           promises nothing and the button offers to send it. */
        '<p class="oa-modal-lede">' +
          (status === 'sent'
            ? 'Your account is created. A message from Operations Academia is on its way to ' +
              '<strong>' + esc(u.email || '') + '</strong>. Press the link in it to confirm the address.'
            : 'Your e-mail address has not been confirmed yet. If a message from Operations ' +
              'Academia reached <strong>' + esc(u.email || '') + '</strong> when you registered, ' +
              'press the link in it. Otherwise press the button below and we will send one.') +
          ' Until then nothing on the site works for this account.</p>' +
        '<div class="oa-auth-actions">' +
          '<button type="button" class="button blue" id="oa-verify-send">' +
            (status === 'sent' ? 'Send the e-mail again' : 'Send the e-mail') + '</button>' +
          '<button type="button" class="button oa-btn-ghost" id="oa-verify-check">I have verified it</button>' +
        '</div>' +
        '<p class="oa-auth-msg" id="oa-verify-msg" role="alert"></p>' +
        '<div class="oa-verify-connect" id="oa-verify-connect"></div>' +
        '<p class="oa-auth-fine" id="oa-verify-from">Look in spam too. The message comes from ' +
          VERIFY_SENDER + '.</p>' +
        '<div class="oa-auth-back">' +
          '<button type="button" class="oa-linkbtn" id="oa-verify-out">Use a different account</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(wrap);

    function close() { removeModal(wrap, VERIFY_BACK); }
    wrap.addEventListener('click', function (e) { if (e.target === wrap) close(); });
    $('.oa-modal-x', wrap).addEventListener('click', close);
    wireModalKeys(wrap, close);

    $('#oa-verify-send', wrap).addEventListener('click', function () {
      var b = this;
      b.disabled = true;
      verifySay('Sending.');
      sendVerification(u)
        .then(function (r) { b.disabled = false; verifySent(r, u); })
        .catch(function (err) { b.disabled = false; verifySay(friendly(err)); });
    });
    $('#oa-verify-check', wrap).addEventListener('click', function () {
      verifySay('Checking.');
      confirmVerified(u)
        .then(function (done) {
          if (done) return;                // the card is gone and the page is open
          verifySay('Not confirmed yet. Press the link in the message first, then try again.');
        })
        .catch(function (err) { verifySay(friendly(err)); });
    });
    $('#oa-verify-out', wrap).addEventListener('click', function () { signOut(); });
    $('#oa-verify-send', wrap).focus();
    verifyConnect(u);
  }

  /** Send the verification message. Resolves with where it went:
        { via: 'function' }                 the site's own message
        { via: 'function', throttled: true, reason }
                                            the function refused: too soon, or enough
                                            for the day, in its own words
        { via: 'function', alreadyVerified: true }
        { via: 'fallback' }                 Firebase's own message
      Rejects only when neither road could be taken. */
  function sendVerification(who) {
    var u = state.user || who;
    if (!u || !window.OAFB || !OAFB.enabled) return Promise.reject(new Error('not-signed-in'));

    function fallback() {
      return u.sendEmailVerification({ url: SITE + '/verify-email' })
        .then(function () { return { via: 'fallback' }; });
    }

    return OAFB.readyFunctions()
      .then(function (fb) { return fb.functions().httpsCallable('sendVerificationEmail')({}); })
      .then(function (res) { return { via: 'function', to: res && res.data && res.data.to }; })
      .catch(function (err) {
        var c = (err && err.code) || '';
        if (c === 'functions/resource-exhausted') {
          return { via: 'function', throttled: true, reason: (err && err.message) || '' };
        }
        if (c === 'functions/failed-precondition') return { via: 'function', alreadyVerified: true };
        if (VERIFY_FALLBACK_CODES.indexOf(c) !== -1 || /sdk-load-failed/.test((err && err.message) || '')) {
          return fallback();
        }
        throw err;
      });
  }

  /** Ask Firebase whether the address is confirmed now, and lift the gate if
      it is. Resolves true when the session is usable. */
  function confirmVerified(who) {
    var u = state.user || who;
    if (!u) return Promise.resolve(false);
    if (!state.pending && state.user) return Promise.resolve(true);
    if (state.pending === 'profile') return Promise.resolve(false);   // a different gate: the card lifts it
    return Promise.resolve(typeof u.reload === 'function' ? u.reload() : null)
      .then(function () { return typeof u.getIdToken === 'function' ? u.getIdToken(true) : null; })
      .then(function () {
        if (state.user && state.user.uid !== u.uid) return false;   // someone else meanwhile
        if (needsVerification(u)) return false;
        liftVerification(u);
        return true;
      });
  }

  /** The address is confirmed: the account goes through the SAME DOOR the
      auth event takes (settleAccount), so one that never gave its
      affiliation meets the profile card here rather than entering for one
      page (the verify page, the inbox card's "I have verified it" on any
      page, a Gmail link confirming the address: the 2026-09-28 review found
      all three entering directly). The pending mark stays set for the length
      of the read; admit() clears it, enterGate() replaces it. */
  function liftVerification(u) {
    state.user = u;
    closeVerifyPanel();
    function enter() {
      state.pending = false;
      writeHint(u);
      paint();
      notify(u);
    }
    if (!(window.OAFB && OAFB.enabled)) { enter(); return; }
    OAFB.ready().then(function (fb) { settleAccount(u, fb); }).catch(enter);
  }

  /* =========================================================================
     DUPLICATE ACCOUNTS

     Firebase treats every sign-in method as its own identity. ORCID's OIDC
     shares no e-mail address, so a researcher who registered with Google in
     October and pressed "Continue with ORCID" in November now has TWO
     Operations Academia accounts; two different Gmail addresses do the same
     thing. Each holds its own alerts and its own job postings, and neither can
     see the other's.

     Three layers, in the order they should be reached for:

       PREVENTION  linkProvider() attaches a second sign-in method to the
                   account you already have, so the other button can never
                   create a duplicate for you again.
       DETECTION   claimAccountKeys() below. Every session claims its identity
                   keys — orcid:<iD> and email:<sha256> — in `accountKeys`.
                   A key already held by a DIFFERENT uid is the same person
                   twice, and we say so.
       REPAIR      openMerge(): everything on the account you are signed in to
                   moves into the account you keep, and this one is removed.

     WHY THE MERGE SIGNS IN TO BOTH AT ONCE. /lit/ does this with a hand-over
     through localStorage: it exports, deletes the duplicate sign-in, and
     imports on the next sign-in. That works there because everything a Lit
     account owns lives under users/{uid}/**, which the account itself can read
     and re-create. Here it cannot: a POSTING — a job, a candidate profile, a
     placement report — is a top-level document (jobSubmissions /
     candidateSubmissions / placementSubmissions) owned by a `uid` field, the
     rules pin that field, and once the duplicate sign-in is gone nobody can
     touch it ever again — the posting would be stranded, unwithdrawable,
     uncorrectable. So the merge
     proves BOTH accounts in one sitting: the account you keep signs in on a
     SECOND Firebase app (its own auth instance, so the session you are already
     in is untouched), and while both are live the postings are handed over
     from the one that owns them to the one that will.

     ORDER MATTERS AND IS DELIBERATE: everything is copied into the account you
     keep FIRST, the postings are handed over next, and only then is anything
     deleted. A failure at any point leaves the duplicate intact and the merge
     safe to run again — copying an alert whose id is already there is a no-op,
     and so is a profile patch that only fills blanks.
     ========================================================================= */

  var MERGE_APP = 'oa-merge';

  /* The fields of an alert that are the SUBSCRIPTION. The mailer's high-water
     marks (lastSentAt / lastJobAt / lastCheckedAt / lastUpdateDate) travel with
     it on purpose: an alert that arrives without them looks brand new, and
     newJobsFor() with an empty `since` matches the entire catalogue — so
     dropping them would answer a merge with one enormous e-mail. `lastJobAt`
     is the JOB window specifically (lastSentAt is only when a digest last
     went out), so a merge that dropped it would re-announce every posting back
     to the newest mark it still had. */
  var ALERT_FIELDS = ['name', 'email', 'frequency', 'enabled', 'criteria',
                      'createdAt', 'lastSentAt', 'lastJobAt', 'lastCheckedAt',
                      'lastUpdateDate', 'lastCandidateAt', 'lastDeadlineUntil',
                      'lastSentCount'];

  /** "1 job posting" / "3 job postings". Written out rather than "(s)": these
      lines are the only account of what a merge did, and they should read as
      though a person wrote them. */
  function count(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }

  /** "a" / "a and b" / "a, b and c" — the holds and about-to-move lines are
      built from a variable number of parts and still have to read as prose. */
  function listWords(bits) {
    if (bits.length <= 1) return bits.join('');
    return bits.slice(0, -1).join(', ') + ' and ' + bits[bits.length - 1];
  }

  /** Two alerts that would send the same e-mail. Used to skip a copy rather
      than leave the kept account subscribed twice to one thing.

      A PAUSED ALERT SENDS NOTHING, so it is not the same alert. `enabled` is
      the flag Pause and the e-mail's Unsubscribe link both clear, and left
      out of this signature a PAUSED twin on the kept account absorbed the
      duplicate's ACTIVE one: the copy was skipped, the duplicate's document
      was then deleted with the rest of it, and the person came out of the
      merge silently unsubscribed from something they were subscribed to. */
  function alertSig(a) {
    a = a || {};
    var c = a.criteria || {};
    function set(v) { return (Array.isArray(v) ? v.slice().sort() : []).join('|'); }
    return [
      String(a.name || '').trim().toLowerCase(),
      String(a.email || '').trim().toLowerCase(),
      String(a.frequency || ''),
      a.enabled === false ? 'off' : 'on',
      set(c.topics), String(c.text || '').trim().toLowerCase(),
      set(c.type), set(c.level), set(c.country), set(c.characteristics)
    ].join('~');
  }

  /**
   * What of the duplicate's profile may be written onto the account we keep.
   *
   * FILL-EMPTY ONLY — the kept account's own details always win; a merge must
   * never silently rename someone. The ORCID iD travels only when the kept
   * account has none or already has the same one: two different iDs are two
   * different researchers, and that is a case to leave alone rather than
   * resolve by guessing.
   */
  function profilePatch(kept, dup) {
    kept = kept || {}; dup = dup || {};
    var patch = {};
    PROFILE_FIELDS.forEach(function (k) {
      if (!String(kept[k] || '').trim() && String(dup[k] || '').trim()) patch[k] = dup[k];
    });
    /* THE PICTURE IS A DETAIL LIKE THE OTHERS, and the same fill-empty rule
       answers for it: the duplicate's profile document is DELETED at the end
       of the merge, so a photo not carried here is a photo the person loses.
       `photoSeeded` travels with it or the picture would be labelled as one
       the account chose when it came from a provider. */
    if (!String(kept.photo || '').trim() && String(dup.photo || '').trim()) {
      patch.photo = dup.photo;
      patch.photoSeeded = !!dup.photoSeeded;
    }
    var mine = kept.orcid || '', theirs = dup.orcid || '';
    if (theirs && (!mine || mine === theirs)) {
      if (!mine) patch.orcid = theirs;
      if (dup.orcidVerified && !kept.orcidVerified) patch.orcidVerified = true;
    }
    return patch;
  }

  function secondaryApp(fb) {
    try { return fb.app(MERGE_APP); }
    catch (e) { return fb.initializeApp(OAFB.config, MERGE_APP); }
  }

  function disposeSecondary(fb) {
    var app;
    try { app = fb.app(MERGE_APP); } catch (e) { return Promise.resolve(); }
    return app.auth().signOut()
      .catch(function () {})
      .then(function () { return app.delete(); })
      .catch(function () {});
  }

  /** Everything on THIS account that a merge would move. Read up front so the
      confirmation can say what is actually at stake rather than "your data".

      ALL THREE posting collections are surveyed — job postings, candidate
      profiles and placement reports share the same ownership model (a
      top-level document pinned to a `uid`), so any one of them missed here
      is stranded alike when the duplicate sign-in is deleted. A failed read
      is REPORTED, not swallowed: an account whose postings we cannot
      enumerate must never be deleted. */
  function surveyAccount(fb) {
    var db = fb.firestore(), uid = state.user.uid;

    function postingsOf(colName) {
      return db.collection(colName).where('uid', '==', uid).get()
        .then(function (s) {
          return {
            docs: s.docs.map(function (d) { return { id: d.id, data: d.data() }; }),
            ok: true
          };
        })
        .catch(function () { return { docs: [], ok: false }; });
    }

    return Promise.all([
      db.collection(OAFB.col.users).doc(uid).collection(OAFB.col.alerts).get(),
      postingsOf(OAFB.col.jobSubmissions),
      postingsOf(OAFB.col.candidateSubmissions),
      postingsOf(OAFB.col.placementSubmissions)
    ]).then(function (r) {
      return {
        alerts: r[0].docs.map(function (d) { return { id: d.id, data: d.data() }; }),
        jobs: r[1].docs, jobsOk: r[1].ok,
        cands: r[2].docs, candsOk: r[2].ok,
        places: r[3].docs, placesOk: r[3].ok,
        postingsOk: r[1].ok && r[2].ok && r[3].ok
      };
    });
  }

  function openMerge() {
    if (!state.user || !window.OAFB || !OAFB.enabled || state.failed) return;

    var old = document.getElementById('oa-merge');
    if (old) old.parentNode.removeChild(old);

    var u = state.user;
    var kept = null;          // the signed-in user of the account being KEPT
    var mine = null;          // what this account holds, from surveyAccount()
    var others = providerButtonsHTML(hasProvider('oidc.orcid') ? ['orcid'] : []);

    var wrap = document.createElement('div');
    wrap.className = 'oa-modal';
    wrap.id = 'oa-merge';
    wrap.innerHTML =
      '<div class="oa-modal-card oa-merge-card" role="dialog" aria-modal="true" ' +
        'aria-labelledby="oa-merge-h">' +
        '<button type="button" class="oa-modal-x" aria-label="Close">&times;</button>' +
        '<h3 id="oa-merge-h">Merge two accounts</h3>' +
        '<p class="oa-modal-lede">Everything on the account you are signed in to now moves ' +
          'into the account you choose next. This one is then removed. Nothing is deleted ' +
          'until the move has succeeded.</p>' +

        '<div class="oa-merge-from">' +
          '<span class="oa-avatar" aria-hidden="true" style="--oa-hue:' + avatarHue(u) + '">' +
            esc(initials(u)) + '</span>' +
          '<span class="oa-merge-who">' +
            '<strong>Moving out of: ' + esc(displayName(u)) + '</strong>' +
            '<span class="oa-acct-mail">' + esc(u.email || ('signs in with ' + providerSummary(u))) + '</span>' +
            '<span class="oa-merge-holds" id="oa-merge-holds">Checking what this account holds…</span>' +
          '</span>' +
        '</div>' +

        '<div id="oa-merge-step1">' +
          '<h4>Sign in to the account you want to keep</h4>' +
          '<p class="oa-opt oa-fine oa-merge-note">This is the only way we can be sure the ' +
            'other account is yours too. It stays signed in only for the merge.</p>' +
          (others ? '<div class="oa-auth-providers">' + others +
            '</div><div class="oa-or">or</div>' : '') +
          '<form id="oa-merge-form">' +
            '<label>E-mail<input type="email" name="email" autocomplete="off" required></label>' +
            '<label>Password<input type="password" name="password" autocomplete="off" ' +
              'minlength="6" required></label>' +
            '<div class="oa-auth-actions">' +
              '<button type="submit" class="button blue">Sign in to that account</button>' +
            '</div>' +
          '</form>' +
        '</div>' +

        '<div id="oa-merge-step2" hidden>' +
          '<div class="oa-merge-into" id="oa-merge-into"></div>' +
          '<div class="oa-auth-actions">' +
            '<button type="button" class="button blue" id="oa-merge-go">Merge the accounts</button>' +
            '<button type="button" class="oa-linkbtn" id="oa-merge-other">Choose a different account</button>' +
          '</div>' +
        '</div>' +

        '<ul class="oa-merge-log" id="oa-merge-log" hidden></ul>' +
        '<p class="oa-auth-msg" id="oa-merge-msg" role="alert"></p>' +
      '</div>';
    document.body.appendChild(wrap);

    var msgEl = $('#oa-merge-msg', wrap);
    var logEl = $('#oa-merge-log', wrap);

    function say(m, kind) {
      msgEl.textContent = m || '';
      msgEl.className = 'oa-auth-msg' + (kind ? ' is-' + kind : '');
    }
    function step(text) {
      logEl.hidden = false;
      var li = document.createElement('li');
      li.textContent = text;
      logEl.appendChild(li);
    }
    function close() {
      wrap.hidden = true;
      OAFB.ready().then(disposeSecondary);
    }

    wrap.addEventListener('click', function (e) { if (e.target === wrap) close(); });
    $('.oa-modal-x', wrap).addEventListener('click', close);

    // What is at stake, in numbers, before anything is asked of the user.
    OAFB.ready().then(surveyAccount).then(function (s) {
      mine = s;
      var bits = [count(s.alerts.length, 'e-mail alert')];
      if (s.jobsOk) bits.push(count(s.jobs.length, 'job posting'));
      // candidate profiles and placement reports are named only when there
      // are any — most posters hold none, and "0 of everything" is noise
      if (s.candsOk && s.cands.length) bits.push(count(s.cands.length, 'candidate profile'));
      if (s.placesOk && s.places.length) bits.push(count(s.places.length, 'placement report'));
      $('#oa-merge-holds', wrap).textContent = 'Holds ' + listWords(bits) + ', plus your details.' +
        (s.postingsOk ? '' : ' (We could not read its postings — see below.)');
    }).catch(function () {
      $('#oa-merge-holds', wrap).textContent =
        'We could not read what this account holds — the merge will still move whatever is there.';
      mine = null;
    });

    /* -------- step 1: prove the account we are merging INTO ---------------- */

    function adopt(user) {
      if (!user) return;
      if (user.uid === state.user.uid) {
        say('That is the same account you are signed in to. Choose the OTHER one — the ' +
            'one you want to keep.', 'err');
        return OAFB.ready().then(disposeSecondary);
      }
      kept = user;
      say('');
      $('#oa-merge-step1', wrap).hidden = true;
      $('#oa-merge-step2', wrap).hidden = false;
      $('#oa-merge-into', wrap).innerHTML =
        '<span class="oa-avatar" aria-hidden="true" style="--oa-hue:' + avatarHue(user) + '">' +
          esc(otherInitials(user)) +
        '</span>' +
        '<span class="oa-merge-who">' +
          '<strong>Moving into: ' + esc(user.displayName || user.email || 'your other account') + '</strong>' +
          '<span class="oa-acct-mail">' + esc(user.email || ('signs in with ' + providerSummary(user))) + '</span>' +
          '<span class="oa-merge-holds">' + (mine
            ? 'About to move ' + listWords(
                [count(mine.alerts.length, 'alert'), count(mine.jobs.length, 'job posting')]
                  .concat(mine.cands && mine.cands.length
                    ? [count(mine.cands.length, 'candidate profile')] : [])
                  .concat(mine.places && mine.places.length
                    ? [count(mine.places.length, 'placement report')] : [])) +
              ' here, then remove the other account.'
            : 'About to move everything here, then remove the other account.') +
          '</span>' +
        '</span>';
    }

    function signInSecond(run) {
      say('Opening the sign-in…');
      return OAFB.ready().then(function (fb) {
        var app = secondaryApp(fb);
        // NONE: the account we keep must not be left persisted under a second
        // app name in this browser — it is signed in for the merge and nothing
        // else.
        return app.auth().setPersistence(fb.auth.Auth.Persistence.NONE)
          .catch(function () {})
          .then(function () { return run(fb, app.auth()); });
      }).then(function (cred) {
        return adopt(cred && cred.user);
      }).catch(function (err) {
        var m = friendly(err);
        if (m) say(m, 'err');
        else say('');
        return OAFB.ready().then(disposeSecondary);
      });
    }

    Array.prototype.forEach.call(wrap.querySelectorAll('.oa-auth-provider'), function (b) {
      b.addEventListener('click', function () {
        signInSecond(function (fb, auth) {
          var p = b.dataset.provider === 'google'
            ? new fb.auth.GoogleAuthProvider()
            : new fb.auth.OAuthProvider('oidc.orcid');
          return auth.signInWithPopup(p);
        });
      });
    });

    $('#oa-merge-form', wrap).addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target;
      signInSecond(function (fb, auth) {
        return auth.signInWithEmailAndPassword(f.email.value, f.password.value);
      });
    });

    $('#oa-merge-other', wrap).addEventListener('click', function () {
      kept = null;
      $('#oa-merge-step2', wrap).hidden = true;
      $('#oa-merge-step1', wrap).hidden = false;
      say('');
      OAFB.ready().then(disposeSecondary);
    });

    /* -------- step 2: run it ---------------------------------------------- */

    $('#oa-merge-go', wrap).addEventListener('click', function () {
      var go = $('#oa-merge-go', wrap);
      go.disabled = true;
      $('#oa-merge-other', wrap).hidden = true;
      say('Merging…');
      OAFB.ready()
        .then(function (fb) { return runMerge(fb, kept, mine, step); })
        .then(function (result) {
          say('');
          step('Done.');
          $('#oa-merge-step2', wrap).hidden = true;
          var note = document.createElement('p');
          note.className = 'oa-auth-msg is-ok';
          note.textContent = result.signInGone
            ? 'Merged. Sign in again with the account you kept — everything is there.'
            : 'Merged. Everything moved, but we could not remove the old sign-in ' +
              '(' + result.deleteError + '). It now holds nothing.';
          wrap.querySelector('.oa-merge-card').appendChild(note);
          if (result.signInGone) setTimeout(function () { close(); openAuth(); }, 2500);
        })
        .catch(function (err) {
          go.disabled = false;
          $('#oa-merge-other', wrap).hidden = false;
          /* THE RETRY MUST SURVEY AGAIN. `mine` was taken when the card opened,
             and a merge that stopped half way has already handed some postings
             over: replayed, handOver's "already the kept account's" test reads
             the old snapshot, re-issues the move on a document the caller no
             longer owns, and the rules refuse it, so "try again" could never
             succeed. Dropping the snapshot makes runMerge take a fresh one. */
          mine = null;
          say('The merge stopped: ' + (friendly(err) || (err && err.message) || 'unknown error') +
              ' Nothing was deleted — you can try again.', 'err');
          if (window.console) console.error('OA merge:', err);
        });
    });
  }

  /**
   * The merge itself. `dup` is the account currently signed in on the primary
   * app; `kept` is the user object of the second app's session.
   *
   * Every step is idempotent, because a half-finished merge must be safe to
   * re-run: alerts are written under the id they already had, the profile
   * patch only fills blanks, and a posting already handed over is skipped.
   */
  function runMerge(fb, kept, survey, step) {
    var db = fb.firestore();                       // as the duplicate
    var app2 = secondaryApp(fb);
    var db2 = app2.firestore();                    // as the account we keep
    var dupUid = state.user.uid;
    var keptUid = kept.uid;
    var dupProfile = state.profile || {};
    var out = { alerts: 0, jobs: 0, cands: 0, places: 0, signInGone: false, deleteError: '' };

    /** Hand one collection's documents over to the kept account, as the
        CURRENT owner — the only account the rules allow to do it. Idempotent:
        a document already owned by the kept account is skipped, so a re-run
        after a half-finished merge moves only what is left. */
    function handOver(colName, docsList) {
      var moved = 0;
      var writes = (docsList || []).map(function (j) {
        if (j.data.uid === keptUid) return null;
        moved++;
        return db.collection(colName).doc(j.id).update({
          uid: keptUid,
          mergedFrom: dupUid,
          mergedAt: fb.firestore.FieldValue.serverTimestamp()
        });
      }).filter(Boolean);
      return Promise.all(writes).then(function () { return moved; });
    }

    var alertsCol = db.collection(OAFB.col.users).doc(dupUid).collection(OAFB.col.alerts);
    var keptAlerts = db2.collection(OAFB.col.users).doc(keptUid).collection(OAFB.col.alerts);

    return Promise.resolve(survey || surveyAccount(fb))
      .then(function (s) {
        survey = s;
        // Refuse rather than strand. If ANY posting collection could not be
        // listed we do not know what would be left behind, and the last step
        // of this merge deletes the only sign-in that could ever reach it
        // again.
        if (!survey.postingsOk) {
          throw new Error('we could not read this account\'s postings, so nothing was ' +
            'moved. Reload the page and try again.');
        }
        return keptAlerts.get();
      })

      // 1. alerts — same id, so a retry cannot double them; an alert that
      //    would send exactly what one already there sends is skipped.
      .then(function (snap) {
        var have = {}, sigs = {};
        snap.docs.forEach(function (d) { have[d.id] = true; sigs[alertSig(d.data())] = true; });
        var writes = survey.alerts.map(function (a) {
          if (have[a.id] || sigs[alertSig(a.data)]) return null;
          var doc = { mergedFrom: dupUid };
          ALERT_FIELDS.forEach(function (k) {
            if (a.data[k] !== undefined) doc[k] = a.data[k];
          });
          out.alerts++;
          return keptAlerts.doc(a.id).set(doc, { merge: true });
        }).filter(Boolean);
        return Promise.all(writes);
      })
      .then(function () {
        step(out.alerts ? 'Moved ' + count(out.alerts, 'e-mail alert') + '.'
                        : 'No e-mail alerts needed moving.');
        return db2.collection(OAFB.col.profiles).doc(keptUid).get();
      })

      // 2. profile — fill-empty, so the kept account is never renamed
      .then(function (snap) {
        var patch = profilePatch(snap && snap.exists ? snap.data() : {}, dupProfile);
        if (!Object.keys(patch).length) { step('Your details were already there.'); return; }
        return db2.collection(OAFB.col.profiles).doc(keptUid).set(patch, { merge: true })
          .then(function () { step('Filled in your details where the other account had none.'); });
      })

      // 3. postings — the reason both accounts are signed in at once. Job
      //    postings, candidate profiles and placement reports all hand over
      //    the same way; _firestore.rules carries an identical merge clause
      //    for each of the three collections.
      .then(function () { return handOver(OAFB.col.jobSubmissions, survey.jobs); })
      .then(function (n) {
        out.jobs = n;
        step(n ? 'Handed over ' + count(n, 'job posting') + ' — you can still ' +
                 'correct or withdraw ' + (n === 1 ? 'it' : 'them') + '.'
               : 'No job postings needed handing over.');
        return handOver(OAFB.col.candidateSubmissions, survey.cands);
      })
      .then(function (n) {
        out.cands = n;
        if (n) step('Handed over ' + count(n, 'candidate profile') + '.');
        return handOver(OAFB.col.placementSubmissions, survey.places);
      })
      .then(function (n) {
        out.places = n;
        if (n) step('Handed over ' + count(n, 'placement report') + '.');
      })

      // 4. identity keys now belong to the kept account, so the duplicate
      //    check stops pointing at an account that no longer exists
      .then(function () {
        var keys = [];
        if (dupProfile.orcid) keys.push(Promise.resolve('orcid:' + dupProfile.orcid));
        if (state.user.email) keys.push(emailKey(state.user.email).catch(function () { return ''; }));
        return Promise.all(keys).then(function (ks) {
          return Promise.all(ks.filter(Boolean).map(function (k) {
            return db2.collection(OAFB.col.accountKeys).doc(k)
              .set({ uid: keptUid, t: Date.now() }).catch(function () {});
          }));
        });
      })

      // 5. ONLY NOW delete. The duplicate's alerts have to go explicitly:
      //    deleting a Firebase sign-in does not delete its Firestore data, and
      //    the mailer reads every alert in the database by collection group —
      //    so leaving them behind would send the user two of everything for
      //    ever.
      .then(function () {
        return Promise.all(survey.alerts.map(function (a) {
          return alertsCol.doc(a.id).delete().catch(function () {});
        }));
      })
      .then(function () {
        return Promise.all([
          db.collection(OAFB.col.profiles).doc(dupUid).delete().catch(function () {}),
          db.collection(OAFB.col.registered).doc(dupUid).delete().catch(function () {}),
          /* …and the roster row, for the same reason as the tally beside it:
             deleting a sign-in does not delete its Firestore data, so a row
             left behind would list one person twice on the Admin area for
             ever. Both are owner-deletes, done here while we can still write
             as the duplicate.

             The duplicate's message THREAD is deliberately NOT deleted. Only
             the maintainer may delete one (a thread whose history either
             party can erase is not a record of anything), and nothing here
             sends anything, so an orphan costs no e-mail — unlike the alert
             subscriptions above, which is why those must go. The Admin area
             renders a thread whose roster row has gone as exactly that, and
             the maintainer can remove it there. */
          db.collection((OAFB.col && OAFB.col.userDirectory) || 'userDirectory')
            .doc(dupUid).delete().catch(function () {})
        ]);
      })
      .then(function () {
        step('Cleared the old account.');
        return disposeSecondary(fb);
      })

      // 6. the sign-in itself
      .then(function () { return deleteCurrentSignIn(fb); })
      .then(function () {
        out.signInGone = true;
        step('Removed the old sign-in.');
        return out;
      })
      .catch(function (err) {
        // The data all moved and only the sign-in removal failed. Reporting
        // that as a failed merge would be untrue — and would invite a retry
        // that re-runs the whole thing.
        if (err && err.__afterMove) {
          out.deleteError = err.message;
          step('Could not remove the old sign-in.');
          return out;
        }
        throw err;
      });
  }

  /** Delete the sign-in we are currently using, re-proving it first if
      Firebase asks — with whichever method this account actually has. */
  function deleteCurrentSignIn(fb) {
    var u = state.user;
    return u.delete().catch(function (e) {
      if (!e || e.code !== 'auth/requires-recent-login') throw tagAfterMove(e);
      return reauthCurrent(fb).then(function () { return u.delete(); })
        .catch(function (e2) { throw tagAfterMove(e2); });
    });
  }

  function tagAfterMove(e) {
    var err = e instanceof Error ? e : new Error(String((e && e.message) || e));
    err.__afterMove = true;
    if (!err.message) err.message = 'unknown error';
    return err;
  }

  function reauthCurrent(fb) {
    var u = state.user, ids = providerIds();
    if (ids.indexOf('google.com') !== -1) {
      return u.reauthenticateWithPopup(new fb.auth.GoogleAuthProvider());
    }
    if (ids.indexOf('oidc.orcid') !== -1) {
      return u.reauthenticateWithPopup(new fb.auth.OAuthProvider('oidc.orcid'));
    }
    if (ids.indexOf('password') !== -1) {
      var pw = window.prompt('For safety, please re-enter the password of the account being ' +
        'merged away (' + (u.email || '') + '):');
      if (!pw) return Promise.reject(new Error('re-authentication was cancelled'));
      return u.reauthenticateWithCredential(
        fb.auth.EmailAuthProvider.credential(u.email, pw));
    }
    return Promise.reject(new Error('this account has no sign-in method we can re-check'));
  }

  /* ---------------------------------------------------- duplicate detection

     Each session claims its identity keys. A key already claimed by ANOTHER
     uid means the same person holds two accounts. The first claim always
     stands — the conflicting session never overwrites it — except when this
     account VERIFIABLY holds the identity itself (an ORCID we were given by an
     ORCID sign-in, or the account's own Firebase e-mail), which is how the
     ghost claim left behind by an account that has already been merged away
     heals instead of nagging for ever.

     Every read and write here is best effort: until the accountKeys rule in
     v2/_firestore.rules is published they all fail, and nothing else may
     depend on them. */

  var accountKeysChecked = false, duplicateNoted = false;

  function claimAccountKeys() {
    if (accountKeysChecked || !state.user || !window.OAFB || !OAFB.enabled) return;
    accountKeysChecked = true;

    var uid = state.user.uid;
    var p = state.profile || {};
    var authEmail = String(state.user.email || '').trim().toLowerCase();
    var keys = [];
    if (p.orcid) keys.push(Promise.resolve('orcid:' + p.orcid));
    if (authEmail) keys.push(emailKey(authEmail).catch(function () { return ''; }));
    if (!keys.length) return;

    OAFB.ready().then(function (fb) {
      var db = fb.firestore();
      Promise.all(keys).then(function (ks) {
        ks.filter(Boolean).forEach(function (k) {
          var ref = db.collection(OAFB.col.accountKeys).doc(k);
          ref.get().then(function (d) {
            if (!state.user || state.user.uid !== uid) return;    // signed out meanwhile
            var held = d.exists && (d.data() || {}).uid;
            if (held && held !== uid) { keyConflict(k, ref, uid, !!authEmail); return; }
            ref.set({ uid: uid, t: Date.now() }).catch(function () {});
          }).catch(function () {});
        });
      });
    }).catch(function () {});
  }

  function keyConflict(key, ref, uid, emailIsAuth) {
    var p = state.profile || {};
    var holdsIt = key.indexOf('orcid:') === 0
      ? !!(p.orcid && key === 'orcid:' + p.orcid && (p.orcidVerified || hasProvider('oidc.orcid')))
      : emailIsAuth;                       // the key was built from our own auth e-mail

    // A stale claim from an account that has already been merged away.
    if (holdsIt && !isOrcidOnly()) {
      ref.set({ uid: uid, t: Date.now() }).catch(function () {});
      return;
    }
    noteDuplicate(key);
  }

  function noteDuplicate(key) {
    if (duplicateNoted) return;
    duplicateNoted = true;
    var what = key.indexOf('orcid:') === 0 ? 'ORCID iD' : 'e-mail address';

    if (isOrcidOnly()) {
      // THIS sign-in is the duplicate: its iD already belongs to an account the
      // user had first. Open the repair with the reason on screen rather than
      // leaving them to find it in a menu.
      openMerge();
      var m = document.getElementById('oa-merge-msg');
      if (m) {
        m.className = 'oa-auth-msg is-ok';
        m.textContent = 'You already have an Operations Academia account with the same ' +
          what + '. Sign in to it below and this ORCID registration will be merged into it.';
      }
      return;
    }
    window.alert('Another Operations Academia account uses the same ' + what + ' as this one. ' +
      'If it is also yours, sign in to it and use Edit profile → "Merge this account into ' +
      'another of mine" to bring everything here.');
  }

  function signOut() {
    writeHint(null);          // clears the picture with it — see writeHint
    // Repaint AT ONCE, before awaiting the SDK. The chip is painted from the
    // hint and is therefore clickable long before Firebase has landed, and
    // deferring everything to ready() left the name, e-mail and avatar sitting
    // there with no sign that anything had happened. Telling the listeners too,
    // so the posting form and the alerts page fall back to their gate rather
    // than staying open for an account that is on its way out.
    state.user = null;
    state.profile = null;
    state.pending = false;
    closeVerifyPanel();       // "Use a different account" lands here
    var gateCard = $('#oa-profile');   // the gated profile card refuses to close; leaving is how it goes
    if (gateCard && gateCard.parentNode) gateCard.parentNode.removeChild(gateCard);
    connectBusy = {};
    queue.length = 0;
    /* the counts belong to the account that is leaving; a shared machine must
       not show the next person how many postings the last one had */
    try { localStorage.removeItem(COUNT_KEY); localStorage.removeItem('oaAdminSummary:v1'); sessionStorage.removeItem(COUNT_SESSION); } catch (e) { /* ignore */ }
    /* the forum's handle for the season (sessionStorage) and its seen-marks,
       saved questions and watched tags (localStorage) belong to the account
       that is leaving too: a handle is the one identity the forum has, and
       the next person on this machine must not inherit it, the marks of what
       the last one had read, or the list of what they had saved */
    try {
      localStorage.removeItem('oa-forum-me');
      sessionStorage.removeItem('oa-forum-me');   // where a page before 2026-09-06 kept it
      localStorage.removeItem('oa-forum-seen');
      localStorage.removeItem('oa-forum-saved');
    } catch (e) { /* ignore */ }
    paint();
    notify(null);
    if (!window.OAFB || !OAFB.enabled) return;
    OAFB.ready()
      .then(function (fb) { return fb.auth().signOut(); })
      .catch(function () {
        // ready() rejects when gstatic is unreachable, and that rejection can
        // arrive AFTER the hint-painted chip has been clicked. Unhandled it is
        // an uncaught error in the page. The hint is already gone, so the
        // honest end state is the one the header shows for a dead SDK.
        state.failed = true;
        paint();
      });
  }

  /* -------------------------------------------------------------- lifecycle */

  /** Run fn once a user is known. Queues while auth is still resolving; opens
      the sign-in modal only if we end up genuinely signed out. */
  function whenSignedIn(fn) {
    // a pending account cannot run anything yet; what it can do is lift its
    // gate, so that is the card a click reaches
    if (state.pending) { openPendingCard(); return; }
    /* UNRESOLVED BEFORE SIGNED IN: for the length of settleAccount's profile
       read state.user is set and the answer is not yet known, and a callback
       run then would act for an account about to be held at its card. The
       2026-09-28 review found the two tests the other way round; enterSession
       runs the queue once the account is admitted. */
    if (!state.resolved) { queue.push(fn); return; }
    if (state.user) { fn(state.user); return; }
    openAuth();
  }

  function onChange(fn) {
    listeners.push(fn);
    if (state.resolved) fn(state.pending ? null : state.user);
  }

  function notify(u) {
    listeners.forEach(function (fn) { try { fn(u); } catch (e) {} });
  }

  /** Everything a USABLE signed-in session does on arrival. Factored out of
      the auth handler because the e-mail verification lift has to do the
      same things later, once the address is confirmed, and two copies of
      this list would drift. */
  function enterSession(u, fb, preloaded) {
    loadProfile(u, preloaded);
    loadCounts(u);
    // Contentless tally so the Admin area can count registered users
    // without anyone being able to read the user list. Same shape as
    // /lit/'s registeredUsers/{uid}, a coarse timestamp and nothing else,
    // but admin-read, not public: the figure is the maintainer's alone
    // (owner, 2026-08-23). The write stays the owner's own, and the
    // merge deletes the duplicate's mark so the count is of people.
    //
    // ONCE PER SESSION, as /lit/ does it, not once per page view. This
    // is a flat multi-page site: a signed-in reader opening ten pages
    // would otherwise cost ten writes, all of them overwriting the same
    // coarse timestamp, against a 20k/day free-tier ceiling.
    var tally = 'oaTally:' + u.uid, done = false;
    try { done = !!sessionStorage.getItem(tally); } catch (e) { /* private mode */ }
    if (!done) {
      try { sessionStorage.setItem(tally, '1'); } catch (e) { /* private mode */ }
      fb.firestore().collection(OAFB.col.registered).doc(u.uid)
        .set({ t: Date.now() }, { merge: true })
        .catch(function () { /* rule not deployed yet, never block sign-in */ });
    }

    var q = queue.splice(0, queue.length);
    q.forEach(function (fn) { try { fn(u); } catch (e) { if (window.console) console.error(e); } });
  }

  /** Read the account's profile and decide: a complete one enters like
      anybody else, an incomplete one is gated behind its card. Every account
      since 2026-09-28; a Google or ORCID one before that, which is why the
      provider's own name and picture are seeded FIRST, fill-empty, so a
      Google account is not asked for a name Google has just handed over (a
      no-op for a password account, whose displayName Firebase leaves null).
      A read that FAILS admits the account as it always did: the gate is a
      completeness measure and not a security boundary (a scripted client
      writes what it likes either way), and locking a complete member out on
      a network blip is the worse error. */
  var settling = null;   // the uid whose profile read is in flight
  function settleAccount(u, fb) {
    var uid = u.uid;
    /* ONCE AT A TIME PER ACCOUNT: the auth event and a lift (a second press
       of "I have verified it" while the first is still reading) must not
       settle the same account twice, which would enter the session twice and
       tell every listener twice. */
    if (settling === uid) return;
    settling = uid;
    function ours() { return !!(state.user && state.user.uid === uid); }
    profileDoc(fb, uid).get()
      .then(function (snap) { return (snap && snap.exists ? snap.data() : null) || null; },
            function () { return undefined; })          // unreadable is unknown, not empty
      .then(function (p) {
        if (!ours()) return;
        if (p !== undefined) state.profile = p;
        /* …and the iD an ORCID sign-in proved, for the same reason: it is the
           provider's own word, and a gated account that gives up should still
           carry it. Both are no-ops on a profile that has them. */
        return seedProfileFromUser()
          .then(function () { return ours() ? seedOrcidFromProvider() : null; })
          .then(function () {
            if (!ours()) return;
            if (p !== undefined && needsProfile(u, state.profile)) enterGate(u, profileGaps(u, state.profile));
            else admit(u, fb, p === undefined ? undefined : (state.profile || null));
          });
      })
      .catch(function () { if (ours()) admit(u, fb); })
      .then(function () { if (settling === uid) settling = null; });
  }

  /** The ordinary signed-in arrival, once the account is known to be usable. */
  function admit(u, fb, preloaded) {
    state.pending = false;
    state.resolved = true;
    writeHint(u);
    paint();
    enterSession(u, fb, preloaded);
    notify(u);
  }

  /* THE GATE. Everything the verification branch of the auth handler does for
     an unconfirmed password account, for any account that has not said who it
     is (a Google or ORCID one alone until 2026-09-28): no hint (the next page
     would paint it signed in), no
     roster row, no tally, no counts, the listeners hear null so every page
     locks, and the one card this account can use opens on every page until it
     is answered. The marker is the verification gate's own (PENDING_KEY), so
     every page's head snippet already reads it and the archive's hint is
     ignored for it in the same way. */
  function enterGate(u, gaps) {
    state.pending = 'profile';
    state.resolved = true;
    writeHint(null);
    markPending(u.uid, true);
    paint();
    /* THE QUEUE IS HELD FOR THE LIFT, NOT EMPTIED. What whenSignedIn() queued
       while the session restored is this page's own work for the account that
       has just turned out to be signed in: the three edit forms queue the READ
       of the posting or profile being edited at boot, before anything has
       resolved. Emptying it here (as this did until 2026-09-21) meant a gated
       owner arriving on ?edit= met a form headed "Edit your profile" with
       every box blank once they had answered the card, and a Save then wrote
       the blanks over the stored document under "Your changes have been
       saved". liftGate enters through enterSession, which runs the queue;
       Sign out instead drops it, since signOut clears it. */
    if (!leaving) openGateCard(gaps);
    notify(null);
  }

  /** The gated card: the welcome wording on the visit that made the account
      (the sign-up's own mark), the finish-registering wording after that.
      Brought to the front rather than redrawn when it is already open, so a
      press on the header chip does not throw away what has been typed. */
  function openGateCard(gaps) {
    var open = $('#oa-profile');
    if (open && !open.hidden) {
      var box = $('#oa-profile-form .oa-missing input:not([disabled])', open);
      if (box) box.focus();
      return;
    }
    var u = state.user;
    if (!u) return;
    openProfile(takeAskAffiliation(u.uid), { require: gaps || profileGaps(u, state.profile), gate: true });
  }

  /** Saved with nothing left owing: the account enters, with everything the
      auth event would have done for it (liftVerification's shape). The
      profile just saved is handed to enterSession, so nothing is read again. */
  function liftGate(u) {
    state.pending = false;
    markPending(u.uid, false);
    writeHint(u, displayName(u));
    paint();
    if (window.OAFB && OAFB.enabled) {
      OAFB.ready().then(function (fb) { enterSession(u, fb, state.profile || null); })
        .catch(function () { /* said elsewhere */ });
    }
    notify(u);
  }

  /** Which card a pending account is sent to: the one that lifts ITS gate. */
  function openPendingCard(auto) {
    if (state.pending === 'profile') openGateCard();
    else openVerifyPanel(null, null, auto);
  }

  /** The pending chip's tooltip, naming what is still owed. */
  function pendingTitle() {
    if (state.pending !== 'profile') return 'Your e-mail address has not been confirmed yet';
    var owed = listWords(profileGaps(state.user, state.profile).map(function (k) { return ASK_WORD[k]; }));
    return 'The site still needs ' + (owed || 'a few details') + ' before you can use it';
  }

  function boot() {
    /* THE ARCHIVE CANNOT CLEAR WHAT IT DOES NOT KNOW ABOUT. /v2/ is frozen, is
       served from this same origin, and its own sign-out removes only the hint
       key it was written against — so a sign-out performed there would leave
       this account's photograph sitting in localStorage indefinitely. No hint
       means nobody is signed in, and a picture with nobody to belong to is
       deleted on the next visit to a live page. */
    try {
      if (!readHint() && localStorage.getItem(PHOTO_KEY)) localStorage.removeItem(PHOTO_KEY);
    } catch (e) { /* private mode */ }
    paint();
    if (!window.OAFB || !OAFB.enabled) { state.resolved = true; return; }

    OAFB.ready().then(function (fb) {
      fb.auth().onAuthStateChanged(function (u) {
        /* The profile belongs to the account that was signed in, and NOTHING
           was clearing it when a DIFFERENT account arrived — only when the
           user left. So the first thing the new session did was write a hint
           from the old session's profile: sign out of one account and into
           another on the same machine, and the second account's chip wore the
           first one's photograph. Clear it whenever the uid changes. */
        var was = state.user && state.user.uid;
        watchMessages(null);
        state.user = u || null;
        state.resolved = true;
        if (!u || was !== u.uid) state.profile = null;
        // Whoever signs in next gets their own identity check — otherwise a
        // second account signed in on the same page would inherit the first
        // one's "already checked" latch and never be looked at.
        accountKeysChecked = false;
        duplicateNoted = false;

        /* AN UNCONFIRMED PASSWORD ACCOUNT IS SIGNED OUT FOR EVERYTHING BUT THE
           CARD. No hint (the next page would paint it signed in), no profile
           read, no roster row, no tally, no identity keys, no counts, and the
           listeners hear null so every page locks. The card opens unless it
           is already open, which is the registration path, where the form
           has just drawn it with its own wording. Anything queued while the
           session restored is HELD for the lift rather than dropped: it is
           the page's work for this very account (an edit form's read of the
           document it is editing), and liftVerification runs it through
           enterSession once the address is confirmed. See enterGate. */
        state.pending = needsVerification(u);
        if (state.pending) {
          writeHint(null);
          markPending(u.uid, true);      // and a hint /v2/ writes for it is ignored
          paint();
          /* the register card opens its own, with the 'sent' lede, once the
             account is made: not this one over it (see regBusy) */
          if (!$('#oa-verify') && !regBusy) openVerifyPanel(null, null, true);
          notify(null);
          return;
        }

        /* EVERY SIGNED-IN ACCOUNT IS ADMITTED BY ITS PROFILE (needsProfile,
           and the owner's rule beside it; a Google or ORCID account alone
           until 2026-09-28). The decision needs the document, so the session
           stays unresolved for the length of that one read: the header goes
           on painting from the hint (a complete account's says signed in, a
           gated one's is absent, so neither flashes), whenSignedIn queues,
           and the listeners hear nothing until the answer is known. The read
           is handed on to enterSession so the ordinary path does not pay it
           twice. */
        if (u) {
          state.resolved = false;
          settleAccount(u, fb);
          return;
        }

        writeHint(null);
        paint();
        // Anything queued during the restore window belongs to someone who
        // turns out NOT to be signed in. Dropping it silently loses the
        // click; whenSignedIn's own contract is to offer the sign-in box.
        var pending = queue.splice(0, queue.length);
        if (pending.length) openAuth();
        notify(null);
      });
    }).catch(function (err) {
      // The SDK itself could not be loaded — offline, a blocked CDN, an ad
      // blocker. Resolving without notifying would leave every page that waits
      // on onChange (the posting form, alerts, feedback) showing NEITHER its
      // form nor its sign-in prompt: a blank card with no explanation. Treat it
      // as "signed out, and say why".
      state.failed = true;
      state.resolved = true;
      /* ANYTHING QUEUED DURING THE RESTORE WINDOW IS SOMEBODY'S CLICK, and
         dropping it silently loses it: they pressed Download Excel, or Save
         as e-mail alert, and nothing at all happened. openAuth has its own
         branch for this state and says WHY the sign-in is unreachable, which
         is the same answer the signed-out branch above gives. */
      var stranded = queue.splice(0, queue.length);
      paint();
      notify(null);
      if (stranded.length) openAuth();
      if (window.console) console.error('OA accounts: ' + (err && err.message));
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  /** THE TOKEN THE RULES READ, RE-MINTED BEFORE THE ACCOUNT IS SURVEYED.

      `isOwner()` goes through `verified()`, which reads `email_verified` off
      the ID TOKEN, and the SDK caches that token for up to an hour. So an
      account that confirmed its address minutes ago goes on presenting the
      claims it had BEFORE it did, and every read of its own data is refused:
      its postings, its alerts, its profile. This file already records the
      rule on the verification lift (`confirmVerified`: reload() updates the
      user object, the rules read the token, "the second call is not
      optional") — and a session restored on a LATER page load lifts nothing,
      so nothing refreshed it.

      Owner, 2026-09-05: a newly registered account, taken straight to the
      personal area, could not be deleted. The panel reported that it could
      not read what the account had posted and disabled the button, which is
      a permission-denied wearing the clothes of a broken page.

      Best effort, deliberately: a refresh that fails changes nothing, and the
      read behind it reports for itself. */
  function freshClaims(u) {
    if (!u) return Promise.resolve();
    return Promise.resolve()
      .then(function () { return typeof u.reload === 'function' ? u.reload() : null; })
      ['catch'](function () {})
      .then(function () {
        return typeof u.getIdToken === 'function' ? u.getIdToken(true) : null;
      })
      ['catch'](function () {});
  }

  window.OAAccounts = {
    openAuth: openAuth,
    /** A page holding the real list corrects the menu's badge, for free. */
    setCount: setCount,
    /** …and a page that has just made ONE thing adds it, so the menu row it
        governs appears from that moment rather than the next session. */
    addCount: addCount,
    openProfile: openProfile,
    openMerge: openMerge,
    /* --- what an account holds, and how it goes -------------------------

       Both are the MERGE's own machinery, exported because deleting an
       account needs exactly the same two answers and a second copy of either
       would drift: `survey()` is what is at stake, and `deleteSignIn()` is
       the last step of both operations, re-proving the session first if
       Firebase asks. assets/oa-account-delete.js is the one caller; it is
       loaded by account.html and admin-area.html and by nothing else, so the
       delete panel's markup and copy stay out of the file every page
       downloads. */
    survey: function () {
      if (!state.user || !window.OAFB || !OAFB.enabled) {
        return Promise.reject(new Error('not signed in'));
      }
      var u = state.user;
      return OAFB.ready().then(function (fb) {
        return freshClaims(u).then(function () { return surveyAccount(fb); });
      });
    },
    /* `{ reauth: false }` deletes the sign-in WITHOUT asking for the password
       back. Firebase refuses to delete a session older than a few minutes
       until it is re-proved, and the merge has to ask, because nothing else
       can finish a merge. DELETING AN ACCOUNT DOES NOT: the work order is
       already filed and _scraper/purge-accounts.mjs removes the sign-in with
       the Admin SDK. Owner, 2026-09-05, having been stopped by that prompt on
       a password they did not remember: "There is no reason we ask them to add
       their password. It's too complicated, not needed." So the deletion path
       tries, and lets the sweep finish it rather than putting a password box
       between somebody and the door. */
    deleteSignIn: function (opts) {
      if (!state.user) return Promise.reject(new Error('not signed in'));
      var quiet = !!(opts && opts.reauth === false);
      var u = state.user;
      return OAFB.ready().then(function (fb) {
        return quiet ? u['delete']() : deleteCurrentSignIn(fb);
      });
    },
    profile: function () { return state.profile; },
    displayName: function () { return displayName(state.user); },
    signOut: signOut,
    whenSignedIn: whenSignedIn,
    onChange: onChange,
    /* null while the address is unconfirmed: to every page, an unverified
       password account is a reader who has not signed in */
    user: function () { return state.pending ? null : state.user; },
    resolved: function () { return state.resolved; },
    /* --- e-mail verification (see the block above the merge) ------------- */
    /** The unconfirmed account itself, for the verify page and the card;
        null when there is none. The one export that can see it. */
    pendingUser: function () { return state.pending && state.pending !== 'profile' ? state.user : null; },
    /** True while a signed-in account is HELD behind either gate (an
        unconfirmed address, or a provider account short of its profile), so a
        page can say "finish setting up your account" instead of "sign in" to
        somebody who already has. whenSignedIn() opens the card that lifts it. */
    held: function () { return !!state.pending; },
    needsVerification: function (u) { return needsVerification(u || state.user); },
    sendVerification: function () { return sendVerification(); },
    confirmVerified: function () { return confirmVerified(); },
    /** THE TOKEN THE RULES READ, RE-MINTED — the one definition, above.

        Exported because every form that WRITES is gated on `verified()`, and
        that reads `email_verified` off the ID TOKEN, which the SDK caches for
        up to an hour. A session the site rightly believes is confirmed can
        therefore still present a token minted before it was, and Firestore
        refuses the write as permission-denied — which the three submission
        forms reported as "its database rules have not been published",
        sending the poster and the maintainer after a deploy that was fine.
        (Owner, 2026-09-17, a job posting refused that way.)

        The deletion survey has re-minted first since 2026-09-05 for exactly
        this reason; the forms are the same defect on the path that matters
        most, so they call the same function rather than a second copy of it.
        Best effort, as there: a refresh that fails changes nothing and the
        write behind it reports for itself. */
    freshClaims: function (u) { return freshClaims(u || state.user); },
    openVerifyPanel: function () { openVerifyPanel(); },
    /** A sign-in or link error in the reader's own words, for the verify
        page, so its wording and the box's cannot drift. */
    friendly: friendly,
    /** The localStorage memory of the LAST resolved auth state — 'in', 'out',
        or null on a first visit. What lets a page paint its signed-in or
        signed-out shape immediately instead of holding everything blank while
        the SDK downloads and the session restores (~1-3 s on a cold cache);
        the real state reconciles it when it arrives. */
    hint: function () {
      if (state.resolved) return state.user && !state.pending ? 'in' : 'out';
      // The stored hint exists only for a signed-in session (sign-out removes
      // it), so a first-time visitor and a signed-out one read the same —
      // 'out' — which is the right shape to paint first for both.
      return readHint() ? 'in' : 'out';
    },
    /** True when the SDK itself could not be loaded — offline, a blocked
        CDN, an ad blocker. Pages use this to say so instead of offering a
        control that cannot work. */
    failed: function () { return state.failed; },
    /* `emailVerified` is not belt-and-braces here: isAdmin() in
       _firestore.rules requires `token.email_verified == true`, so without it
       this said yes where the database says no — a page drawing maintainer
       controls that every write then bounces. Every other client gate
       (oa-jobedit.js, oa-candidateedit.js, oa-placementedit.js,
       oa-rowedit.js, index.html's news curation) already checked it; this one
       was the odd one out. */
    isAdmin: function () {
      return !!(state.user && window.OAFB && state.user.emailVerified &&
        (state.user.email || '').toLowerCase() === String(OAFB.adminEmail).toLowerCase());
    },

    /* The decisions the merge makes, as pure functions of their inputs. They
       are exported because they are the part worth TESTING — what travels
       between two accounts and what does not — and a browser IIFE holding a
       live Firebase session is not a thing a test can reach into. Driven by
       v2/_scraper/page-test.mjs. */
    pure: {
      normOrcid: normOrcid,
      /* the gate's own rule (owner, 2026-09-14), pure in (user, profile) */
      providerOnly: providerOnly,
      needsProfile: needsProfile,
      profilePatch: profilePatch,
      alertSig: alertSig,
      initialsFrom: initialsFrom,
      providerSummary: providerSummary,
      isOrcidOnly: isOrcidOnly,
      // Both are pure functions of (profile, user), so the branches of the
      // card — a verified iD versus one to type, which sign-ins are still
      // worth attaching — can be rendered and read without a session.
      orcidFieldHTML: orcidFieldHTML,
      otherAccountsHTML: otherAccountsHTML,
      ALERT_FIELDS: ALERT_FIELDS,
      PROFILE_FIELDS: PROFILE_FIELDS,
      /* WHAT AN ACCOUNT STILL OWES (owner, 2026-09-12). Pure functions of
         (user, profile), so the browser suite can drive the rule that decides
         whether the card opens and which boxes it compels, rather than
         inferring it from a card it had to open first. */
      profileGaps: profileGaps,
      contactAddress: contactAddress,
      looksLikeEmail: looksLikeEmail
    }
  };
})();
