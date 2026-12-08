/* scripts/library-health.js */

(() => {
  const $ = (id) => document.getElementById(id);

  const cards = $('cards');
  const sections = $('sections');
  const status = $('status');
  let libraryScanWatchTimer = null;
  const MOTION_ART_STORAGE_KEY = 'nowplaying.ui.motionArtEnabled';
  const LIBRARY_SORT_STORAGE_KEY = 'nowplaying.libraryHealth.albumSortMode';

  function motionArtEnabled() {
    try {
      const v = String(localStorage.getItem(MOTION_ART_STORAGE_KEY) || '').trim().toLowerCase();
      if (!v) return true;
      return !(['0', 'false', 'off', 'no'].includes(v));
    } catch {
      return true;
    }
  }

  function syncAnimatedArtCardVisibility() {
    const card = $('animatedArtCacheCard');
    if (!card) return;
    card.style.display = motionArtEnabled() ? '' : 'none';
  }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[m]));
  }

  function setAlbumContext(folder) {
    const badge = $('albumContextBadge');
    const text = $('albumContextText');
    if (!badge || !text) return;
    const v = String(folder || '').trim();
    if (!v) {
      text.textContent = '';
      badge.style.display = 'none';
      return;
    }
    text.textContent = v;
    badge.style.display = '';
  }

  function renderTable(rows) {
    if (!rows?.length) return '<div class="muted">No samples.</div>';
    const body = rows.map((r) =>
      `<tr><td>${esc(r.artist)}</td><td>${esc(r.title)}</td><td>${esc(r.album)}</td><td>${esc(r.file)}</td></tr>`
    ).join('');
    return `
      <table>
        <thead><tr><th>Artist</th><th>Title</th><th>Album</th><th>File</th></tr></thead>
        <tbody>${body}</tbody>
      </table>
    `;
  }

  function renderGenreBars(rows, topN = Infinity) {
    const list = Array.isArray(rows)
      ? rows.slice(0, Number.isFinite(topN) ? topN : rows.length)
      : [];
    if (!list.length) return '<div class="muted">No genre data.</div>';

    const max = Math.max(1, ...list.map((r) => Number(r?.count || 0)));
    const body = list.map((r) => {
      const genre = String(r?.genre || '(Missing Genre)');
      const count = Number(r?.count || 0);
      const pct = Math.max(2, Math.round((count / max) * 100));

      return `
        <button
          type="button"
          class="gfQuickGenre"
          data-genre="${esc(genre)}"
          title="Open retag module for ${esc(genre)}"
          style="display:grid;grid-template-columns:minmax(180px,260px) 1fr auto;gap:8px;align-items:center;margin:6px 0;width:100%;background:transparent;border:1px solid transparent;border-radius:8px;padding:4px;cursor:pointer;color:inherit;text-align:left;"
        >
          <div class="muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="${esc(genre)}">${esc(genre)}</div>
          <div style="height:12px;background:#0a1222;border:1px solid #334;border-radius:999px;overflow:hidden;">
            <div style="height:100%;width:${pct}%;background:linear-gradient(90deg,#7dd3fc,#a78bfa);"></div>
          </div>
          <div style="font-variant-numeric:tabular-nums;min-width:52px;text-align:right;">${count.toLocaleString()}</div>
        </button>
      `;
    }).join('');

    return `<div>${body}</div>`;
  }

  function renderRatingBars(rows) {
    const list = Array.isArray(rows) ? rows.slice() : [];
    if (!list.length) return '<div class="muted">No rating data.</div>';

    list.sort((a, b) => Number(a?.rating || 0) - Number(b?.rating || 0));
    const max = Math.max(1, ...list.map((r) => Number(r?.count || 0)));

    const body = list.map((r) => {
      const rating = Number(r?.rating || 0);
      const count = Number(r?.count || 0);
      const pct = Math.max(2, Math.round((count / max) * 100));
      const label = rating === 0 ? '0 (unrated)' : String(rating);

      return `
        <div style="display:grid;grid-template-columns:minmax(180px,260px) 1fr auto;gap:8px;align-items:center;margin:6px 0;">
          <div class="muted">${esc(label)}</div>
          <div style="height:12px;background:#0a1222;border:1px solid #334;border-radius:999px;overflow:hidden;">
            <div style="height:100%;width:${pct}%;background:linear-gradient(90deg,#86efac,#22c55e);"></div>
          </div>
          <div style="font-variant-numeric:tabular-nums;min-width:52px;text-align:right;">${count.toLocaleString()}</div>
        </div>
      `;
    }).join('');

    return `<div>${body}</div>`;
  }

  function renderGenreFolderPicker(rows) {
    const list = Array.isArray(rows) ? rows : [];
    if (!list.length) return '<div class="muted">No folders for selected genre.</div>';

    const body = list.map((r, i) => `
      <tr>
        <td><input type="checkbox" class="gfFolderChk" data-idx="${i}"></td>
        <td>${esc(r.folder)} <span class="muted">(${esc(r.artist || 'Unknown Artist')})</span></td>
        <td>${Number(r.trackCount || 0).toLocaleString()}</td>
      </tr>
    `).join('');

    return `
      <div class="row" style="margin:6px 0 8px;">
        <label><input type="checkbox" id="gfAll"> Check/uncheck all folders</label>
      </div>
      <table>
        <thead><tr><th></th><th>Folder</th><th>Tracks</th></tr></thead>
        <tbody>${body}</tbody>
      </table>
    `;
  }

  function summarizeSkipDetails(details) {
    const rows = Array.isArray(details) ? details : [];
    if (!rows.length) return '';
    const m = new Map();
    rows.forEach((r) => {
      const k = String(r?.reason || 'unknown');
      m.set(k, Number(m.get(k) || 0) + 1);
    });
    return Array.from(m.entries()).map(([k, v]) => `${k}: ${v}`).join(', ');
  }

  function folderOf(file) {
    const f = String(file || '');
    const i = f.lastIndexOf('/');
    return i > 0 ? f.slice(0, i) : '(root)';
  }

  function leafName(p) {
    const s = String(p || '');
    const i = s.lastIndexOf('/');
    return i >= 0 ? s.slice(i + 1) : s;
  }

  function renderFolderSelection(prefix, rows) {
    if (!rows?.length) return '<div class="muted">No samples.</div>';

    const groups = new Map();
    rows.forEach((r, i) => {
      const folder = folderOf(r.file);
      if (!groups.has(folder)) groups.set(folder, []);
      groups.get(folder).push({ r, i });
    });

    const foldersHtml = Array.from(groups.entries())
      .sort((a, b) => a[0].localeCompare(b[0], undefined, { sensitivity: 'base' }))
      .map(([folder, items]) => {
        const token = encodeURIComponent(folder);
        const body = items.map(({ r, i }) => `
          <tr>
            <td><input type="checkbox" class="${prefix}TrackChk" data-idx="${i}" data-folder="${token}"></td>
            <td>${esc(r.artist)}</td>
            <td>${esc(r.title)}</td>
            <td>${esc(r.album)}</td>
            <td>${esc(leafName(r.file))}</td>
          </tr>
        `).join('');

        const albumName = folder === '(root)' ? '(root)' : leafName(folder);
        const artistSet = new Set(items.map(({ r }) => String(r.artist || '').trim()).filter(Boolean));
        const artistLabel =
          artistSet.size === 1 ? Array.from(artistSet)[0]
            : (artistSet.size > 1 ? 'Various Artists' : 'Unknown Artist');

        return `
          <details style="margin:6px 0;">
            <summary>
              <input type="checkbox" class="${prefix}FolderChk" data-folder="${token}">
              ${esc(albumName)} — <span class="muted">${esc(artistLabel)}</span> <span class="muted">(${items.length})</span>
            </summary>
            <div class="muted" style="margin:4px 0 6px 22px;">${esc(folder)}</div>
            <table>
              <thead><tr><th></th><th>Artist</th><th>Title</th><th>Album</th><th>Track File</th></tr></thead>
              <tbody>${body}</tbody>
            </table>
          </details>
        `;
      }).join('');

    return `
      <div class="row" style="margin:6px 0 8px;">
        <label><input type="checkbox" id="${prefix}All"> Check/uncheck all folders + tracks</label>
      </div>
      ${foldersHtml}
    `;
  }

  function initFolderSelectionHandlers(prefix) {
    const allBox = $(`${prefix}All`);
    if (allBox) {
      allBox.addEventListener('change', () => {
        document.querySelectorAll(`.${prefix}FolderChk,.${prefix}TrackChk`).forEach((el) => {
          el.checked = allBox.checked;
        });
      });
    }

    document.querySelectorAll(`.${prefix}FolderChk`).forEach((fcb) => {
      fcb.addEventListener('change', () => {
        const token = fcb.getAttribute('data-folder');
        document.querySelectorAll(`.${prefix}TrackChk[data-folder="${token}"]`).forEach((t) => {
          t.checked = fcb.checked;
        });
      });
    });
  }

  function collectSelectedFiles(prefix, rows) {
    const fileSet = new Set();

    Array.from(document.querySelectorAll(`.${prefix}TrackChk:checked`)).forEach((el) => {
      const row = rows[Number(el.getAttribute('data-idx'))];
      if (row?.file) fileSet.add(row.file);
    });

    Array.from(document.querySelectorAll(`.${prefix}FolderChk:checked`)).forEach((el) => {
      const token = el.getAttribute('data-folder');
      Array.from(document.querySelectorAll(`.${prefix}TrackChk[data-folder="${token}"]`)).forEach((trackEl) => {
        const row = rows[Number(trackEl.getAttribute('data-idx'))];
        if (row?.file) fileSet.add(row.file);
      });
    });

    return Array.from(fileSet);
  }

  function setCardValue(labelRe, value) {
    document.querySelectorAll('.card').forEach((card) => {
      const k = card.querySelector('.k');
      const v = card.querySelector('.v');
      if (k && v && labelRe.test(k.textContent || '')) {
        v.textContent = Number(value || 0).toLocaleString();
      }
    });
  }

  function defaultApiBase() {
    // Keep browser routing in one place. HTTPS is terminated by the public
    // proxy; :3101 is plain HTTP and must not be reconstructed on HTTPS.
    const shared = globalThis.NPArt?.apiBase;
    if (typeof shared === 'function') return String(shared()).replace(/\/+$/, '');

    // The helper is loaded before this consumer. This defensive fallback
    // retains its routing contract if a cached/partial page ever omits it.
    const protocol = location.protocol || 'http:';
    const port = String(location.port || '');
    if (protocol === 'https:' || !port || port === '80' || port === '443' || port === '3101') {
      return location.origin.replace(/\/+$/, '');
    }
    const target = new URL(location.origin);
    target.port = port === '8000' ? '3000' : '3101';
    return target.origin;
  }

  function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

  async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(new Error('timeout')), Math.max(1000, Number(timeoutMs || 15000)));
    try {
      return await fetch(url, { ...options, signal: ctrl.signal });
    } catch (e) {
      if (e?.name === 'AbortError') {
        const err = new Error('Request timed out');
        err.code = 'ETIMEDOUT';
        throw err;
      }
      throw e;
    } finally {
      clearTimeout(t);
    }
  }

  async function startLibraryHealthRefreshJob(apiBase, key, sampleLimit = 100) {
    const r = await fetch(`${apiBase}/config/library-health/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-track-key': key },
      body: JSON.stringify({ sampleLimit }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
    return j;
  }

  async function waitForLibraryHealthReady(apiBase, key, timeoutMs = 120000, intervalMs = 2500) {
    const started = Date.now();
    while ((Date.now() - started) < timeoutMs) {
      const r = await fetch(`${apiBase}/config/library-health/job`, { headers: { 'x-track-key': key }, cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j?.ok && !j?.running && j?.cache) return true;
      await sleep(intervalMs);
    }
    return false;
  }

  function stopLibraryScanWatch() {
    if (libraryScanWatchTimer) {
      clearInterval(libraryScanWatchTimer);
      libraryScanWatchTimer = null;
    }
  }

  function startLibraryScanWatch(apiBase, key) {
    stopLibraryScanWatch();
    let elapsedSec = 0;
    let quickShown = false;

    const tick = async () => {
      elapsedSec += 3;
      try {
        const r = await fetchWithTimeout(`${apiBase}/config/library-health/job`, {
          headers: { 'x-track-key': key },
          cache: 'no-store',
        }, 8000);
        const j = await r.json().catch(() => ({}));

        if (r.ok && j?.ok) {
          if (!j?.running && j?.cache) {
            stopLibraryScanWatch();
            run().catch(() => {});
            return;
          }

          if (!quickShown && elapsedSec >= 15) {
            quickShown = true;
            run({ scanLimit: 6000 }).finally(() => {
              if (status) status.innerHTML = `<span class="spin" aria-hidden="true"></span>Building full library scan in background… (${elapsedSec}s)`;
            }).catch(() => {});
          } else if (status) {
            status.innerHTML = `<span class="spin" aria-hidden="true"></span>First library scan is running in the background… (${elapsedSec}s)`;
          }
          return;
        }
      } catch (_) {}

      if (elapsedSec >= 300) {
        stopLibraryScanWatch();
        if (status) status.textContent = 'Library scan is taking longer than expected. Click Refresh scan to check again.';
      }
    };

    tick().catch(() => {});
    libraryScanWatchTimer = setInterval(() => { tick().catch(() => {}); }, 3000);
  }

  function setPillState(pillId, state){
    const map = {
      ok: { c:'#22c55e', b:'rgba(34,197,94,.55)' },
      warn: { c:'#f59e0b', b:'rgba(245,158,11,.55)' },
      bad: { c:'#ef4444', b:'rgba(239,68,68,.55)' },
      off: { c:'#64748b', b:'rgba(100,116,139,.45)' },
    };
    const s = map[state] || map.off;
    const pill = $(pillId);
    if (!pill) return;
    const dot = pill.querySelector('.dot');
    if (dot) { dot.style.background = s.c; dot.style.boxShadow = `0 0 0 6px ${s.b.replace('.55','.20')}`; }
    pill.style.borderColor = s.b;
  }

  async function loadRuntimeMeta() {
    const apiHintEl = $('apiHint');
    const webHintEl = $('webHint');
    const alexaHintEl = $('alexaHint');
    const moodeHintEl = $('moodeHint');
    const apiBaseEl = $('apiBase');
    const keyEl = $('key');

    const host = location.hostname || 'sonuvi.local';
    // Do not replace a value already supplied by an embedding/manual caller.
    // This also leaves a working override intact when runtime metadata fails.
    const existingApiBase = String(apiBaseEl?.value || '').trim().replace(/\/$/, '');
    const guess = existingApiBase || defaultApiBase();
    const existingKey = String(keyEl?.value || '').trim();
    const localKey = String(globalThis.SonuviRuntimeAuth?.trackKey?.() || '').trim();
    if (keyEl && !existingKey && localKey) keyEl.value = localKey;
    try {
      const r = await fetch(`${guess}/config/runtime`, { cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);

      const cfg = j.config || {};
      // Runtime metadata is display-only. It neither supplies credentials nor
      // redirects a proxied HTTPS page to an internal API listener.
      if (apiBaseEl && !existingApiBase) apiBaseEl.value = guess;
      if (apiHintEl) apiHintEl.textContent = new URL(guess, location.href).host || host;
      if (webHintEl) webHintEl.textContent = location.host || host;
      const axEnabled = !!cfg?.alexa?.enabled;
      const axDomain = String(cfg?.alexa?.publicDomain || '').trim();
      if (alexaHintEl) alexaHintEl.textContent = !axEnabled ? 'disabled' : (axDomain ? 'moode.••••••••.com' : 'missing domain');
      const moodeHost = String(cfg?.moode?.sshHost || cfg?.mpd?.host || cfg?.mpdHost || '').trim();
      if (moodeHintEl) moodeHintEl.textContent = moodeHost ? `confirmed (${moodeHost})` : 'not verified';
      setPillState('apiPill','ok');
      setPillState('webPill','ok');
      setPillState('alexaPill', !axEnabled ? 'off' : (axDomain ? 'ok' : 'warn'));
      setPillState('moodePill', moodeHost ? 'ok' : 'warn');
      return;
    } catch {}

    if (apiBaseEl && !existingApiBase) apiBaseEl.value = guess;
    if (apiHintEl) apiHintEl.textContent = new URL(guess, location.href).host || host;
    if (webHintEl) webHintEl.textContent = location.host || host;
    if (alexaHintEl) alexaHintEl.textContent = 'unknown';
    if (moodeHintEl) moodeHintEl.textContent = 'not verified';
    setPillState('apiPill','bad');
    setPillState('webPill','warn');
    setPillState('alexaPill','warn');
    setPillState('moodePill','warn');
  }

  async function run({ refresh = false, scanLimit = null, cacheOnly = false } = {}) {
    const key = ($('key')?.value || '').trim();
    const sample = 100;
    const apiBase = (($('apiBase')?.value || defaultApiBase()).trim()).replace(/\/$/, '');
    const runBtn = $('run');

    if (!key) {
      if (status) status.textContent = 'Library access needs this browser’s stored operator key. Add it in Config, then reload.';
      return;
    }

    if (runBtn) runBtn.disabled = true;
    const refreshBtn = $('refreshScan');
    if (refreshBtn) refreshBtn.disabled = true;
    if (status) status.innerHTML = `<span class="spin" aria-hidden="true"></span>${refresh ? 'Refreshing full scan…' : 'Loading library health snapshot…'}`;
    // Keep existing UI mounted during scan transitions to avoid card flicker/disappearing modules.

    try {
      const limitPart = Number.isFinite(Number(scanLimit)) && Number(scanLimit) > 0
        ? `&scanLimit=${encodeURIComponent(Number(scanLimit))}`
        : '';
      const url = `${apiBase}/config/library-health?sampleLimit=${encodeURIComponent(sample)}${refresh ? '&refresh=1' : ''}${cacheOnly ? '&cacheOnly=1' : ''}${limitPart}`;
      const res = await fetchWithTimeout(url, { headers: { 'x-track-key': key } }, refresh ? 45000 : 12000);

      const raw = await res.text();
      let j = null;
      try { j = raw ? JSON.parse(raw) : null; } catch (_) {}

      if (!res.ok || !j?.ok) {
        const msg = j?.error || `HTTP ${res.status}`;
        throw new Error(msg);
      }

      const s = j.summary || {};
      // Keep layout stable: suppress transient summary cards entirely.
      if (cards) cards.innerHTML = '';

      const sampleMap = j.samples || {};
      let missingRows = sampleMap.missingGenre || [];
      let unratedRows = sampleMap.unrated || [];
      let missingRemaining = Number(s.missingGenre || 0);
      let unratedRemaining = Number(s.unrated || 0);
      let allAlbumsRows = [];

      function buildOperationsHub() {
        const sectionsEl = $('sections');
        if (!sectionsEl || $('libraryOpsHub')) return;

        const defs = [
          { key: 'albums', label: 'Albums', ids: ['allAlbumsModule', 'albumMetaInspector'] },
          { key: 'art', label: 'Artwork', ids: ['mawModule', 'animatedArtCacheCard'] },
          { key: 'genre', label: 'Genres', ids: ['gfModule', 'mgModule', 'genreCountsModule'] },
          { key: 'ratings', label: 'Ratings', ids: ['urModule', 'lowRatedModule', 'ratingsModule'] },
          { key: 'cleanup', label: 'Cleanup', ids: ['mbidModule', 'featCleanupCard'] },
        ];

        const hub = document.createElement('details');
        hub.id = 'libraryOpsHub';
        hub.open = true;
        hub.innerHTML = `
          <summary>Library Operations</summary>
          <div id="libraryOpsTabs" class="row" style="margin:8px 0;gap:8px;flex-wrap:wrap;"></div>
          <div id="libraryOpsPanels"></div>
        `;

        sectionsEl.prepend(hub);
        const tabsWrap = hub.querySelector('#libraryOpsTabs');
        const panelsWrap = hub.querySelector('#libraryOpsPanels');

        const panels = new Map();
        const tabButtons = new Map();

        const activateTab = (key) => {
          tabsWrap?.querySelectorAll('button[data-op-tab]').forEach((b) => {
            b.style.background = 'rgba(255,255,255,.06)';
          });
          const activeBtn = tabButtons.get(String(key || ''));
          if (activeBtn) activeBtn.style.background = 'rgba(125,211,252,.18)';
          panels.forEach((p, k) => {
            p.style.display = (k === key) ? 'block' : 'none';
          });
        };

        defs.forEach((d, idx) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = d.label;
          btn.setAttribute('data-op-tab', d.key);
          btn.style.padding = '6px 10px';
          btn.style.borderRadius = '10px';
          btn.style.border = '1px solid #2a3a58';
          btn.style.background = idx === 0 ? 'rgba(125,211,252,.18)' : 'rgba(255,255,255,.06)';
          btn.style.color = '#e7eefc';
          tabsWrap?.appendChild(btn);
          tabButtons.set(d.key, btn);

          const panel = document.createElement('div');
          panel.setAttribute('data-op-panel', d.key);
          panel.style.display = idx === 0 ? 'block' : 'none';
          panel.style.marginTop = '6px';
          panelsWrap?.appendChild(panel);
          panels.set(d.key, panel);

          d.ids.forEach((id) => {
            const el = $(id);
            if (el) panel.appendChild(el);
          });

          btn.addEventListener('click', () => activateTab(d.key));
        });

        const inspectorJumpBtn = document.createElement('button');
        inspectorJumpBtn.type = 'button';
        inspectorJumpBtn.textContent = 'Album Metadata Inspector';
        inspectorJumpBtn.id = 'albumMetaInspectorJumpBtn';
        inspectorJumpBtn.style.padding = '6px 10px';
        inspectorJumpBtn.style.borderRadius = '10px';
        inspectorJumpBtn.style.border = '1px solid #2a3a58';
        inspectorJumpBtn.style.background = 'rgba(255,255,255,.06)';
        inspectorJumpBtn.style.color = '#e7eefc';
        tabsWrap?.appendChild(inspectorJumpBtn);

        inspectorJumpBtn.addEventListener('click', () => {
          activateTab('albums');
          const inspector = $('albumMetaInspector');
          if (!inspector) return;
          inspector.open = true;
          try {
            inspector.scrollIntoView({ behavior: 'smooth', block: 'start' });
          } catch {
            inspector.scrollIntoView();
          }
        });
      }

      function sortAllAlbumsRows(rows, mode = 'alpha') {
        const list = Array.isArray(rows) ? rows.slice() : [];
        const m = String(mode || 'alpha');

        const splitLabel = (row) => {
          const lab = String(row?.label || '').trim();
          const i = lab.indexOf(' — ');
          if (i > 0) {
            return {
              artist: lab.slice(0, i).trim(),
              album: lab.slice(i + 3).trim(),
            };
          }
          return { artist: '', album: lab };
        };

        const keyArtist = (row) => {
          const own = String(row?.artist || '').trim();
          if (own) return own.toLowerCase();
          return splitLabel(row).artist.toLowerCase();
        };

        const keyAlbum = (row) => {
          const own = String(row?.album || '').trim();
          if (own) return own.toLowerCase();
          return splitLabel(row).album.toLowerCase();
        };

        if (m === 'artistAlbum') {
          list.sort((a, b) => {
            const byArtist = keyArtist(a).localeCompare(keyArtist(b), undefined, { sensitivity: 'base' });
            if (byArtist) return byArtist;
            const byAlbum = keyAlbum(a).localeCompare(keyAlbum(b), undefined, { sensitivity: 'base' });
            if (byAlbum) return byAlbum;
            return String(a?.folder || '').localeCompare(String(b?.folder || ''), undefined, { sensitivity: 'base' });
          });
          return list;
        }
        if (m === 'oldest') {
          list.sort((a, b) => Number(a?.addedTs || 0) - Number(b?.addedTs || 0));
          return list;
        }
        if (m === 'newest') {
          list.sort((a, b) => Number(b?.addedTs || 0) - Number(a?.addedTs || 0));
          return list;
        }
        list.sort((a, b) => {
          const byAlbum = keyAlbum(a).localeCompare(keyAlbum(b), undefined, { sensitivity: 'base' });
          if (byAlbum) return byAlbum;

          const byArtist = keyArtist(a).localeCompare(keyArtist(b), undefined, { sensitivity: 'base' });
          if (byArtist) return byArtist;

          return String(a?.folder || '').localeCompare(String(b?.folder || ''), undefined, { sensitivity: 'base' });
        });
        return list;
      }

      function getAllAlbumsSortMode() {
        const fromUi = String(document.querySelector('input[name="allAlbumsSort"]:checked')?.value || '').trim();
        if (fromUi) return fromUi;
        const fromLs = String(localStorage.getItem(LIBRARY_SORT_STORAGE_KEY) || '').trim();
        return fromLs || 'alpha';
      }

      function renderAllAlbumsList(rows, query = '') {
        const q = String(query || '').trim().toLowerCase();
        const mode = getAllAlbumsSortMode();
        const sorted = sortAllAlbumsRows(rows, mode);
        const list = (Array.isArray(sorted) ? sorted : []).filter((r) => {
          if (!q) return true;
          const blob = `${r.label || ''} ${r.folder || ''}`.toLowerCase();
          return blob.includes(q);
        });

        if (!list.length) return '<div class="muted">No albums match the current filter.</div>';

        return `
          <div class="muted" style="margin-bottom:6px;">Showing ${Number(list.length).toLocaleString()} of ${Number((rows || []).length || 0).toLocaleString()} album(s).</div>
          <div style="max-height:460px;overflow:auto;border:1px solid #2a3a58;border-radius:10px;">
            <table style="width:100%;table-layout:fixed;">
              <colgroup>
                <col style="width:auto;" />
                <col style="width:72px;" />
                <col style="width:200px;" />
              </colgroup>
              <thead><tr><th>Album</th><th>Tracks</th><th>Action</th></tr></thead>
              <tbody>
                ${list.map((r) => `
                  <tr>
                    <td>
                      <div style="display:flex;align-items:center;gap:10px;min-width:0;">
                        ${r.resolvedThumbUrl
                          ? `<img data-thumb-src="${esc(String(r.resolvedThumbUrl || ''))}" alt="" loading="lazy" decoding="async" style="width:40px;height:40px;object-fit:cover;border-radius:6px;border:1px solid #334;background:#0a1222;flex:0 0 auto;" onerror="this.style.visibility='hidden';" />`
                          : `<div style="width:40px;height:40px;border-radius:6px;border:1px solid #334;background:#0a1222;flex:0 0 auto;"></div>`}
                        <div style="min-width:0;">
                          <button type="button" class="albTitleBtn" data-folder="${esc(r.folder || '')}" data-album="${esc(String(r.album || '').trim())}" data-artist="${esc(String(r.artist || '').trim())}" data-art="${esc(String(r.resolvedThumbUrl || '').trim())}" style="display:block;width:100%;padding:0;margin:0;border:0;background:transparent;color:inherit;text-align:left;font:inherit;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer;">${esc(mode === 'alpha' ? `${String(r.album || '').trim() || '(unknown album)'} — ${String(r.artist || '').trim() || 'Unknown Artist'}` : (r.label || r.folder || '(unknown)'))}</button>
                          <div class="muted" style="font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(r.folder || '')}</div>
                        </div>
                      </div>
                    </td>
                    <td>${Number(r.trackCount || 0).toLocaleString()}</td>
                    <td style="white-space:nowrap;vertical-align:middle;">
                      <div style="display:inline-flex;gap:6px;align-items:center;justify-content:flex-start;">
                        <button type="button" class="albInspectBtn" data-folder="${esc(r.folder || '')}" style="padding:4px 8px;">Inspect</button>
                        <button type="button" class="albQueueBtn" data-folder="${esc(r.folder || '')}" title="Add album to queue" style="padding:4px 8px;min-width:28px;">+</button>
                        <button type="button" class="albPlayBtn" data-folder="${esc(r.folder || '')}" title="Play album now" style="padding:4px 8px;min-width:28px;">▶</button>
                      </div>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `;
      }

      function mountAlbumFixersIntoInspector() {
        const inspector = $('albumMetaInspector');
        const anchor = $('albumMetaOut');
        const art = $('aaModule');
        const genre = $('agModule');
        const feat = $('featCleanupCard');
        if (!inspector) return;

        const safeMoveBefore = (node) => {
          if (!node) return;
          if (node.parentElement === inspector) return;
          try {
            if (anchor && anchor.parentElement === inspector) inspector.insertBefore(node, anchor);
            else inspector.appendChild(node);
          } catch {
            try { inspector.appendChild(node); } catch {}
          }
        };

        safeMoveBefore(art);
        safeMoveBefore(genre);
        safeMoveBefore(feat);
      }

      if (sections && !$('mawModule')) {
        sections.innerHTML = `
          <details id="mawModule">
            <summary>Missing artwork albums</summary>
            <div class="row" style="margin:8px 0;">
              <button id="mawSearch">Search for missing art</button>
              <span class="muted" id="mawStatus">Search is on-demand to keep initial load fast.</span>
            </div>
            <div id="mawListHost"></div>
          </details>

          <details id="aaModule">
            <summary>Update album art</summary>
            <div class="row" style="margin:8px 0;align-items:flex-end;">
              <label>Album
                <select id="aaAlbum" style="padding:6px 8px;border-radius:8px;background:#0a1222;color:#eef;border:1px solid #334;min-width:360px;max-width:520px;">
                  <option value="">Select album…</option>
                </select>
              </label>
              <button id="aaLoad">Load art</button>
              <button id="aaFindHq">Find HQ art</button>
              <button id="aaUseHq" type="button">Use suggested art</button>
              <label>New image
                <input id="aaFile" type="file" accept="image/*" />
              </label>
              <label><input type="radio" name="aaMode" value="cover" /> Add cover.jpg</label>
              <label><input type="radio" name="aaMode" value="embed" /> Embed image</label>
              <label><input type="radio" name="aaMode" value="both" checked /> Both</label>
              <button id="aaApply">Apply art</button>
              <span class="muted" id="aaStatus"></span>
            </div>
            <div style="display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap;">
              <img id="aaPreview" alt="Album art preview" style="width:180px;height:180px;object-fit:cover;border:1px solid #334;border-radius:10px;background:#0a1222;" />
              <div class="muted" id="aaMeta">Select an album and click “Load art”.</div>
            </div>
          </details>

          <details id="agModule">
            <summary>Update album genre</summary>
            <div class="row" style="margin:8px 0;align-items:flex-end;">
              <label>Album
                <select id="agAlbum" style="padding:6px 8px;border-radius:8px;background:#0a1222;color:#eef;border:1px solid #334;min-width:360px;max-width:520px;">
                  <option value="">Select album…</option>
                </select>
              </label>
              <label>New genre
                <select id="agGenre" style="padding:6px 8px;border-radius:8px;background:#0a1222;color:#eef;border:1px solid #334;max-width:280px;">
                  <option value="">Select…</option>
                  ${(j.genreOptions || []).map((g) => `<option>${esc(g)}</option>`).join('')}
                </select>
              </label>
              <button id="agApply">Apply genre</button>
              <span class="muted" id="agStatus"></span>
            </div>
            <div class="muted" id="agCurrent">Pick an album to load current genre tags.</div>
          </details>

          <details id="gfModule">
            <summary>Retag folders by genre</summary>
            <div class="row" style="margin:8px 0;">
              <label>Current genre
                <select id="gfSourceGenre" style="padding:6px 8px;border-radius:8px;background:#0a1222;color:#eef;border:1px solid #334;max-width:280px;">
                  <option value="">Select…</option>
                  ${(j.genreOptions || []).map((g) => `<option>${esc(g)}</option>`).join('')}
                </select>
              </label>
              <button id="gfLoad">Load folders</button>
              <label>New genre
                <select id="gfTargetGenre" style="padding:6px 8px;border-radius:8px;background:#0a1222;color:#eef;border:1px solid #334;max-width:280px;">
                  <option value="">Select…</option>
                  ${(j.genreOptions || []).map((g) => `<option>${esc(g)}</option>`).join('')}
                </select>
              </label>
              <button id="gfApply">Apply to checked folders</button>
              <span class="muted" id="gfStatus"></span>
            </div>
            <div id="gfListHost"><div class="muted">Pick a current genre, then click “Load folders”.</div></div>
          </details>

          <details id="urModule" open>
            <summary>Unrated samples (${unratedRows.length})</summary>
            <div class="row" style="margin:8px 0;">
              <label>Assign rating
                <select id="urRating" style="padding:6px 8px;border-radius:8px;background:#0a1222;color:#eef;border:1px solid #334;max-width:160px;">
                  <option value="2" selected>2</option>
                  <option value="3">3</option>
                  <option value="4">4</option>
                  <option value="5">5</option>
                </select>
              </label>
              <button id="urApply">Apply to checked</button>
              <span class="muted" id="urStatus"></span>
            </div>
            <div id="urListHost">${renderFolderSelection('ur', unratedRows)}</div>
          </details>

          <details id="lowRatedModule">
            <summary>Low-rated=1 samples (${(sampleMap.lowRated1 || []).length})</summary>
            ${renderTable(sampleMap.lowRated1 || [])}
          </details>

          <details id="mbidModule">
            <summary>Missing MBID samples (${(sampleMap.missingMbid || []).length})</summary>
            ${renderTable(sampleMap.missingMbid || [])}
          </details>

          <details id="mgModule" open>
            <summary>Missing Genre samples (${missingRows.length})</summary>
            <div class="row" style="margin:8px 0;">
              <label>Assign genre
                <select id="mgGenre" style="padding:6px 8px;border-radius:8px;background:#0a1222;color:#eef;border:1px solid #334;max-width:280px;">
                  <option value="">Select…</option>
                  ${(j.genreOptions || []).map((g) => `<option>${esc(g)}</option>`).join('')}
                </select>
              </label>
              <button id="mgApply">Apply to checked</button>
              <span class="muted" id="mgStatus"></span>
            </div>
            <div id="mgListHost">${renderFolderSelection('mg', missingRows)}</div>
          </details>

          <details id="ratingsModule" open>
            <summary>Ratings distribution</summary>
            ${renderRatingBars(j.ratingCounts || [])}
          </details>

          <details id="genreCountsModule" open>
            <summary>Genre counts (all ${Number((j.genreCounts || []).length || 0).toLocaleString()})</summary>
            ${renderGenreBars(j.genreCounts || [])}
          </details>

          <details id="allAlbumsModule" open>
            <summary>Album inventory (full library)</summary>
            <div class="row" style="margin:8px 0;align-items:flex-end;gap:10px;flex-wrap:wrap;">
              <label>Filter
                <input id="allAlbumsSearch" type="text" placeholder="artist, album, folder" style="min-width:260px;max-width:420px;" />
              </label>
              <div class="row" style="margin:0;gap:10px;align-items:center;">
                <span class="muted">Sort:</span>
                <label class="tiny" style="display:inline-flex;align-items:center;gap:4px;"><input type="radio" name="allAlbumsSort" value="alpha" checked> Album (A→Z)</label>
                <label class="tiny" style="display:inline-flex;align-items:center;gap:4px;"><input type="radio" name="allAlbumsSort" value="artistAlbum"> Artist→Album</label>
                <label class="tiny" style="display:inline-flex;align-items:center;gap:4px;"><input type="radio" name="allAlbumsSort" value="oldest"> Oldest added</label>
                <label class="tiny" style="display:inline-flex;align-items:center;gap:4px;"><input type="radio" name="allAlbumsSort" value="newest"> Newest added</label>
              </div>
              <span class="muted" id="allAlbumsStatus">Loading albums…</span>
              <span class="muted" id="allAlbumsSanity"></span>
            </div>
            <div id="allAlbumsHost"><div class="muted">Loading albums…</div></div>
          </details>
        `;
      }

      mountAlbumFixersIntoInspector();
      bindAlbumInspectorTabs();

      initFolderSelectionHandlers('ur');
      initFolderSelectionHandlers('mg');

      // ---------- Unrated apply ----------
      const urApplyBtn = $('urApply');
      if (urApplyBtn) {
        urApplyBtn.addEventListener('click', async () => {
          const rating = Number(($('urRating')?.value || '2').trim());
          const urStatus = $('urStatus');
          const files = collectSelectedFiles('ur', unratedRows);

          if (!files.length) {
            if (urStatus) urStatus.textContent = 'No folders/tracks checked.';
            return;
          }

          if (urStatus) urStatus.innerHTML = '<span class="spin" aria-hidden="true"></span>Tagging, please wait…';
          try {
            const r = await fetch(`${apiBase}/config/library-health/rating-batch`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-track-key': key },
              body: JSON.stringify({ files, rating }),
            });
            const jj = await r.json();
            if (!r.ok || !jj?.ok) throw new Error(jj?.error || `HTTP ${r.status}`);

            if (urStatus) urStatus.textContent = `Updated ${jj.updated}/${jj.requested} (skipped ${jj.skipped})`;

            const appliedSet = new Set((jj.updatedFiles && jj.updatedFiles.length) ? jj.updatedFiles : files);
            unratedRows = unratedRows.filter((row) => !appliedSet.has(row.file));
            unratedRemaining = Math.max(0, unratedRemaining - Number(jj.updated || 0));
            setCardValue(/Unrated/i, unratedRemaining);

            const details = urApplyBtn.closest('details');
            if (details) {
              const summaryEl = details.querySelector('summary');
              if (summaryEl) summaryEl.textContent = `Unrated samples (${unratedRows.length})`;
              const listHost = details.querySelector('#urListHost');
              if (listHost) {
                listHost.innerHTML = renderFolderSelection('ur', unratedRows);
                initFolderSelectionHandlers('ur');
              }
            }
          } catch (e) {
            if (urStatus) urStatus.textContent = `Error: ${e?.message || e}`;
          }
        });
      }

      // ---------- Missing genre apply ----------
      const mgApplyBtn = $('mgApply');
      if (mgApplyBtn) {
        mgApplyBtn.addEventListener('click', async () => {
          const genre = ($('mgGenre')?.value || '').trim();
          const mgStatus = $('mgStatus');

          if (!genre) {
            if (mgStatus) mgStatus.textContent = 'Pick a genre first.';
            return;
          }

          const files = collectSelectedFiles('mg', missingRows);
          if (!files.length) {
            if (mgStatus) mgStatus.textContent = 'No folders/tracks checked.';
            return;
          }

          if (mgStatus) mgStatus.innerHTML = '<span class="spin" aria-hidden="true"></span>Tagging, please wait…';
          try {
            const r = await fetch(`${apiBase}/config/library-health/genre-batch`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-track-key': key },
              body: JSON.stringify({ files, genre }),
            });
            const jj = await r.json();
            if (!r.ok || !jj?.ok) throw new Error(jj?.error || `HTTP ${r.status}`);

            if (mgStatus) {
              const skipSummary = summarizeSkipDetails(jj.skippedDetails);
              mgStatus.textContent =
                `Updated ${jj.updated}/${jj.requested} (skipped ${jj.skipped})` +
                (skipSummary ? ` · ${skipSummary}` : '');
            }

            const appliedSet = new Set((jj.updatedFiles && jj.updatedFiles.length) ? jj.updatedFiles : files);
            missingRows = missingRows.filter((row) => !appliedSet.has(row.file));
            missingRemaining = Math.max(0, missingRemaining - Number(jj.updated || 0));
            setCardValue(/Missing Genre/i, missingRemaining);

            const details = mgApplyBtn.closest('details');
            if (details) {
              const summaryEl = details.querySelector('summary');
              if (summaryEl) summaryEl.textContent = `Missing Genre samples (${missingRows.length})`;
              const listHost = details.querySelector('#mgListHost');
              if (listHost) {
                listHost.innerHTML = renderFolderSelection('mg', missingRows);
                initFolderSelectionHandlers('mg');
              }
            }
          } catch (e) {
            if (mgStatus) mgStatus.textContent = `Error: ${e?.message || e}`;
          }
        });
      }

      // ---------- Missing artwork table ----------
      function renderMissingArtworkRows(rows) {
        const list = Array.isArray(rows) ? rows : [];
        if (!list.length) return '<div class="muted">No missing artwork albums.</div>';

        const body = list.map((r, i) => `
          <tr>
            <td><button type="button" class="mawPick" data-idx="${i}" style="padding:4px 8px;border-radius:8px;border:1px solid #4b5;background:#17324f;color:#fff;cursor:pointer;">Open</button></td>
            <td>${esc(r.folder)} <span class="muted">(${esc(r.artist || 'Unknown Artist')})</span></td>
            <td>${esc(r.album || '')}</td>
            <td>${Number(r.trackCount || 0).toLocaleString()}</td>
          </tr>
        `).join('');

        return `<table><thead><tr><th></th><th>Folder</th><th>Album</th><th>Tracks</th></tr></thead><tbody>${body}</tbody></table>`;
      }

      // ---------- Album art module ----------
      const aaAlbum = $('aaAlbum');
      const aaLoad = $('aaLoad');
      const aaFindHq = $('aaFindHq');
      const aaUseHq = $('aaUseHq');
      const aaApply = $('aaApply');
      const aaFile = $('aaFile');
      const aaStatus = $('aaStatus');
      const aaPreview = $('aaPreview');
      const aaMeta = $('aaMeta');
      let aaSuggestedBase64 = '';
      let aaSuggestedMime = 'image/jpeg';

      const agAlbum = $('agAlbum');
      const agApply = $('agApply');
      const agGenre = $('agGenre');
      const agCurrent = $('agCurrent');
      const agStatus = $('agStatus');

      function normalizeGenreOptions(rows) {
        return Array.from(new Set((Array.isArray(rows) ? rows : [])
          .map((x) => String(x || '').trim())
          .filter(Boolean)))
          .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
      }

      function hydrateGenreSelect(selectId, genres) {
        const sel = $(selectId);
        if (!sel) return;
        const prev = String(sel.value || '').trim();
        const html = ['<option value="">Select…</option>', ...genres.map((g) => `<option>${esc(g)}</option>`)].join('');
        sel.innerHTML = html;
        if (prev && genres.includes(prev)) sel.value = prev;
      }

      function hydrateAllGenreSelects(genres) {
        hydrateGenreSelect('agGenre', genres);
        hydrateGenreSelect('gfSourceGenre', genres);
        hydrateGenreSelect('gfTargetGenre', genres);
        hydrateGenreSelect('mgGenre', genres);
      }

      async function loadAllLibraryGenres() {
        try {
          const r = await fetch(`${apiBase}/config/library-health/genres`, { headers: { 'x-track-key': key } });
          const jj = await r.json().catch(() => ({}));
          if (!r.ok || !jj?.ok) throw new Error(jj?.error || `HTTP ${r.status}`);
          const list = normalizeGenreOptions(jj.genres);
          if (list.length) hydrateAllGenreSelects(list);
        } catch (_) {
          // Keep UI functional with whatever options were preloaded.
        }
      }

      {
        const preloadedGenres = normalizeGenreOptions([
          ...((j.genreOptions || []).map((g) => String(g || '').trim())),
          ...((j.genreCounts || []).map((r) => String(r?.genre || '').trim())),
        ]);
        hydrateAllGenreSelects(preloadedGenres);
        loadAllLibraryGenres();
      }

      async function preloadAlbumAcrossModules(folder, { preloadMeta = false, preloadArt = false, preloadGenre = false } = {}) {
        const f = String(folder || '').trim();
        if (!f) return;

        const albumPick = $('albumPick');
        if (albumPick) albumPick.value = f;
        if (aaAlbum) aaAlbum.value = f;
        if (agAlbum) agAlbum.value = f;
        setAlbumContext(f);

        const jobs = [];
        if (preloadMeta && typeof loadAlbumMetadata === 'function') jobs.push(loadAlbumMetadata());
        if (preloadArt && typeof loadAlbumArt === 'function') jobs.push(loadAlbumArt(f));
        if (preloadGenre && typeof loadAlbumGenres === 'function') jobs.push(loadAlbumGenres());

        if (jobs.length) {
          await Promise.allSettled(jobs);
        }
      }

      function bindAllAlbumsActions() {
        const host = $('allAlbumsHost');
        if (!host) return;

        const openAlbumCard = async (folder) => {
          const f = String(folder || '').trim();
          if (!f) return;
          const mod = $('albumMetaInspector');
          if (mod) mod.open = true;
          const aaMod = $('aaModule');
          if (aaMod) aaMod.open = true;
          const agMod = $('agModule');
          if (agMod) agMod.open = true;
          const featMod = $('featCleanupCard');
          if (featMod) featMod.open = true;
          const featSel = $('featAlbumPick');
          if (featSel) featSel.value = f;
          setAlbumInspectorTab('overview');
          mod?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          await preloadAlbumAcrossModules(f, { preloadMeta: true, preloadArt: true, preloadGenre: true });
        };

        host.querySelectorAll('.albInspectBtn').forEach((btn) => {
          btn.addEventListener('click', async () => {
            await openAlbumCard(btn.getAttribute('data-folder') || '');
          });
        });

        host.querySelectorAll('.albTitleBtn').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const album = String(btn.getAttribute('data-album') || '').trim();
            const artist = String(btn.getAttribute('data-artist') || '').trim();
            const art = String(btn.getAttribute('data-art') || '').trim();

            // Open the existing live-queue album modal card in app shell.
            try {
              const payload = { album, artist, art };
              const ev = new CustomEvent('openclaw:hero-open-album-modal', { detail: payload });
              if (window.top && window.top !== window) {
                window.top.dispatchEvent(ev);
              } else {
                window.dispatchEvent(ev);
              }
              const st = $('allAlbumsStatus');
              if (st) st.textContent = `Opened album card: ${album || '(unknown album)'}`;
            } catch (e) {
              const st = $('allAlbumsStatus');
              if (st) st.textContent = `Album card open failed: ${e?.message || e}`;
            }
          });
        });

        host.querySelectorAll('.albQueueBtn').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const folder = String(btn.getAttribute('data-folder') || '').trim();
            if (!folder) return;
            const prev = btn.textContent;
            btn.disabled = true;
            try {
              const r = await fetch(`${apiBase}/mpd/add-album-folder`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ folder }),
              });
              const jj = await r.json().catch(() => ({}));
              if (!r.ok || !jj?.ok) throw new Error(jj?.error || `HTTP ${r.status}`);
              btn.textContent = '✓';
              const st = $('allAlbumsStatus');
              if (st) st.textContent = `Queued album: ${folder}`;
              setTimeout(() => { btn.textContent = prev || '+'; }, 1200);
            } catch (e) {
              const st = $('allAlbumsStatus');
              if (st) st.textContent = `Queue failed: ${e?.message || e}`;
            } finally {
              btn.disabled = false;
            }
          });
        });

        host.querySelectorAll('.albPlayBtn').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const folder = String(btn.getAttribute('data-folder') || '').trim();
            if (!folder) return;
            btn.disabled = true;
            try {
              const r = await fetch(`${apiBase}/mpd/play-album-folder`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ folder }),
              });
              const jj = await r.json().catch(() => ({}));
              if (!r.ok || !jj?.ok) throw new Error(jj?.error || `HTTP ${r.status}`);
              const st = $('allAlbumsStatus');
              if (st) st.textContent = `Playing album: ${folder}`;
            } catch (e) {
              const st = $('allAlbumsStatus');
              if (st) st.textContent = `Play failed: ${e?.message || e}`;
            } finally {
              btn.disabled = false;
            }
          });
        });


      }

      function initAlbumThumbLazyLoad() {
        const host = $('allAlbumsHost');
        if (!host) return;
        const imgs = Array.from(host.querySelectorAll('img[data-thumb-src]'));
        if (!imgs.length) return;

        const loadImg = (img) => {
          const src = String(img?.getAttribute('data-thumb-src') || '').trim();
          if (!src || img.getAttribute('src')) return;
          img.setAttribute('src', src);
        };

        if (!('IntersectionObserver' in window)) {
          imgs.forEach(loadImg);
          return;
        }

        const scrollRoot = host.querySelector('div[style*="overflow:auto"]') || null;
        const io = new IntersectionObserver((entries, obs) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            const img = entry.target;
            loadImg(img);
            obs.unobserve(img);
          });
        }, { root: scrollRoot, rootMargin: '220px 0px 220px 0px' });

        imgs.forEach((img) => io.observe(img));
      }

      function refreshAllAlbumsList() {
        const host = $('allAlbumsHost');
        const q = $('allAlbumsSearch')?.value || '';
        if (!host) return;
        host.innerHTML = renderAllAlbumsList(allAlbumsRows, q);
        initAlbumThumbLazyLoad();
        bindAllAlbumsActions();

        // Sanity check: show active mode + first 3 computed sort keys.
        const sanity = $('allAlbumsSanity');
        if (sanity) {
          try {
            const mode = getAllAlbumsSortMode();
            const sorted = sortAllAlbumsRows(allAlbumsRows, mode).slice(0, 3);
            const splitLabel = (row) => {
              const lab = String(row?.label || '').trim();
              const i = lab.indexOf(' — ');
              return i > 0
                ? { artist: lab.slice(0, i).trim(), album: lab.slice(i + 3).trim() }
                : { artist: '', album: lab };
            };
            const keyArtist = (row) => String(row?.artist || '').trim() || splitLabel(row).artist;
            const keyAlbum = (row) => String(row?.album || '').trim() || splitLabel(row).album;
            const sample = sorted.map((r) => {
              const a = keyArtist(r);
              const b = keyAlbum(r);
              return mode === 'artistAlbum' ? `${a} → ${b}` : `${b} ← ${a}`;
            }).join(' | ');
            sanity.textContent = `Sanity: ${mode} :: ${sample || '(no rows)'}`;
          } catch (e) {
            sanity.textContent = `Sanity error: ${e?.message || e}`;
          }
        }
      }

      async function loadAlbumOptions() {
        const allAlbumsStatus = $('allAlbumsStatus');
        try {
          const r = await fetch(`${apiBase}/config/library-health/albums`, { headers: { 'x-track-key': key } });
          const jj = await r.json();
          if (!r.ok || !jj?.ok) throw new Error(jj?.error || `HTTP ${r.status}`);

          const rows = Array.isArray(jj.albums) ? jj.albums : [];
          const resolvedRows = rows.map((r) => {
            const t = String(r?.thumbUrl || '').trim();
            const resolvedThumbUrl = t
              ? (/^https?:\/\//i.test(t) ? t : `${apiBase}${t.startsWith('/') ? '' : '/'}${t}`)
              : '';
            return { ...r, resolvedThumbUrl };
          });
          allAlbumsRows = resolvedRows;

          // IMPORTANT:
          // - option value MUST be the folder path, because downstream uses ?folder=...
          // - option label can include (trackCount) for display only
          const opts =
            `<option value="">Select album…</option>` +
            rows.map((a) => {
              const folder = String(a.folder || a.id || '').trim();
              const label = String(a.label || folder || '').trim();
              const n = Number(a.trackCount || 0).toLocaleString();
              return `<option value="${esc(folder)}">${esc(label)} (${n})</option>`;
            }).join('');

          if (aaAlbum) aaAlbum.innerHTML = opts;
          if (agAlbum) agAlbum.innerHTML = opts;
          refreshAllAlbumsList();
          if (allAlbumsStatus) allAlbumsStatus.textContent = `${Number(rows.length).toLocaleString()} albums loaded.`;
        } catch (e) {
          if (aaStatus) aaStatus.textContent = `Albums error: ${e?.message || e}`;
          if (allAlbumsStatus) allAlbumsStatus.textContent = `Album list error: ${e?.message || e}`;
        }
      }

      async function loadAlbumArt(folder) {
        const f = String(folder || '').trim();


        if (!f) {
          if (aaStatus) aaStatus.textContent = 'Pick an album first.';
          return;
        }

        if (aaPreview) aaPreview.removeAttribute('src');
        if (aaFile) aaFile.value = '';
        if (aaMeta) aaMeta.textContent = 'Loading selected album artwork…';
        if (aaStatus) aaStatus.innerHTML = '<span class="spin" aria-hidden="true"></span>Loading art…';

        const url = `${apiBase}/config/library-health/album-art?folder=${encodeURIComponent(f)}`;

        try {
          const r = await fetch(url, { headers: { 'x-track-key': key } });

          const raw = await r.text();

          let jj = null;
          try {
            jj = raw ? JSON.parse(raw) : null;
          } catch (e) {
            console.error('aa JSON parse failed:', e);
            throw new Error(`album-art returned non-JSON (HTTP ${r.status})`);
          }

          if (!r.ok || !jj?.ok) throw new Error(jj?.error || `HTTP ${r.status}`);

          if (jj.hasCover && jj.dataBase64) {
            if (aaPreview) aaPreview.src = `data:${jj.mimeType || 'image/jpeg'};base64,${jj.dataBase64}`;
            if (aaMeta) aaMeta.textContent = `Loaded cover.jpg for ${f}`;
          } else {
            if (aaPreview) aaPreview.removeAttribute('src');
            if (aaMeta) aaMeta.textContent = `No cover.jpg found for ${f}`;
          }

          if (aaStatus) aaStatus.textContent = 'Ready.';
        } catch (e) {
          if (aaStatus) aaStatus.textContent = `Error: ${e?.message || e}`;
        }
      }

      if (aaLoad) {
        aaLoad.addEventListener('click', async () => {
          await loadAlbumArt(aaAlbum?.value || '');
        });
      }

      if (aaAlbum) {
        aaAlbum.addEventListener('change', () => {
          setAlbumContext(aaAlbum?.value || '');
          aaSuggestedBase64 = '';
          if (aaPreview) aaPreview.removeAttribute('src');
          if (aaFile) aaFile.value = '';
          if (aaMeta) aaMeta.textContent = 'Album changed. Click “Load art” or “Find HQ art”.';
        });
      }

      if (aaFindHq) {
        aaFindHq.addEventListener('click', async () => {
          const folder = String(aaAlbum?.value || '').trim();
          if (!folder) { if (aaStatus) aaStatus.textContent = 'Pick an album first.'; return; }
          aaSuggestedBase64 = '';
          if (aaStatus) aaStatus.innerHTML = '<span class="spin" aria-hidden="true"></span>Searching for HQ artwork…';
          try {
            const r = await fetch(`${apiBase}/config/library-health/album-art-search?folder=${encodeURIComponent(folder)}`, {
              headers: { 'x-track-key': key },
            });
            const jj = await r.json().catch(() => ({}));
            if (!r.ok || !jj?.ok) throw new Error(jj?.error || `HTTP ${r.status}`);
            const cand = Array.isArray(jj.candidates) ? jj.candidates[0] : null;
            if (!cand?.hiResUrl) throw new Error('No HQ candidate found for this album');

            const f = await fetch(`${apiBase}/config/library-health/album-art-fetch?url=${encodeURIComponent(cand.hiResUrl)}`, {
              headers: { 'x-track-key': key },
            });
            const fj = await f.json().catch(() => ({}));
            if (!f.ok || !fj?.ok || !fj?.dataBase64) throw new Error(fj?.error || `HTTP ${f.status}`);

            aaSuggestedBase64 = String(fj.dataBase64 || '');
            aaSuggestedMime = String(fj.mimeType || 'image/jpeg');
            if (aaPreview) aaPreview.src = `data:${aaSuggestedMime};base64,${aaSuggestedBase64}`;
            if (aaMeta) aaMeta.textContent = `Suggested HQ art: ${cand.artistName || ''} — ${cand.albumName || ''}`;
            if (aaStatus) aaStatus.textContent = 'HQ suggestion ready. Click “Use suggested art” to apply.';
          } catch (e) {
            if (aaStatus) aaStatus.textContent = `HQ search error: ${e?.message || e}`;
          }
        });
      }

      if (aaUseHq) {
        aaUseHq.addEventListener('click', async () => {
          const folder = String(aaAlbum?.value || '').trim();
          if (!folder) { if (aaStatus) aaStatus.textContent = 'Pick an album first.'; return; }
          if (!aaSuggestedBase64) { if (aaStatus) aaStatus.textContent = 'No suggested HQ art loaded yet.'; return; }
          if (aaStatus) aaStatus.innerHTML = '<span class="spin" aria-hidden="true"></span>Applying suggested HQ art…';
          try {
            const modeEl = document.querySelector('input[name="aaMode"]:checked');
            const mode = String(modeEl?.value || 'both');
            const r = await fetch(`${apiBase}/config/library-health/album-art`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-track-key': key },
              body: JSON.stringify({ folder, imageBase64: aaSuggestedBase64, mode }),
            });
            const jj = await r.json().catch(() => ({}));
            if (!r.ok || !jj?.ok) throw new Error(jj?.error || `HTTP ${r.status}`);
            if (aaStatus) aaStatus.textContent = 'Suggested HQ art applied.';
            if (aaMeta) {
              const coverState = jj.coverCreated ? 'created' : (jj.coverUpdated ? 'updated' : 'unchanged');
              aaMeta.textContent = `${folder} · mode: ${jj.mode || 'both'} · updated tracks: ${jj.updatedTracks}/${jj.totalFiles} · cover.jpg ${coverState}`;
            }
          } catch (e) {
            if (aaStatus) aaStatus.textContent = `Error: ${e?.message || e}`;
          }
        });
      }

      if (aaApply) {
        aaApply.addEventListener('click', async () => {
          const folder = String(aaAlbum?.value || '').trim();
          const file = aaFile?.files?.[0];

          if (!folder) { if (aaStatus) aaStatus.textContent = 'Pick an album first.'; return; }

          const toBase64 = async (f) => {
            const ab = await f.arrayBuffer();
            const bytes = new Uint8Array(ab);
            let binary = '';
            const chunk = 0x8000;
            for (let i = 0; i < bytes.length; i += chunk) {
              binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
            }
            return btoa(binary);
          };

          if (aaStatus) aaStatus.innerHTML = '<span class="spin" aria-hidden="true"></span>Updating album art…';

          try {
            let b64 = '';
            if (file) b64 = await toBase64(file);
            else if (aaSuggestedBase64) b64 = aaSuggestedBase64;
            if (!b64) { if (aaStatus) aaStatus.textContent = 'Choose an image file or click “Find HQ art” first.'; return; }

            const modeEl = document.querySelector('input[name="aaMode"]:checked');
            const mode = String(modeEl?.value || 'both');

            const r = await fetch(`${apiBase}/config/library-health/album-art`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-track-key': key },
              body: JSON.stringify({ folder, imageBase64: b64, mode }),
            });

            const raw = await r.text();
            let jj = null;
            try { jj = raw ? JSON.parse(raw) : null; } catch (_) {}

            if (!r.ok || !jj?.ok) {
              if (r.status === 413) throw new Error('Image is too large to upload (HTTP 413). Try a smaller JPEG.');
              throw new Error(jj?.error || `HTTP ${r.status}`);
            }

            if (aaPreview) {
              if (file) aaPreview.src = URL.createObjectURL(file);
              else if (aaSuggestedBase64) aaPreview.src = `data:${aaSuggestedMime || 'image/jpeg'};base64,${aaSuggestedBase64}`;
            }
            if (aaMeta) {
              const coverState = jj.coverCreated ? 'created' : (jj.coverUpdated ? 'updated' : 'unchanged');
              aaMeta.textContent =
                `${folder} · mode: ${jj.mode || 'both'} · ` +
                `updated tracks: ${jj.updatedTracks}/${jj.totalFiles} · cover.jpg ${coverState}`;
            }

            if (aaStatus) aaStatus.textContent = 'Album art updated.';
          } catch (e) {
            if (aaStatus) aaStatus.textContent = `Error: ${e?.message || e}`;
          }
        });
      }

      // ---------- Album genre module ----------
      async function loadAlbumGenres() {
        const folder = String(agAlbum?.value || '').trim();
        if (!folder) { if (agStatus) agStatus.textContent = 'Pick an album first.'; return; }

        if (agStatus) agStatus.innerHTML = '<span class="spin" aria-hidden="true"></span>Loading genres…';
        try {
          const r = await fetch(
            `${apiBase}/config/library-health/album-genre?folder=${encodeURIComponent(folder)}`,
            { headers: { 'x-track-key': key } }
          );
          const jj = await r.json();
          if (!r.ok || !jj?.ok) throw new Error(jj?.error || `HTTP ${r.status}`);

          if (agCurrent) {
            agCurrent.textContent =
              `Current genre tags: ${(jj.genres || []).length ? jj.genres.join(', ') : '(none)'}`;
          }
          if (agStatus) agStatus.textContent = `Loaded ${Number(jj.trackCount || 0).toLocaleString()} tracks.`;
        } catch (e) {
          if (agStatus) agStatus.textContent = `Error: ${e?.message || e}`;
        }
      }

      if (agAlbum) agAlbum.addEventListener('change', () => {
        setAlbumContext(agAlbum?.value || '');
        loadAlbumGenres();
      });

      if (agApply) {
        agApply.addEventListener('click', async () => {
          const folder = String(agAlbum?.value || '').trim();
          const genre = String(agGenre?.value || '').trim();

          if (!folder) { if (agStatus) agStatus.textContent = 'Pick an album first.'; return; }
          if (!genre) { if (agStatus) agStatus.textContent = 'Pick a genre first.'; return; }

          if (agStatus) agStatus.innerHTML = '<span class="spin" aria-hidden="true"></span>Updating album genre…';
          try {
            const r = await fetch(`${apiBase}/config/library-health/album-genre`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-track-key': key },
              body: JSON.stringify({ folder, genre }),
            });
            const jj = await r.json();
            if (!r.ok || !jj?.ok) throw new Error(jj?.error || `HTTP ${r.status}`);

            if (agStatus) agStatus.textContent = `Updated ${jj.updated}/${jj.requested} (skipped ${jj.skipped})`;
            if (agCurrent) agCurrent.textContent = `Current genre tags: ${genre}`;
          } catch (e) {
            if (agStatus) agStatus.textContent = `Error: ${e?.message || e}`;
          }
        });
      }

      // ---------- Missing artwork module ----------
      let missingArtworkAlbums = [];
      const mawStatus = $('mawStatus');
      const mawListHost = $('mawListHost');

      async function loadMissingArtwork() {
        if (mawStatus) mawStatus.innerHTML = '<span class="spin" aria-hidden="true"></span>Full library scan for missing artwork…';
        try {
          const r = await fetch(`${apiBase}/config/library-health/missing-artwork`, { headers: { 'x-track-key': key } });
          const jj = await r.json();
          if (!r.ok || !jj?.ok) throw new Error(jj?.error || `HTTP ${r.status}`);

          missingArtworkAlbums = Array.isArray(jj.albums) ? jj.albums : [];
          if (mawListHost) mawListHost.innerHTML = renderMissingArtworkRows(missingArtworkAlbums);
          if (mawStatus) mawStatus.textContent = `Loaded ${Number(jj.totalMissing || missingArtworkAlbums.length).toLocaleString()} albums missing artwork.`;

          document.querySelectorAll('.mawPick').forEach((btn) => {
            btn.addEventListener('click', async () => {
              const idx = Number(btn.getAttribute('data-idx'));
              const row = missingArtworkAlbums[idx];
              if (!row) return;

              await preloadAlbumAcrossModules(row.folder);

              const aaModule = $('aaModule');
              if (aaModule) aaModule.open = true;
              aaModule?.scrollIntoView({ behavior: 'smooth', block: 'start' });

              await loadAlbumArt(row.folder);
            });
          });
        } catch (e) {
          if (mawStatus) mawStatus.textContent = `Error: ${e?.message || e}`;
        }
      }

      await loadAlbumOptions();

      {
        const savedSort = String(localStorage.getItem(LIBRARY_SORT_STORAGE_KEY) || 'alpha').trim() || 'alpha';
        const savedEl = document.querySelector(`input[name="allAlbumsSort"][value="${savedSort}"]`)
          || document.querySelector('input[name="allAlbumsSort"][value="alpha"]');
        if (savedEl) savedEl.checked = true;
        refreshAllAlbumsList();
      }

      $('allAlbumsSearch')?.addEventListener('input', () => {
        refreshAllAlbumsList();
      });
      document.querySelectorAll('input[name="allAlbumsSort"]').forEach((el) => {
        el.addEventListener('change', () => {
          const mode = String(document.querySelector('input[name="allAlbumsSort"]:checked')?.value || 'alpha');
          localStorage.setItem(LIBRARY_SORT_STORAGE_KEY, mode);
          refreshAllAlbumsList();
        });
      });

      const mawSearchBtn = $('mawSearch');
      if (mawSearchBtn) {
        mawSearchBtn.addEventListener('click', async () => {
          const ok = window.confirm(
            'Note: A thorough search will be performed for all tracks; this could take several minutes.\n\n' +
            'Click OK to continue, or Cancel to stop.'
          );
          if (!ok) return;

          const mod = $('mawModule');
          if (mod) mod.open = true;

          await loadMissingArtwork();
        });
      }

      // ---------- Retag folders by genre ----------
      let gfFolders = [];
      const gfLoadBtn = $('gfLoad');
      const gfApplyBtn = $('gfApply');
      const gfStatus = $('gfStatus');
      const gfListHost = $('gfListHost');

      function bindGenreFolderChecks() {
        const all = $('gfAll');
        if (all) {
          all.addEventListener('change', () => {
            document.querySelectorAll('.gfFolderChk').forEach((el) => { el.checked = all.checked; });
          });
        }
      }

      async function loadGenreFolders(sourceGenre) {
        const genre = String(sourceGenre || '').trim();
        if (!genre) { if (gfStatus) gfStatus.textContent = 'Pick a current genre first.'; return; }

        if (gfStatus) gfStatus.innerHTML = '<span class="spin" aria-hidden="true"></span>Loading folders…';
        try {
          const r = await fetch(
            `${apiBase}/config/library-health/genre-folders?genre=${encodeURIComponent(genre)}`,
            { headers: { 'x-track-key': key } }
          );
          const jj = await r.json();
          if (!r.ok || !jj?.ok) throw new Error(jj?.error || `HTTP ${r.status}`);

          gfFolders = Array.isArray(jj.folders) ? jj.folders : [];
          if (gfListHost) gfListHost.innerHTML = renderGenreFolderPicker(gfFolders);
          bindGenreFolderChecks();

          if (gfStatus) gfStatus.textContent = `Loaded ${Number(jj.folderCount || gfFolders.length).toLocaleString()} folders.`;
        } catch (e) {
          if (gfStatus) gfStatus.textContent = `Error: ${e?.message || e}`;
        }
      }

      if (gfLoadBtn) {
        gfLoadBtn.addEventListener('click', async () => {
          const sourceGenre = ($('gfSourceGenre')?.value || '').trim();
          await loadGenreFolders(sourceGenre);
        });
      }

      document.querySelectorAll('.gfQuickGenre').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const genre = String(btn.getAttribute('data-genre') || '').trim();
          const sourceSel = $('gfSourceGenre');
          if (sourceSel) sourceSel.value = genre;

          const mod = $('gfModule');
          if (mod) mod.open = true;
          mod?.scrollIntoView({ behavior: 'smooth', block: 'start' });

          await loadGenreFolders(genre);
        });
      });

      if (gfApplyBtn) {
        gfApplyBtn.addEventListener('click', async () => {
          const targetGenre = ($('gfTargetGenre')?.value || '').trim();
          if (!targetGenre) { if (gfStatus) gfStatus.textContent = 'Pick a new genre first.'; return; }

          const selectedIdx = Array.from(document.querySelectorAll('.gfFolderChk:checked'))
            .map((el) => Number(el.getAttribute('data-idx')))
            .filter((n) => Number.isFinite(n));

          if (!selectedIdx.length) { if (gfStatus) gfStatus.textContent = 'No folders checked.'; return; }

          const fileSet = new Set();
          selectedIdx.forEach((idx) => {
            const row = gfFolders[idx];
            if (!row || !Array.isArray(row.files)) return;
            row.files.forEach((f) => { if (f) fileSet.add(f); });
          });

          const files = Array.from(fileSet);
          if (!files.length) { if (gfStatus) gfStatus.textContent = 'No track files found for selected folders.'; return; }

          if (gfStatus) gfStatus.innerHTML = '<span class="spin" aria-hidden="true"></span>Tagging, please wait…';
          try {
            const r = await fetch(`${apiBase}/config/library-health/genre-batch`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-track-key': key },
              body: JSON.stringify({ files, genre: targetGenre }),
            });
            const jj = await r.json();
            if (!r.ok || !jj?.ok) throw new Error(jj?.error || `HTTP ${r.status}`);

            const updatedSet = new Set(Array.isArray(jj.updatedFiles) ? jj.updatedFiles : []);
            const selectedSet = new Set(selectedIdx);

            let removedCount = 0;
            gfFolders = gfFolders.filter((row, i) => {
              if (!selectedSet.has(i)) return true;
              const filesInFolder = Array.isArray(row?.files) ? row.files : [];
              const allUpdated = filesInFolder.length > 0 && filesInFolder.every((f) => updatedSet.has(f));
              if (allUpdated) { removedCount += 1; return false; }
              return true;
            });

            if (gfListHost) gfListHost.innerHTML = renderGenreFolderPicker(gfFolders);
            bindGenreFolderChecks();

            if (gfStatus) {
              const base = `Updated ${jj.updated}/${jj.requested} (skipped ${jj.skipped}).`;
              const skipSummary = summarizeSkipDetails(jj.skippedDetails);

              if (Number(jj.updated || 0) <= 0) {
                gfStatus.textContent =
                  `${base} No tracks were changed — folder(s) kept in view.` +
                  (skipSummary ? ` Skip reasons: ${skipSummary}.` : '');
              } else {
                gfStatus.textContent =
                  `${base} Removed ${removedCount} fully-updated folders from view.` +
                  (skipSummary ? ` Skip reasons: ${skipSummary}.` : '');
              }
            }
          } catch (e) {
            if (gfStatus) gfStatus.textContent = `Error: ${e?.message || e}`;
          }
        });
      }

      // Keep one stable layout model; do not re-parent modules into Library Operations hub at runtime.
      // buildOperationsHub();

      if (status) {
        const cacheNote = j?.cache?.hit
          ? ` · cache ${Math.round(Number(j.cache.ageMs || 0) / 1000)}s old`
          : '';
        const pendingNote = j?.pending ? ' · refresh running in background' : '';
        if (j?.cacheOnly) {
          status.textContent = `Loaded controls in manual mode${cacheNote}${pendingNote}. Click Run or Refresh full scan to populate metrics.`;
        } else {
          status.textContent =
            `Done in ${j.elapsedMs} ms · scanned ${j.scannedTracks || s.totalTracks || 0} tracks · ${j.generatedAt}${cacheNote}${pendingNote}`;
        }
      }
      requestAnimationFrame(() => {
        window.dispatchEvent(new Event('resize'));
      });
    } catch (e) {
      if (e?.code === 'ETIMEDOUT') {
        if (status) status.innerHTML = '<span class="spin" aria-hidden="true"></span>First library scan is running in the background…';
        try {
          await startLibraryHealthRefreshJob(apiBase, key, sample);
        } catch {}
        startLibraryScanWatch(apiBase, key);
      } else if (status) {
        status.textContent = `Error: ${e?.message || e}`;
      }
    } finally {
      const runBtn2 = $('run');
      if (runBtn2) runBtn2.disabled = false;
      const refreshBtn2 = $('refreshScan');
      if (refreshBtn2) refreshBtn2.disabled = false;
    }
  }

  async function refreshFullScan() {
    const key = ($('key')?.value || '').trim();
    const apiBase = (($('apiBase')?.value || defaultApiBase()).trim()).replace(/\/$/, '');
    if (status) status.innerHTML = '<span class="spin" aria-hidden="true"></span>Starting full refresh in background…';
    try {
      const r = await fetch(`${apiBase}/config/library-health/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-track-key': key },
        body: JSON.stringify({ sampleLimit: 100 }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      await run();
    } catch (e) {
      if (status) status.textContent = `Refresh start failed: ${e?.message || e}`;
    }
  }

  function setAlbumMetaStatus(msg, busy = false) {
    const st = $('albumMetaStatus');
    if (!st) return;
    st.innerHTML = busy ? `<span class="spin"></span>${esc(msg)}` : esc(msg);
  }

  let albumMetaTracks = [];

  function setAlbumMetaBusy(busy = false) {
    const ids = ['albumPick', 'inspectAlbumBtn', 'suggestPerformersBtn', 'applyPerformersBtn', 'albumTagKey', 'albumTagValue', 'albumTagFillAllBtn', 'albumTagApplyBtn', 'albumTagClearEmpty'];
    ids.forEach((id) => {
      const el = $(id);
      if (el) el.disabled = !!busy;
    });
  }

  function setAlbumTagStatus(msg) {
    const el = $('albumTagStatus');
    if (el) el.textContent = String(msg || '');
  }

  function setAlbumInspectorTab(tab = 'overview') {
    const t = String(tab || 'overview').trim().toLowerCase();
    const overview = $('albumInspectorOverviewPane');
    const art = $('aaModule');
    const genre = $('agModule');
    const cleanup = $('featCleanupCard');

    if (overview) overview.style.display = (t === 'overview') ? '' : 'none';
    if (art) art.style.display = (t === 'art') ? '' : 'none';
    if (genre) genre.style.display = (t === 'genre') ? '' : 'none';
    if (cleanup) cleanup.style.display = (t === 'cleanup') ? '' : 'none';

    document.querySelectorAll('#albumInspectorTabs [data-inspector-tab]').forEach((btn) => {
      const on = String(btn.getAttribute('data-inspector-tab') || '').toLowerCase() === t;
      btn.style.opacity = on ? '1' : '.72';
      btn.style.outline = on ? '1px solid #7dd3fc' : 'none';
    });
  }

  function bindAlbumInspectorTabs() {
    const tabs = document.querySelectorAll('#albumInspectorTabs [data-inspector-tab]');
    if (!tabs.length) return;
    tabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        setAlbumInspectorTab(btn.getAttribute('data-inspector-tab') || 'overview');
      });
    });
    setAlbumInspectorTab('overview');
  }

  function setFeatBusy(busy = false) {
    const ids = ['featAlbumPick', 'featScanBtn', 'featApplyBtn'];
    ids.forEach((id) => {
      const el = $(id);
      if (el) el.disabled = !!busy;
    });
  }

  function setFeatStatus(msg, busy = false) {
    const st = $('featStatus');
    if (!st) return;
    st.innerHTML = busy ? `<span class="spin"></span>${esc(msg)}` : esc(msg);
  }

  async function loadAlbumOptions(){
  const apiBase = (($('apiBase')?.value || defaultApiBase()).trim()).replace(/\/$/, '');
  const key = ($('key')?.value || '').trim();
  const sel = $('albumPick');
  const featSel = $('featAlbumPick');
  if (!sel && !featSel) return;
  setAlbumMetaBusy(true);
  setFeatBusy(true);
  if (sel) sel.innerHTML = '<option>Loading albums…</option>';
  if (featSel) featSel.innerHTML = '<option>Loading albums…</option>';
  setAlbumMetaStatus('Loading albums…', true);
  setFeatStatus('Loading albums…', true);
  try {
    const r = await fetch(`${apiBase}/config/library-health/albums`, { headers: { 'x-track-key': key } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
    const albums = Array.isArray(j.albums) ? j.albums : [];
    const html = albums.length
      ? albums.map((a) => `<option value="${esc(a.folder)}">${esc(a.label)} (${Number(a.trackCount||0)})</option>`).join('')
      : '<option value="">(no albums found)</option>';
    if (sel) sel.innerHTML = html;
    if (featSel) featSel.innerHTML = html;
    setAlbumContext((sel?.value || featSel?.value || ''));
    setAlbumMetaStatus(albums.length ? `${albums.length} album(s)` : 'No albums.');
    setFeatStatus(albums.length ? `${albums.length} album(s)` : 'No albums.');
  } catch (e) {
    if (sel) sel.innerHTML = '<option value="">(failed to load albums)</option>';
    if (featSel) featSel.innerHTML = '<option value="">(failed to load albums)</option>';
    setAlbumContext('');
    setAlbumMetaStatus(`Album load failed: ${e?.message || e}`);
    setFeatStatus(`Album load failed: ${e?.message || e}`);
  } finally {
    setAlbumMetaBusy(false);
    setFeatBusy(false);
  }
}

async function loadAlbumMetadata(){
  const apiBase = (($('apiBase')?.value || defaultApiBase()).trim()).replace(/\/$/, '');
  const key = ($('key')?.value || '').trim();
  const folder = String($('albumPick')?.value || '').trim();
  const out = $('albumMetaOut');
  if (!folder || !out) return;
  setAlbumMetaBusy(true);
  setAlbumMetaStatus('Loading metadata…', true);
  try {
    const r = await fetch(`${apiBase}/config/library-health/album-tracks?folder=${encodeURIComponent(folder)}`, { headers: { 'x-track-key': key } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
    const rows = Array.isArray(j.tracks) ? j.tracks : [];
    albumMetaTracks = rows.slice();
    const perfSet = new Set();
    rows.forEach((x) => {
      const arr = Array.isArray(x.performerCurrent) ? x.performerCurrent : [];
      arr.forEach((p) => { if (p) perfSet.add(String(p)); });
    });
    const inp = $('performersInput');
    if (inp) inp.value = Array.from(perfSet).join('\n');

    out.innerHTML = rows.length ? `
      <table>
        <thead><tr><th>#</th><th>Title</th><th>Artist</th><th>Album</th><th>Date</th><th>Genre</th><th>Rating</th><th>File</th><th>Override value</th><th>Full tags</th></tr></thead>
        <tbody>${rows.map((x)=>`<tr><td>${esc(x.track||'')}</td><td>${esc(x.title||'')}</td><td>${esc(x.artist||'')}</td><td>${esc(x.album||'')}</td><td>${esc(x.date||'')}</td><td>${esc(x.genre||'')}</td><td><select class="albumTrackRating" data-file="${esc(x.file||'')}" data-prev-rating="${Number(x.rating||0)}" style="min-width:64px;"><option value="0" ${Number(x.rating||0)===0?'selected':''}>0</option><option value="1" ${Number(x.rating||0)===1?'selected':''}>1</option><option value="2" ${Number(x.rating||0)===2?'selected':''}>2</option><option value="3" ${Number(x.rating||0)===3?'selected':''}>3</option><option value="4" ${Number(x.rating||0)===4?'selected':''}>4</option><option value="5" ${Number(x.rating||0)===5?'selected':''}>5</option></select></td><td>${esc(x.file||'')}</td><td><input type="text" class="albumTagOverride" data-file="${esc(x.file||'')}" placeholder="Optional per-track override"></td><td>${x.metaflac ? `<details><summary>show tags</summary><pre style="white-space:pre-wrap;max-width:560px;max-height:260px;overflow:auto;">${esc(x.metaflac)}</pre></details>` : (x.metadataReadError ? `<span class="muted">(tag read failed: ${esc(x.metadataReadError)})</span>` : (/\.flac$/i.test(String(x.file||'')) ? '<span class="muted">(no tags)</span>' : '<span class="muted">(not FLAC)</span>'))}</td></tr>`).join('')}</tbody>
      </table>
    ` : '<div class="muted">No tracks in this album folder.</div>';
    setAlbumTagStatus('');
    setAlbumMetaStatus(`${rows.length} track(s)`);
  } catch (e) {
    out.innerHTML = '';
    setAlbumMetaStatus(`Metadata load failed: ${e?.message || e}`);
  } finally {
    setAlbumMetaBusy(false);
  }
}

async function updateAlbumTrackRating(file, rating){
  const apiBase = (($('apiBase')?.value || defaultApiBase()).trim()).replace(/\/$/, '');
  const key = ($('key')?.value || '').trim();
  const f = String(file || '').trim();
  const r = Math.max(0, Math.min(5, Number(rating) || 0));
  if (!f) throw new Error('Missing file for rating update');
  const resp = await fetch(`${apiBase}/config/library-health/rating-batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-track-key': key },
    body: JSON.stringify({ files: [f], rating: r }),
  });
  const j = await resp.json().catch(() => ({}));
  if (!resp.ok || !j?.ok) throw new Error(j?.error || `HTTP ${resp.status}`);
  return j;
}

async function suggestPerformers(){
  const apiBase = (($('apiBase')?.value || defaultApiBase()).trim()).replace(/\/$/, '');
  const key = ($('key')?.value || '').trim();
  const folder = String($('albumPick')?.value || '').trim();
  const inp = $('performersInput');
  if (!folder || !inp) return;
  setAlbumMetaBusy(true);
  setAlbumMetaStatus('Suggesting performers…', true);
  try {
    const r = await fetch(`${apiBase}/config/library-health/album-performers-suggest?folder=${encodeURIComponent(folder)}`, { headers: { 'x-track-key': key } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
    const p = Array.isArray(j.performers) ? j.performers : [];
    const existing = String(inp.value || '').split(/\r?\n/).map((x)=>x.trim()).filter(Boolean);
    const exSet = new Set(existing.map((x)=>x.toLowerCase()));
    const pSet = new Set(p.map((x)=>String(x||'').toLowerCase()));
    const added = p.filter((x)=>!exSet.has(String(x||'').toLowerCase()));
    const existingOnly = existing.filter((x)=>!pSet.has(String(x||'').toLowerCase()));

    const merged = Array.from(new Set([...existing, ...p]));
    inp.value = merged.join('\n');

    const hint = $('albumMetaOut');
    if (hint) {
      hint.innerHTML = `
        <div class="card" style="margin:8px 0;padding:10px;border:1px dashed #3a4f72;">
          <div><b>Performer suggestion diff</b></div>
          <div class="muted" style="margin-top:4px;">Added by suggestion: ${added.length} · Already present: ${merged.length - added.length}</div>
          ${added.length ? `<div style="margin-top:6px;"><b style="color:#9ef7b2;">New suggested</b><pre style="white-space:pre-wrap;max-height:140px;overflow:auto;">${esc(added.join('\n'))}</pre></div>` : ''}
          ${existingOnly.length ? `<div style="margin-top:6px;"><b style="color:#ffd28a;">Existing only (not in suggestion)</b><pre style="white-space:pre-wrap;max-height:120px;overflow:auto;">${esc(existingOnly.join('\n'))}</pre></div>` : ''}
        </div>
      ` + (hint.innerHTML || '');
    }

    setAlbumMetaStatus(`Suggested ${p.length} performer(s). New: ${added.length}.`);
  } catch (e) {
    setAlbumMetaStatus(`Performer suggestion failed: ${e?.message || e}`);
  } finally {
    setAlbumMetaBusy(false);
  }
}

async function applyPerformers(){
  const apiBase = (($('apiBase')?.value || defaultApiBase()).trim()).replace(/\/$/, '');
  const key = ($('key')?.value || '').trim();
  const folder = String($('albumPick')?.value || '').trim();
  const inp = $('performersInput');
  const performers = String(inp?.value || '').split(/\r?\n/).map((x)=>x.trim()).filter(Boolean);
  if (!folder || !performers.length) { setAlbumMetaStatus('Provide at least one performer.'); return; }
  if (!confirm(`Apply ${performers.length} performer tag(s) to album tracks?`)) return;
  setAlbumMetaBusy(true);
  setAlbumMetaStatus('Applying performers…', true);
  try {
    const r = await fetch(`${apiBase}/config/library-health/album-performers-apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-track-key': key },
      body: JSON.stringify({ folder, performers }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
    const errN = Array.isArray(j.errors) ? j.errors.length : 0;
    const firstErr = errN ? ` First error: ${String(j.errors[0]?.error || '')}` : '';
    setAlbumMetaStatus(`Performers applied: updated ${j.updated}/${j.total}, skipped ${j.skipped}.${errN ? ` errors: ${errN}.` : ''}${firstErr}`);
    await loadAlbumMetadata();
  } catch (e) {
    setAlbumMetaStatus(`Apply performers failed: ${e?.message || e}`);
  } finally {
    setAlbumMetaBusy(false);
  }
}

function fillAlbumTagOverrides() {
  const v = String($('albumTagValue')?.value || '');
  document.querySelectorAll('.albumTagOverride').forEach((el) => {
    el.value = v;
  });
  setAlbumTagStatus('Filled per-track overrides with album default.');
}

async function applyAlbumTagOverwrite() {
  const apiBase = (($('apiBase')?.value || defaultApiBase()).trim()).replace(/\/$/, '');
  const key = ($('key')?.value || '').trim();
  const folder = String($('albumPick')?.value || '').trim();
  const tag = String($('albumTagKey')?.value || '').trim();
  const albumValue = String($('albumTagValue')?.value || '');
  const clearWhenEmpty = !!$('albumTagClearEmpty')?.checked;

  if (!folder) return;
  if (!tag) {
    setAlbumTagStatus('Tag key is required.');
    return;
  }

  const perTrack = Array.from(document.querySelectorAll('.albumTagOverride[data-file]'))
    .map((el) => ({ file: String(el.getAttribute('data-file') || '').trim(), value: String(el.value || '') }))
    .filter((x) => x.file)
    .filter((x) => x.value.trim().length > 0 || clearWhenEmpty);

  const hasAlbumDefault = albumValue.trim().length > 0 || clearWhenEmpty;
  if (!hasAlbumDefault && !perTrack.length) {
    setAlbumTagStatus('Provide an album default and/or per-track override values.');
    return;
  }

  if (!confirm(`Apply overwrite for tag "${tag}" on this album?`)) return;

  setAlbumMetaBusy(true);
  setAlbumTagStatus('Applying tag overwrite…');
  setAlbumMetaStatus('Applying tag overwrite…', true);

  try {
    const r = await fetch(`${apiBase}/config/library-health/album-tags-overwrite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-track-key': key },
      body: JSON.stringify({ folder, tag, value: albumValue, clearWhenEmpty, perTrack }),
    });
    const j = await r.json().catch(() => ({}));
    const errN = Array.isArray(j.errors) ? j.errors.length : 0;
    const firstError = errN ? ` First error: ${String(j.errors[0]?.error || 'metadata write failed').replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 180)}` : '';
    if (j?.partial) {
      const msg = `Tag overwrite partially applied: updated ${Number(j.updated || 0)}/${Number(j.total || 0)}, failed ${Number(j.failed || errN)}, skipped ${Number(j.skipped || 0)}.${firstError} Your entered overrides were kept.`;
      setAlbumTagStatus(msg);
      setAlbumMetaStatus(msg);
      return;
    }
    if (!r.ok || !j?.ok) throw new Error(j?.error || firstError.trim() || `HTTP ${r.status}`);
    const msg = `Tag overwrite applied and verified: updated ${Number(j.updated || 0)}/${Number(j.total || 0)}, skipped ${Number(j.skipped || 0)}, unsupported ${Number(j.unsupported || 0)}.`;
    setAlbumTagStatus(msg);
    setAlbumMetaStatus(msg);
    await loadAlbumMetadata();
  } catch (e) {
    const msg = `Tag overwrite failed: ${e?.message || e}`;
    setAlbumTagStatus(msg);
    setAlbumMetaStatus(msg);
  } finally {
    setAlbumMetaBusy(false);
  }
}

async function scanFeatCleanup() {
  const apiBase = (($('apiBase')?.value || defaultApiBase()).trim()).replace(/\/$/, '');
  const key = ($('key')?.value || '').trim();
  const folder = String($('featAlbumPick')?.value || '').trim();
  const out = $('featOut');
  if (!folder || !out) return;

  const toPrimaryArtist = (name) => String(name || '')
    .trim()
    .split(/\bwith\b|\bconducted by\b|\bfeat\.?\b|\bfeaturing\b|,|;|\//i)[0]
    .replace(/\s+/g, ' ')
    .trim();
  setFeatBusy(true);
  setFeatStatus('Scanning album tracks…', true);
  try {
    const r = await fetch(`${apiBase}/config/library-health/album-tracks?folder=${encodeURIComponent(folder)}`, {
      headers: { 'x-track-key': key },
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
    const normalizeAll = !!$('featNormalizeAll')?.checked;
    const rows = (Array.isArray(j.tracks) ? j.tracks : [])
      .map((x) => ({ ...x, proposedArtist: toPrimaryArtist(x.albumArtist || x.artist || '') }))
      .filter((x) => {
        const proposed = String(x.proposedArtist || '').trim();
        if (!proposed) return false;
        if (proposed.toLowerCase() === String(x.artist || '').trim().toLowerCase()) return false;
        if (normalizeAll) return true;
        return /\bfeat\.?\b|\bfeaturing\b|\bwith\b|\s&\s|,/.test(String(x.artist || ''));
      });

    out.innerHTML = rows.length ? `
      <table>
        <thead><tr><th>#</th><th>Title</th><th>Current ARTIST</th><th>ALBUMARTIST</th><th>Proposed ARTIST</th><th>File</th></tr></thead>
        <tbody>${rows.map((x) => `<tr>
          <td>${esc(x.track || '')}</td>
          <td>${esc(x.title || '')}</td>
          <td>${esc(x.artist || '')}</td>
          <td>${esc(x.albumArtist || '')}</td>
          <td><strong>${esc(x.proposedArtist || '(missing album artist)')}</strong></td>
          <td>${esc(x.file || '')}</td>
        </tr>`).join('')}</tbody>
      </table>
    ` : '<div class="muted">No tracks with “feat./featuring” found in ARTIST for this album.</div>';

    setFeatStatus(rows.length ? `${rows.length} candidate track(s) found.` : 'No candidates found.');
  } catch (e) {
    out.innerHTML = '';
    setFeatStatus(`Scan failed: ${e?.message || e}`);
  } finally {
    setFeatBusy(false);
  }
}

async function applyFeatCleanup() {
  const apiBase = (($('apiBase')?.value || defaultApiBase()).trim()).replace(/\/$/, '');
  const key = ($('key')?.value || '').trim();
  const folder = String($('featAlbumPick')?.value || '').trim();
  if (!folder) return;
  if (!confirm('Apply cleanup? This will replace ARTIST with ALBUMARTIST for tracks containing feat./featuring.')) return;

  setFeatBusy(true);
  setFeatStatus('Applying cleanup…', true);
  try {
    const normalizeAll = !!$('featNormalizeAll')?.checked;
    const r = await fetch(`${apiBase}/config/library-health/album-artist-cleanup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-track-key': key },
      body: JSON.stringify({ folder, mode: normalizeAll ? 'normalizeAll' : 'featOnly' }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);

    const errN = Array.isArray(j.errors) ? j.errors.length : 0;
    const chg = Array.isArray(j.changes) ? j.changes : [];
    setFeatStatus(`Cleanup applied: updated ${Number(j.updated || 0)}/${Number(j.candidates || 0)} candidates (skipped ${Number(j.skipped || 0)}).${errN ? ` errors: ${errN}` : ''}`);

    const out = $('featOut');
    if (out) {
      const changeRows = chg.length
        ? `<div style="margin-top:8px;"><b>Updated tracks</b><table><thead><tr><th>Title</th><th>From</th><th>To</th></tr></thead><tbody>${chg.slice(0, 80).map((c) => `<tr><td>${esc(c.title || '')}</td><td>${esc(c.fromArtist || '')}</td><td><strong>${esc(c.toArtist || '')}</strong></td></tr>`).join('')}</tbody></table></div>`
        : '<div class="muted" style="margin-top:8px;">No tracks updated.</div>';
      const errRows = errN
        ? `<div style="margin-top:8px;"><b>Errors</b><table><thead><tr><th>File</th><th>Error</th></tr></thead><tbody>${j.errors.slice(0, 40).map((e) => `<tr><td>${esc(e.file || '')}</td><td>${esc(e.error || '')}</td></tr>`).join('')}</tbody></table></div>`
        : '';
      out.innerHTML = changeRows + errRows;
    }

    setTimeout(() => { scanFeatCleanup().catch(() => {}); }, 1200);
  } catch (e) {
    setFeatStatus(`Apply failed: ${e?.message || e}`);
  } finally {
    setFeatBusy(false);
  }
}


let animatedArtViewMode = 'motion';

function setAnimatedArtPreview(mp4, label = '') {
  const box = $('animatedArtPreview');
  const lab = $('animatedArtPreviewLabel');
  if (!box) return;
  const src = String(mp4 || '').trim();
  if (!src) {
    box.innerHTML = '<span class="muted" style="font-size:11px;">Preview</span>';
    if (lab) lab.textContent = label || 'Click a cached album to preview';
    return;
  }
  box.innerHTML = `<video src="${esc(src)}" autoplay muted loop playsinline preload="metadata" style="width:100%;height:100%;object-fit:cover;"></video>`;
  if (lab) lab.textContent = label || 'Preview';
}

async function refreshAnimatedArtSummary() {
  const apiBase = (($('apiBase')?.value || defaultApiBase()).trim()).replace(/\/$/, '');
  const key = ($('key')?.value || '').trim();
  const sumEl = $('animatedArtSummary');
  const listEl = $('animatedArtCacheList');
  if (!sumEl) return;
  try {
    const r = await fetch(`${apiBase}/config/library-health/animated-art/cache`, { headers: key ? { 'x-track-key': key } : {} });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
    sumEl.textContent = `Cached albums: ${Number(j.total || 0).toLocaleString()} · Motion matches: ${Number(j.matched || 0).toLocaleString()} · Updated: ${String(j.updatedAt || 'n/a')}`;
    if (listEl) {
      const rowsAll = (Array.isArray(j.entries) ? j.entries : [])
        .sort((a, b) => {
           const aa = String(a?.artist || '').toLowerCase();
           const ba = String(b?.artist || '').toLowerCase();
           if (aa !== ba) return aa.localeCompare(ba);
           const al = String(a?.album || '').toLowerCase();
           const bl = String(b?.album || '').toLowerCase();
           return al.localeCompare(bl);
         });
      const rows = rowsAll.filter((x) => {
        const hasMotion = !!x?.hasMotion && !!String(x?.mp4 || x?.mp4H264 || '').trim();
        if (animatedArtViewMode === 'motion') return hasMotion;
        if (animatedArtViewMode === 'no-motion') return !hasMotion;
        return true;
      });
      listEl.innerHTML = rows.length
        ? `<table style="width:100%;table-layout:fixed;border-collapse:separate;border-spacing:0 6px;">
            <colgroup>
              <col style="width:auto;">
              <col style="width:150px;">
              <col style="width:84px;">
            </colgroup>
            <thead>
              <tr class="muted" style="font-size:12px;">
                <th style="text-align:left;font-weight:600;padding:0 4px;">Album</th>
                <th style="text-align:left;font-weight:600;padding:0 4px;white-space:nowrap;">Don’t display</th>
                <th style="text-align:left;font-weight:600;padding:0 4px;white-space:nowrap;">Action</th>
              </tr>
            </thead>
            <tbody>
            ${rows.map((x) => {
              const artistRaw = String(x.artist || '').replace(/&amp;/gi, '&');
              const albumRaw = String(x.album || '').replace(/&amp;/gi, '&');
              const artist = esc(artistRaw);
              const album = esc(albumRaw);
              const k = esc(String(x.key || ''));
              const mp4Raw = String(x.mp4 || x.mp4H264 || '').trim();
              const mp4 = esc(mp4Raw);
              const suppressed = !!x?.suppress;
              const hasMotion = !!x?.hasMotion && !!mp4Raw;
              const state = suppressed ? 'suppressed' : (hasMotion ? 'motion' : 'no-motion');
              const stateColor = suppressed ? '#f59e0b' : (hasMotion ? '#22c55e' : '#9ca3af');
              return `<tr>
                <td style="padding:0 4px;overflow:hidden;">
                  <button type="button" class="tiny" data-preview-mp4="${mp4}" data-preview-artist="${artist}" data-preview-album="${album}" data-preview-label="${artist} — ${album}" ${hasMotion ? '' : 'disabled'} style="display:block;width:100%;height:28px;line-height:26px;padding:0 8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left;border:1px solid currentColor;border-radius:8px;background:transparent;${suppressed ? 'opacity:.6;' : ''}${hasMotion ? '' : 'opacity:.55;cursor:default;'}">• ${artist} — ${album}</button>
                  <span class="tiny" style="margin-left:6px;color:${stateColor};">${state}</span>
                </td>
                <td style="padding:0 4px;white-space:nowrap;">
                  <label class="tiny" style="display:inline-flex;align-items:center;gap:4px;height:28px;padding:0 6px;border:1px solid #4b5563;border-radius:8px;">
                    <input type="checkbox" data-suppress-animated-key="${k}" ${suppressed ? 'checked' : ''}>
                    <span>Don’t display</span>
                  </label>
                </td>
                <td style="padding:0 4px;white-space:nowrap;">
                  <button type="button" class="tiny danger" data-clear-animated-key="${k}" style="height:28px;line-height:26px;padding:0 8px;border:1px solid #ef4444;color:#ef4444;border-radius:8px;background:transparent;">Remove</button>
                </td>
              </tr>`;
            }).join('')}
            </tbody>
          </table>`
        : `<div class="muted">No ${animatedArtViewMode === 'all' ? '' : animatedArtViewMode + ' '}cached albums in this view.</div>`;
    }
  } catch (e) {
    sumEl.textContent = `Animated art summary unavailable: ${String(e?.message || e)}`;
    if (listEl) listEl.innerHTML = '';
  }
}



async function setAnimatedArtSuppressed(keyToSet, suppress) {
  const key = String(keyToSet || '').trim();
  if (!key) return;
  const apiBase = (($('apiBase')?.value || defaultApiBase()).trim()).replace(/\/$/, '');
  const trackKey = ($('key')?.value || '').trim();
  const r = await fetch(`${apiBase}/config/library-health/animated-art/suppress`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(trackKey ? { 'x-track-key': trackKey } : {}) },
    body: JSON.stringify({ key, suppress: !!suppress }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
  await refreshAnimatedArtSummary();
}

async function clearAnimatedArtEntry(keyToClear) {
  const key = String(keyToClear || '').trim();
  if (!key) return;
  const apiBase = (($('apiBase')?.value || defaultApiBase()).trim()).replace(/\/$/, '');
  const trackKey = ($('key')?.value || '').trim();
  const ok = confirm(`Clear cached motion entry for:\n${key}\n\nThis will force re-evaluation next lookup.`);
  if (!ok) return;
  const r = await fetch(`${apiBase}/config/library-health/animated-art/clear`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(trackKey ? { 'x-track-key': trackKey } : {}) },
    body: JSON.stringify({ key }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
  await refreshAnimatedArtSummary();
}

async function updateMoodeLibrary() {
  const btn = $('updateMoodeLibraryBtn');
  const statusEl = $('updateMoodeLibraryStatus');
  const apiBase = (($('apiBase')?.value || defaultApiBase()).trim()).replace(/\/$/, '');
  const key = ($('key')?.value || '').trim();
  if (btn) btn.disabled = true;
  if (statusEl) statusEl.innerHTML = '<span class="spin" aria-hidden="true"></span>Requesting moOde library update…';
  try {
    const r = await fetch(`${apiBase}/config/moode/library-update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(key ? { 'x-track-key': key } : {}) }
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
    if (statusEl) statusEl.textContent = 'moOde library update started.';
  } catch (e) {
    if (statusEl) statusEl.textContent = `Library update failed: ${String(e?.message || e)}`;
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ---- Init ----
const runBtn = $('run');
if (runBtn) runBtn.addEventListener('click', () => run());
$('refreshScan')?.addEventListener('click', refreshFullScan);
$('updateMoodeLibraryBtn')?.addEventListener('click', updateMoodeLibrary);
$('albumPick')?.addEventListener('change', () => {
  setAlbumContext($('albumPick')?.value || '');
  setAlbumTagStatus('');
  loadAlbumMetadata();
});
$('suggestPerformersBtn')?.addEventListener('click', suggestPerformers);
$('applyPerformersBtn')?.addEventListener('click', applyPerformers);
$('albumTagFillAllBtn')?.addEventListener('click', fillAlbumTagOverrides);
$('albumTagApplyBtn')?.addEventListener('click', applyAlbumTagOverwrite);
$('albumMetaOut')?.addEventListener('change', async (ev) => {
  const target = ev && ev.target ? ev.target : null;
  const sel = target && typeof target.closest === 'function'
    ? target.closest('select.albumTrackRating[data-file]')
    : null;
  if (!sel) return;
  const file = String(sel.getAttribute('data-file') || '').trim();
  const next = Math.max(0, Math.min(5, Number(sel.value || 0) || 0));
  const prevRaw = (sel.dataset && sel.dataset.prevRating != null)
    ? sel.dataset.prevRating
    : (sel.getAttribute('data-prev-rating') != null ? sel.getAttribute('data-prev-rating') : sel.value);
  const prev = Number(prevRaw || 0) || 0;
  sel.disabled = true;
  setAlbumMetaStatus(`Setting rating ${next}…`, true);
  try {
    await updateAlbumTrackRating(file, next);
    if (sel.dataset) sel.dataset.prevRating = String(next);
    sel.setAttribute('data-prev-rating', String(next));
    setAlbumMetaStatus(`Rating updated → ${next}`);
  } catch (e) {
    sel.value = String(prev);
    setAlbumMetaStatus(`Rating update failed: ${e && e.message ? e.message : e}`);
  } finally {
    sel.disabled = false;
  }
});
$('inspectAlbumBtn')?.addEventListener('click', async () => {
  const folder = String($('albumPick')?.value || '').trim();
  if (!folder) return;
  if ($('aaAlbum')) $('aaAlbum').value = folder;
  if ($('agAlbum')) $('agAlbum').value = folder;
  if ($('featAlbumPick')) $('featAlbumPick').value = folder;
  setAlbumContext(folder);
  const mod = $('albumMetaInspector');
  const aaMod = $('aaModule');
  const agMod = $('agModule');
  const featMod = $('featCleanupCard');
  if (mod) mod.open = true;
  if (aaMod) aaMod.open = true;
  if (agMod) agMod.open = true;
  if (featMod) featMod.open = true;
  setAlbumInspectorTab('overview');
  mod?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  await Promise.allSettled([
    loadAlbumMetadata(),
    (typeof loadAlbumArt === 'function' ? loadAlbumArt(folder) : Promise.resolve()),
    (typeof loadAlbumGenres === 'function' ? loadAlbumGenres() : Promise.resolve()),
  ]);
});
$('featAlbumPick')?.addEventListener('change', () => {
  setAlbumContext($('featAlbumPick')?.value || '');
  const out = $('featOut');
  if (out) out.innerHTML = '';
  setFeatStatus('Ready. Click "Find featured-artist tracks".');
});
$('featScanBtn')?.addEventListener('click', scanFeatCleanup);
$('featApplyBtn')?.addEventListener('click', applyFeatCleanup);
// discovery workflow removed
// discovery workflow removed
document.querySelectorAll('input[name="animatedArtViewMode"]').forEach((el) => {
  el.addEventListener('change', () => {
    animatedArtViewMode = String(document.querySelector('input[name="animatedArtViewMode"]:checked')?.value || 'motion');
    refreshAnimatedArtSummary().catch(() => {});
  });
});

$('animatedArtCacheList')?.addEventListener('click', (ev) => {
  const suppressChk = ev.target?.closest?.('[data-suppress-animated-key]');
  if (suppressChk) {
    setAnimatedArtSuppressed(suppressChk.getAttribute('data-suppress-animated-key'), !!suppressChk.checked).catch((e) => {
      alert(`Suppress update failed: ${String(e?.message || e)}`);
      suppressChk.checked = !suppressChk.checked;
    });
    return;
  }

  const clearBtn = ev.target?.closest?.('[data-clear-animated-key]');
  if (clearBtn) {
    clearAnimatedArtEntry(clearBtn.getAttribute('data-clear-animated-key')).catch((e) => {
      alert(`Clear failed: ${String(e?.message || e)}`);
    });
    return;
  }
  const previewBtn = ev.target?.closest?.('[data-preview-mp4]');
  if (previewBtn) {
    document.querySelectorAll('#animatedArtCacheList [data-preview-mp4]').forEach((b) => {
      b.style.borderColor = 'currentColor';
      b.style.color = '';
      b.dataset.active = '0';
    });
    previewBtn.style.borderColor = '#22c55e';
    previewBtn.style.color = '#22c55e';
    previewBtn.dataset.active = '1';

    const label = previewBtn.getAttribute('data-preview-label') || 'Preview';
    const directMp4 = String(previewBtn.getAttribute('data-preview-mp4') || '').trim();
    setAnimatedArtPreview(directMp4, label);

    // If cached URL is stale/non-playable, re-resolve live to fetch H.264 and preview that.
    const artist = String(previewBtn.getAttribute('data-preview-artist') || '').trim();
    const album = String(previewBtn.getAttribute('data-preview-album') || '').trim();
    if (artist && album) {
      const apiBase = (($('apiBase')?.value || defaultApiBase()).trim()).replace(/\/$/, '');
      const trackKey = ($('key')?.value || '').trim();
      fetch(`${apiBase}/config/library-health/animated-art/lookup?artist=${encodeURIComponent(artist)}&album=${encodeURIComponent(album)}`, {
        headers: trackKey ? { 'x-track-key': trackKey } : {},
      })
        .then((r) => r.json().catch(() => ({})))
        .then((j) => {
          const mp4 = String(j?.hit?.mp4 || '').trim();
          if (mp4) setAnimatedArtPreview(mp4, label);
        })
        .catch(() => {});
    }
  }
});

syncAnimatedArtCardVisibility();
window.addEventListener('storage', (ev) => {
  if (!ev || ev.key === MOTION_ART_STORAGE_KEY) syncAnimatedArtCardVisibility();
});

loadRuntimeMeta().finally(() => {
  // Render full controls immediately without triggering a fresh scan.
  if (!String($('key')?.value || '').trim()) {
    if (status) status.textContent = 'Library access needs this browser’s stored operator key. Add it in Config, then reload.';
    return;
  }
  run({ cacheOnly: true });
  loadAlbumOptions().then(() => loadAlbumMetadata());
  refreshAnimatedArtSummary().catch(() => {});
});
})();
