import {
  demoState,
  demoMutation,
  sample,
  berlin,
  number,
  findVehicles,
  duration,
  dateInput,
  berlinInput,
} from './sample.js';
import {
  presets,
  defaultLook,
  paletteColors,
  normalizeLook,
  colorFields,
  effectiveMode,
  applyLook,
  quickMode,
} from './appearance.js';
import { defaultPause, workLabels, workPlaces, workStatus } from './clock.js';
import { paginateTrips, stockDisplay } from './desktop.js';
import { mountWizard } from './wizard.js';
import { createWorkArea, clockText, demoWorkChange, demoWorkToday } from './work-area.js';
import { projectWorkLive } from './work-report.js';
const root = document.querySelector('#app'),
  params = new URLSearchParams(location.search);
let loginMode = 'system';
let vehicleWizard;
const sidebarBreakpoint = matchMedia('(max-width: 1020px)');
let config,
  demo,
  state,
  page = 'home',
  selected,
  notice = '',
  query = '',
  slim = false,
  vehicleView = 'list',
  fleetStatus = '',
  damageStatus = '',
  materialShortages = false,
  tripSort = 'newest',
  tripPage = 0,
  role,
  filter = {},
  vehicleSectionScope,
  tab = 'logo',
  stream;
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  );
const km = (n) => (n == null ? '—' : number.format(n) + ' km'),
  when = (t) => (t ? berlin.format(new Date(t)) : '—');
const uid = () => crypto.randomUUID(),
  admin = () => state.user.role === 'admin',
  bus = () => state.vehicles.find((v) => v.id === selected);
const paths = {
  home: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  bus: 'M3 16V7a2 2 0 0 1 2-2h10l5 4v7H3z M14 5v5h6 M6 16a2 2 0 1 0 4 0m5 0a2 2 0 1 0 4 0',
  trip: 'M12 8v5l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  material: 'm3 7 9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4m-9 4v10m-4-16 9 4',
  damage: 'M12 3 2 20h20z M12 9v4m0 3h.01',
  settings: 'M4 6h16M4 12h16M4 18h16 M8 4v4m8 2v4m-6 2v4',
  week: 'M4 5h16v16H4z M4 10h16m-11-7v4m6-4v4M8 14h2m4 0h2m-8 3h2',
  work: 'M12 7v5l4 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  qr: 'M3 3h6v6H3z M15 3h6v6h-6z M3 15h6v6H3z M15 15h3v3h3v3m0-6h.01m-6 6h.01',
  search: 'M15 15l5 5 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
  menu: 'M4 6h16M4 12h16M4 18h16',
  sun: 'M12 1v3m0 16v3M1 12h3m16 0h3M4.2 4.2l2.1 2.1m11.4 11.4 2.1 2.1m0-15.6-2.1 2.1M6.3 17.7l-2.1 2.1M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0',
  monitor: 'M3 4h18v13H3z M9 21h6m-3-4v4',
  moon: 'M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10z',
  exit: 'M10 4H4v16h6m4-4 4-4-4-4m-4 4h8',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  collapse: 'M3 4h18v16H3z M9 4v16m8-11-3 3 3 3',
  arrow: 'm9 6 6 6-6 6',
  plus: 'M12 5v14M5 12h14',
  close: 'm6 6 12 12M18 6 6 18',
};
const icon = (k) =>
  '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  paths[k] +
  '"/></svg>';
const nav = {
  home: 'Übersicht',
  work: 'Arbeitszeit',
  bus: 'Fahrzeuge',
  trip: 'Fahrten',
  material: 'Material',
  damage: 'Schäden',
  settings: 'Einstellungen',
};
const mobileNav = {
  home: 'Übersicht',
  bus: 'Fahrzeuge',
  work: 'Arbeitszeit',
  settings: 'Einstellungen',
};
const btn = (label, action, value = '', cls = '', i = '') =>
  '<button type="button" data-act="' +
  action +
  '" data-val="' +
  esc(value) +
  '" class="' +
  cls +
  '" ' +
  (i ? 'aria-label="' + esc(label) + '" title="' + esc(label) + '"' : '') +
  '>' +
  (i ? icon(i) : '') +
  (cls === 'iconbutton' ? '' : '<span>' + esc(label) + '</span>') +
  '</button>';
const tile = (i, t = '') =>
  '<span class="tile ' + t + '">' + icon(i) + '</span>';
const panel = (title, body, sub = '', right = '') =>
  '<section class="panel"><header class="panel-head"><div><h2>' +
  esc(title) +
  '</h2>' +
  (sub ? '<p class="muted">' + esc(sub) + '</p>' : '') +
  '</div>' +
  right +
  '</header>' +
  body +
  '</section>';
const row = (x) => '<div class="row">' + x + '</div>',
  p = (x) => '<p class="muted">' + esc(x) + '</p>';
const empty = (symbol, title, text = '') =>
  '<div class="empty-state">' + tile(symbol) + '<strong>' + esc(title) +
  '</strong>' + (text ? p(text) : '') + '</div>';
const badge = (label, tone = '') =>
  '<span class="badge ' + tone + '">' + esc(label) + '</span>';
const optionList = (items, selected) =>
  items.map(([value, label]) =>
    '<option value="' + esc(value) + '"' + (value === selected ? ' selected' : '') +
    '>' + esc(label) + '</option>',
  ).join('');
const field = (label, body, hint = '') =>
  '<label class="field"><span>' +
  esc(label) +
  '</span>' +
  body +
  (hint ? '<small>' + esc(hint) + '</small>' : '') +
  '</label>';
const input = (name, value = '', opts = '') =>
  '<input name="' + name + '" value="' + esc(value) + '" ' + opts + '>';
const form = (body, label = 'Speichern') =>
  '<form data-save>' +
  body +
  '<p class="error" role="alert"></p>' +
  row(
    '<button class="primary" type="submit">' +
      label +
      '</button>' +
      btn('Abbrechen', 'cancel'),
  ) +
  '</form>';
const photo = (url) =>
  '<a href="' +
  esc(url.startsWith('data:') ? '#' : url) +
  '" target="_blank" rel="noopener"><img class="photo" loading="lazy" src="' +
  esc(url) +
  '" alt="Dokumentationsfoto"></a>';
const photos = (urls = []) =>
  '<div class="photo-group">' + urls.map(photo).join('') + '</div>';
const diff = (m) =>
  m.qty == null
    ? 'Bestand noch nicht erfasst'
    : m.target == null
      ? m.suggestedTarget == null
        ? m.qty + ' ' + m.unit + ' vorhanden'
        : m.qty +
          ' von ' +
          m.suggestedTarget +
          ' vorhanden (Soll-Vorschlag)' +
          (m.qty < m.suggestedTarget
            ? ' · ' + (m.suggestedTarget - m.qty) + ' nachlegen'
            : '')
      : m.qty +
        ' von ' +
        m.target +
        ' vorhanden' +
        (m.qty < m.target ? ' · ' + (m.target - m.qty) + ' fehlen' : '');
const missing = (m) => m.qty != null && m.target != null && m.qty < m.target;
const status = (v) =>
  '<span class="badge ' +
  (v.busy ? '' : 'good') +
  '">' +
  (v.busy ? 'Übernommen' : 'Verfügbar') +
  '</span>';
const options = (list, key = '', placeholder = '', label = (x) => x.name) =>
  '<select name="' +
  key +
  '"><option value="">' +
  placeholder +
  '</option>' +
  list
    .map(
      (x) =>
        '<option value="' +
        esc(x.id) +
        '" ' +
        (x.id === filter[key] ? 'selected' : '') +
        '>' +
        esc(label(x)) +
        '</option>',
    )
    .join('') +
  '</select>';
const table = (cols, rows, cards = false) =>
  rows.length
    ? '<div class="table-wrap' + (cards ? ' card-table' : '') + '"><table role="table"><thead><tr role="row">' +
      cols.map((c) => '<th scope="col">' + c + '</th>').join('') +
      '</tr></thead><tbody>' +
      rows
        .map(
          (r) => '<tr role="row">' + r.map((c, i) =>
            '<td role="cell" data-label="' + esc(cols[i]) + '">' + c + '</td>').join('') + '</tr>',
        )
        .join('') +
      '</tbody></table></div>'
    : p('Keine Einträge vorhanden.');
async function api(path, body) {
  let r;
  try {
    r = await fetch('/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    });
  } catch {
    throw Object.assign(new Error(
      'Keine Verbindung. Die Eingaben bleiben erhalten. Bitte erneut versuchen.',
    ), { uncertain: true });
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok)
    throw Object.assign(new Error(
      d.error ||
        'Der Server hat die Aktion noch nicht bestätigt. Bitte erneut versuchen.',
    ), { status: r.status, uncertain: r.status >= 500 });
  return d;
}
async function load() {
  if (!demo) state = await api('state');
  else {
    role = sessionStorage.werkraumDemoAccount;
    state = sample.users.some((account) => account.id === role)
      ? demoState(role) : { user: null };
    if (state.user) state.workToday = demoWorkToday(state);
  }
  if (workPending && workPending.owner !== state.user?.id) workPending = undefined;
  clockUnavailable = false;
  syncTime();
}
const look = () => normalizeLook(state?.appearance || defaultLook);
async function save(action, data, key) {
  if (demo) {
    if (['workModel','workRules','workCorrection','workReview','workAdminPause'].includes(action))
      demoWorkChange(demoState(role),action,data);
    else demoMutation(action, data, role);
  }
  else {
    const result = await api('action/' + action, { ...data, key });
    if (result.saved !== true) throw Object.assign(
      Error('Der Server hat den Schreibvorgang noch nicht bestätigt.'), { uncertain: true });
  }
  try {
    await load();
  } catch {
    throw Object.assign(Error(
      'Auf dem Server gespeichert. Der aktuelle Stand konnte nicht geladen werden. Lade die Seite neu oder sende das unveränderte Formular erneut.',
    ), { uncertain: true });
  }
  notice = demo
    ? 'Im Demodatensatz gespeichert.'
    : 'Auf dem Server gespeichert.';
}
const clockMark =
  '<img class="mark" src="./icon-192.png" alt="" width="40" height="40">';
const wordmark =
  '<span class="brand-copy"><strong>Zeiterfassung</strong><small>Fahrtenbuch</small></span>';
const roleLabel = (role) =>
  ({ admin: 'Admin', employee: 'Mitarbeiter/in' })[role] || role;
const avatar = (name) =>
  '<span class="avatar" aria-hidden="true">' +
  esc(
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toLocaleUpperCase('de'),
  ) +
  '</span>';

let layoutAccount, sidebarChoice;
function readLayout() {
  const account = (demo ? 'demo:' : 'live:') + state.user.id;
  if (layoutAccount === account) return;
  layoutAccount = account;
  let preference;
  try {
    preference = JSON.parse(localStorage.getItem('werkraum-layout:' + account));
  } catch {}
  sidebarChoice = typeof preference?.slim === 'boolean' ? preference.slim : undefined;
  slim = sidebarChoice ?? sidebarBreakpoint.matches;
  vehicleView = preference?.vehicleView === 'grid' ? 'grid' : 'list';
}
function saveLayout() {
  try {
    localStorage.setItem('werkraum-layout:' + layoutAccount,
      JSON.stringify({ slim: sidebarChoice, vehicleView }));
  } catch {}
}
const sidebarLabel = () => 'Seitenleiste ' + (slim ? 'ausklappen' : 'einklappen');
function syncSidebar(button) {
  button.closest('.layout').classList.toggle('slim', slim);
  button.setAttribute('aria-expanded', !slim);
  button.setAttribute('aria-label', sidebarLabel());
  button.title = sidebarLabel();
  button.querySelector('span').textContent = sidebarLabel();
}
function profileMenu() {
  return '<details class="sidebar-profile"><summary title="Profilmenü" aria-label="Profilmenü">' +
    avatar(state.user.name) + '<span class="sidebar-identity"><strong>' +
    esc(state.user.name) + '</strong><small>' + esc(roleLabel(state.user.role)) +
    '</small></span></summary><div class="profile-popover" aria-label="Kontoaktionen">' +
    '<div class="profile-user">' + avatar(state.user.name) + '<div class="profile-identity"><strong>' +
    esc(state.user.name) + '</strong>' + p(roleLabel(state.user.role)) + '</div></div>' +
    btn('Erscheinungsbild', 'profile', 'appearance', '', 'sun') +
    btn('Kontoeinstellungen', 'profile', '', '', 'settings') +
    btn('Abmelden', 'logout', '', 'danger', 'exit') + '</div></details>';
}
function shell(title, sub, body, actions = '') {
  readLayout();
  const navItems = (mobile) =>
    Object.entries(mobile ? mobileNav : nav)
      .map(([key, label]) => {
        const destination =
          key === 'settings' && (mobile || !admin()) ? 'profile' : key;
        const vehiclePage = [
          'bus',
          'vehicle',
          'trip',
          'material',
          'damage',
        ].includes(page);
        const active = page === destination || (key === 'bus' && page === 'vehicle') ||
          (mobile && key === 'bus' && vehiclePage) ||
          (!mobile && key === 'settings' && page === 'profile');
        const item = btn(
          label,
          'nav',
          destination,
          active ? 'on' : '',
          key,
        );
        return active ? item.replace('<button ', '<button aria-current="page" ') : item;
      })
      .join('');
  const logo = state.logo
    ? '<span class="theme-logo" style="--logo-image:url(&quot;' +
      esc(state.logo) +
      '&quot;)"><img src="' +
      esc(state.logo) +
      '" alt="Firmenlogo"></span>'
    : null;
  const date = new Intl.DateTimeFormat('de-DE', {
    dateStyle: 'full',
    timeZone: 'Europe/Berlin',
  }).format(new Date());
  root.innerHTML =
    '<div class="layout ' +
    (slim ? 'slim ' : '') +
    (admin() ? '' : 'employee') +
    '"><aside><div class="brand">' +
    (logo || clockMark) +
    wordmark +
    '</div><nav class="nav" aria-label="Hauptnavigation">' +
    navItems(false) +
    '</nav><div class="navfoot">' + profileMenu() +
    btn(sidebarLabel(), 'collapse', '', '', 'collapse')
      .replace('<button ', '<button aria-expanded="' + !slim + '" ') +
    '</div></aside><div><header class="top"><div class="mobile-brand">' +
    (logo || clockMark) +
    wordmark +
    '</div><div class="desktop-only breadcrumb" aria-label="Navigationspfad"><span>Fahrtenbuch</span>' +
    icon('arrow') + (page === 'vehicle' && bus() ? btn('Fahrzeuge', 'nav', 'bus', 'crumb') + icon('arrow') : '') +
    '<strong>' + esc(title) + '</strong></div><div class="controls">' +
    (demo
      ? '<select aria-label="Demo-Ansicht" id="role"><option value="admin">Admin</option><option value="employee">Team</option></select>'
      : '') +
    btn('Hell- oder Dunkelmodus', 'theme', '', 'iconbutton', 'moon') +
    '<button type="button" class="profile-button" aria-label="Profil und Einstellungen" title="Profil und Einstellungen" data-act="profile">' +
    avatar(state.user.name) +
    '<span class="account-name"><strong>' +
    esc(state.user.name) +
    '</strong><small>' +
    esc(roleLabel(state.user.role)) +
    '</small></span></button></div></header><main class="content" data-page="' +
    esc(page === 'home' && title === 'Übersicht' ? 'home' : 'detail') +
    '" data-section="' + esc(page) + '">' +
    (notice ? '<p class="notice" role="status">' + esc(notice) + '</p>' : '') +
    '<div class="title"><div><h1 tabindex="-1">' +
    esc(title) +
    '</h1>' + (sub ? p(sub) : '') +
    '</div><div class="title-actions">' + actions +
    (page === 'home' ? '<span class="date muted">' + icon('week') + esc(date) + '</span>' : '') +
    '</div></div>' +
    body +
    '</main></div><nav class="mobile-nav" aria-label="Mobile Navigation">' +
    navItems(true) +
    '</nav></div>';
  if (demo) root.querySelector('#role').value = role;
}
function vehicleRows() {
  const fleet = page === 'bus';
  const found = findVehicles(state.vehicles, query).filter((v) =>
    !fleet || !fleetStatus || Boolean(v.busy) === (fleetStatus === 'busy'),
  );
  const cards = fleet && vehicleView === 'grid';
  return found.length
    ? '<div class="' + (cards ? 'vehicle-grid' : 'vehicle-list') + '">' + found
        .map(
          (v) => {
            const damages = state.damages.filter((d) => d.vehicle === v.id && !d.closed).length;
            const shortages = v.material.filter(missing).length;
            const stock = shortages ? shortages + ' Artikel mit Fehlbestand'
              : v.material.some((m) => m.qty == null || m.target == null)
                ? 'Bestand teilweise erfasst'
                : v.material.length ? 'Soll erreicht' : 'Bestand nicht erfasst';
            return '<article class="vehicle fleet-vehicle">' +
            tile('bus') +
            '<div class="vehicle-info"><h3>' +
            esc(v.name) +
            '</h3>' +
            '<p class="vehicle-meta"><span class="plate">' + esc(v.plate) + '</span>' +
            (v.model ? '<span>' + esc(v.model) + '</span>' : '') + '</p>' +
            (fleet ? '<p class="fleet-health muted">' +
              esc((damages ? damages + ' offen' : 'Keine offenen Schäden') + ' · ' + stock) +
              '</p>' : '') +
            '</div>' +
            '<div class="fleet-details">' + status(v) +
            (v.last != null ? '<span class="muted">' + km(v.last) + '</span>' : '') + '</div>' +
            btn('Details', 'vehicle', v.id, 'small') +
            '</article>';
          },
        )
        .join('') + '</div>'
    : empty('bus', 'Keine Fahrzeuge gefunden', 'Passe die Suche oder den Statusfilter an.');
}
const press = (label, action, value, active, i) => btn(label, action, value, active ? 'on' : '', i)
  .replace('<button ', '<button aria-pressed="' + active + '" ');
const search = (fleet = false) =>
  '<div class="fleet-toolbar"><div class="search">' +
  icon('search') +
  '<input id="plate-search" value="' +
  esc(query) +
  '" placeholder="Kennzeichen oder Bus suchen" aria-label="Kennzeichen oder Bus suchen" autocomplete="off"></div>' +
  (fleet ? '<select id="fleet-status" aria-label="Fahrzeugstatus">' +
    optionList([['', 'Alle Status'], ['available', 'Verfügbar'], ['busy', 'Übernommen']], fleetStatus) +
    '</select><div class="segmented" role="group" aria-label="Fahrzeugansicht">' +
    press('Liste', 'vehicleView', 'list', vehicleView === 'list', 'list') +
    press('Kacheln', 'vehicleView', 'grid', vehicleView === 'grid', 'home') + '</div>' : '') +
  '</div><div id="vehicle-results">' +
  vehicleRows() +
  '</div>';
function stockIndicator(m) {
  const { label, tone, ratio } = stockDisplay(m);
  return '<div class="stock-cell">' + (m.qty == null ? '' : esc(diff(m))) +
    (ratio != null ? '<progress class="' + tone + '" max="100" value="' + ratio +
      '" aria-label="' + esc(m.name + ': ' + diff(m)) + '"></progress>' : '') +
    badge(label, tone) + '</div>';
}
const material = (v) =>
  v.material.length
    ? table(
        ['Artikel', 'Einheit', 'Bestand', 'Zustand'],
        v.material.map((m) => [
          '<strong>' + esc(m.name) + '</strong>',
          esc(m.unit),
          stockIndicator(m),
          esc(m.state || 'Nicht dokumentiert'),
        ]),
        true,
      )
    : empty('material', 'Bestand noch nicht erfasst', 'Über die Bestandsaufnahme können Artikel und Mengen eingetragen werden.');
const trips = () =>
  state.trips.filter(
    (t) =>
      (!filter.vehicle || t.vehicle === filter.vehicle) &&
      (!filter.driver || t.driver === filter.driver) &&
      (!filter.job || t.job === filter.job) &&
      (!filter.from || dateInput(t.start).slice(0, 10) >= filter.from) &&
      (!filter.to || dateInput(t.start).slice(0, 10) <= filter.to),
  );
const tripTable = (rows, edit = false) =>
  table(
    [
      'Fahrzeug',
      'Fahrer/in',
      'Auftrag',
      'Start',
      'Ende',
      'Dauer',
      ...(edit && admin() ? ['Aktion'] : []),
    ],
    rows.map((t) => [
      esc(t.vehicleName),
      esc(t.driverName),
      esc(t.jobName || '—'),
      '<span class="tabular">' + when(t.start) + '</span>',
      '<span class="tabular">' + (t.end ? when(t.end) : badge('Läuft')) + '</span>',
      duration(t.start, t.end),
      ...(edit && admin()
        ? [t.end ? btn('Korrigieren', 'correctTrip', t.id, 'small') : '']
        : []),
    ]),
    true,
  );
const tripSortOptions = [
  ['newest', 'Neueste zuerst'], ['oldest', 'Älteste zuerst'],
  ['vehicle', 'Fahrzeug A–Z'], ['driver', 'Fahrer/in A–Z'], ['duration', 'Längste Dauer zuerst'],
];
function tripResults(matching) {
  if (!matching.length) return empty('trip', 'Keine passenden Fahrten', 'Prüfe den Zeitraum und die ausgewählten Filter.');
  const { page: activePage, pages, offset, displayed } = paginateTrips(matching, tripSort, tripPage);
  tripPage = activePage;
  return '<div class="table-toolbar">' +
    p((offset + 1) + '–' + (offset + displayed.length) + ' von ' + matching.length + ' Fahrten') +
    field('Sortierung', '<select id="trip-sort">' + optionList(tripSortOptions, tripSort) + '</select>') +
    '</div>' + tripTable(displayed, true) +
    (pages > 1 ? '<div class="pagination">' +
      btn('Zurück', 'tripPage', '-1').replace('<button ', tripPage === 0 ? '<button disabled ' : '<button ') +
      p('Seite ' + (tripPage + 1) + ' von ' + pages) +
      btn('Weiter', 'tripPage', '1').replace('<button ', tripPage === pages - 1 ? '<button disabled ' : '<button ') +
      '</div>' : '');
}
function current() {
  const a = state.active,
    v = a && state.vehicles.find((x) => x.id === a.vehicle);
  return (
    '<section class="panel action quick-action"><div class="hero-icon">' +
    tile(a?.trip ? 'trip' : 'bus') +
    '</div><h2>' +
    esc(
      a?.trip
        ? 'Für die Fahrt eingestempelt'
        : v
          ? v.name + ' übernommen'
          : 'Fahrzeug übernehmen',
    ) +
    '</h2>' +
    p(
      a?.trip
        ? 'Eingestempelt am ' + when(a.trip.start)
        : v
          ? v.plate + ' · ' + km(a.km)
          : 'Bus am Standort auswählen und Kilometerstand erfassen.',
    ) +
    '<div class="quick">' +
    (a
      ? a.trip
        ? btn('Fahrt beenden', 'end', '', 'primary', 'trip')
        : btn('Fahrt starten', 'start', '', 'primary', 'trip') +
          btn('Bus zurückgeben', 'return', '', '', 'bus')
      : btn('QR-Code scannen', 'scan', '', 'primary', 'qr') +
        btn('Kennzeichen eingeben', 'search', '', '', 'search') +
        btn('Fahrzeug auswählen', 'nav', 'bus', 'mobile-action', 'bus')) +
    '</div></section>'
  );
}
const activeWork = () => state.workToday?.live?.last || state.workStamps?.[0] || null;
const syncTime = () => {
  clockAnchor = { server:Date.parse(state?.workToday?.now), sampled:performance.now() };
};
const workStatusText = (last) => workStatus(last) === 'out' ? (last ? 'Ausgestempelt' : 'Nicht eingestempelt') :
  workStatus(last) === 'paused' ? 'In Pause' : 'Eingestempelt';
function liveWorkMetrics(wholeShift = false) {
  return projectWorkLive(state.workToday,performance.now() - clockAnchor.sampled,
    state.workPausePlan?.dueAt,wholeShift);
}
function workClock() {
  const last = activeWork(), status = workStatus(last), day = state.workToday?.day;
  const pending = workPending?.owner === state.user.id;
  const place = status === 'out' ? '—' : workPlaces[last.location];
  const controls = pending ? btn('Speicherstatus prüfen','workStamp','retry','primary','trip') :
    status === 'out' ? field('Arbeitsort','<select id="work-location"><option value="office">Büro</option><option value="field">Außendienst</option></select>') +
      btn('Kommen','workStamp','arrive','primary','trip') :
    row((status === 'paused' ? btn('Pause beenden','workStamp','resume','primary','trip') :
      btn('Pause beginnen','workStamp','pause','primary','trip') +
      btn(last.location === 'office' ? 'In den Außendienst' : 'Ins Büro','workStamp','location')) +
      btn('Gehen','workCheckout','','','exit'));
  const t = liveWorkMetrics(), plan = state.workPausePlan;
  const metric = (label,key) => '<div><dt>' + label + '</dt><dd data-work-metric="' + key + '">' + clockText(t[key]) + '</dd></div>';
  const metricStatic = (label,value) => '<div><dt>' + label + '</dt><dd>' + esc(value) + '</dd></div>';
  return panel('Meine Arbeitszeit',
    '<div class="work-clock"><div class="clock-display work-live"><time data-work-metric="working">' + clockText(t.working) +
    '</time><small>Nettoarbeit heute · Berliner Zeit</small></div><dl class="work-facts">' +
    metric('Brutto heute','gross') + metric('Manuelle Pause','manualPause') + metric('Automatisch geplant','automaticPause') +
    metricStatic('Arbeitsbeginn',when(state.workToday?.live?.start || day?.start)) + metricStatic('Arbeitsort',place) + '</dl>' +
    (status === 'paused' ? '<p class="notice">Pause läuft seit <strong data-work-metric="pause">' + clockText(t.pause) +
      '</strong>' + (last.automatic ? ' · automatisch geplant' : '') + '.</p>' : '') +
    (plan ? p((plan.phase === 'waiting' ? 'Geplanter Pausenbeginn: ' : 'Geplantes Pausenende: ') + when(plan.dueAt)) : '') +
    (day?.warnings || []).map((message) => '<p class="notice">' + esc(message) + '</p>').join('') +
    (pending ? '<p class="error">Speicherstatus unklar. Bitte prüfe die Serverbestätigung.</p>' : '') +
    '<p class="muted" data-work-connection></p>' + controls +
    row(btn('Wochenansicht','workEnter','calendar','small','week') + btn('Arbeitszeit öffnen','workEnter','live','small','trip')) +
    '</div>', '', '<span class="work-state">' + icon('trip') + badge(workStatusText(last), status === 'working' ? 'good' : status === 'paused' ? 'alert' : '') + '</span>');
}
let clockTimer, clockAnchor, workPending, clockUnavailable = false;
function paintDashboardClock() {
  clearTimeout(clockTimer);
  const values = root.querySelectorAll('[data-work-metric]');
  if (!values.length || document.hidden) return;
  const t = liveWorkMetrics();
  for (const node of values) node.textContent = clockText(t[node.dataset.workMetric]);
  for (const node of root.querySelectorAll('[data-work-connection]'))
    node.textContent = clockUnavailable ? 'Verbindung unterbrochen · letzter bestätigter Stand mit begrenzter Fortschreibung.' : '';
  clockTimer = setTimeout(paintDashboardClock,1000);
}
function showCheckout() {
  const metrics = liveWorkMetrics(true), last = activeWork(), form = document.createElement('dialog');
  form.className = 'image-dialog work-checkout';
  form.setAttribute('aria-label','Arbeitszeit abschließen');
  const serverEstimate = clockAnchor?.server + Math.max(0,performance.now() - clockAnchor?.sampled);
  form.innerHTML = '<h2>Arbeitszeit abschließen</h2>' +
    p('Beginn: ' + when(state.workToday?.live?.start) + ' · Voraussichtliches Ende: ' +
      (Number.isFinite(serverEstimate) ? when(serverEstimate) : 'bei Serverbestätigung')) +
    p('Schicht: ' + clockText(metrics.gross) + ' brutto · ' +
      clockText(metrics.manualPause + metrics.automaticPause) + ' Pause · ' + clockText(metrics.working) + ' netto') +
    p('Arbeitsorte der Schicht: ' + ((state.workToday?.live.shift?.locations || state.workToday?.day.locations || []).map((place) => workPlaces[place]).join(', ') || '—')) +
    (workStatus(last) === 'paused' ? '<p class="notice">Die laufende Pause endet zusammen mit der Arbeitszeit.</p>' : '') +
    (state.active ? '<p class="notice">Fahrzeug und Fahrt bleiben übernommen beziehungsweise geöffnet.</p>' : '') +
    '<form method="dialog" class="row"><button autofocus type="submit">Weiter arbeiten</button>' +
    btn('Arbeitszeit beenden','workStamp','leave','primary','exit') + '</form>';
  root.querySelector('main').append(form);
  form.addEventListener('close',() => { form.remove(); root.querySelector('[data-act=workCheckout]')?.focus(); },{once:true});
  form.showModal();
}
function vehicleNav(id = vehicleSectionScope) {
  const selectedVehicle = state.vehicles.find((v) => v.id === id);
  const list = ['bus', 'trip', 'material', 'damage'];
  return (
    '<nav class="mobile-vehicle-nav" aria-label="Fahrzeugbereiche" data-vehicle="' +
    esc(selectedVehicle?.id || '') +
    '">' +
    list
      .map((key) =>
        btn(
          key === 'bus' && selectedVehicle ? 'Details' : nav[key],
          'vehicleSection',
          key,
          page === key || (page === 'vehicle' && key === 'bus') ? 'on' : '',
          key,
        ),
      )
      .join('') +
    '</nav>'
  );
}
let workRefresh;
function refreshWorkClock() {
  clearTimeout(workRefresh);
  const clock = root.querySelector('.work-clock')?.closest('section');
  const owner = state?.user?.id;
  if (!clock || !owner || document.hidden) return;
  const due = state.workPausePlan?.dueAt ? Date.parse(state.workPausePlan.dueAt) - clockAnchor?.server : 30000;
  workRefresh = setTimeout(async () => {
    if (!clock.isConnected || document.hidden) return;
    if (root.querySelector('dialog[open]') || clock.querySelector('button:disabled')) return refreshWorkClock();
    try {
      const latest = demo ? demoState(role) : await api('state');
      if (!clock.isConnected || state.user?.id !== owner) return;
      if (latest.user?.id !== owner) {
        clockUnavailable = true;
        clock.querySelectorAll('button').forEach((button) => { button.disabled = true; });
        paintDashboardClock();
        return;
      }
      if (demo) latest.workToday = demoWorkToday(latest);
      const previous = state.workToday;
      const oldPlan = state.workPausePlan;
      state.workToday = latest.workToday;
      state.workPausePlan = latest.workPausePlan;
      state.workStamps = latest.workStamps;
      syncTime();
      clockUnavailable = false;
      if (previous?.live?.last?.at !== latest.workToday?.live?.last?.at ||
          previous?.day?.day !== latest.workToday?.day?.day ||
          oldPlan?.dueAt !== latest.workPausePlan?.dueAt ||
          String(previous?.day?.warnings) !== String(latest.workToday?.day?.warnings)) {
        const template = document.createElement('template');
        template.innerHTML = workClock();
        clock.replaceWith(template.content);
        workArea.updateTimeline();
      }
      paintDashboardClock();
    } catch { clockUnavailable = true; paintDashboardClock(); }
    refreshWorkClock();
  },Math.min(30000,Math.max(1200,Number.isFinite(due) ? due + 100 : 30000)));
}
function pauseSettingsPage() {
  const settings = state.workPause || defaultPause;
  formPage(
    'Arbeitszeit',
    p(
      'Plane einmal pro Arbeitsschicht eine automatische Pause. Wenn du vorher manuell eine Pause beginnst, entfällt die geplante Pause.',
    ) +
      form(
        check('enabled', 'Automatische Pause aktivieren', settings.enabled) +
          field(
            'Pause beginnt nach (Minuten ab Kommen)',
            input(
              'afterMinutes',
              settings.afterMinutes,
              'type="number" required min="1" max="1440" step="1"',
            ),
          ) +
          field(
            'Pausendauer (Minuten)',
            input(
              'durationMinutes',
              settings.durationMinutes,
              'type="number" required min="1" max="240" step="1"',
            ),
          ) +
          p(
            'Neue Zeiten gelten ab dem nächsten Kommen. Wenn du die Automatik ausschaltest, entfällt ein noch nicht gestarteter Pausentermin.',
          ),
        'Pauseneinstellungen speichern',
      ),
  );
  const cancel = root.querySelector('form button[data-act="cancel"]');
  cancel.dataset.act = 'profile';
  wire(
    'workPausePreferences',
    (fields) => ({
      enabled: fields.has('enabled'),
      afterMinutes: Number(fields.get('afterMinutes')),
      durationMinutes: Number(fields.get('durationMinutes')),
    }),
    'profile',
  );
}
function passwordInput(name, mode = 'new-password', required = true) {
  return input(
    name,
    '',
    'type="password" maxlength="128" autocomplete="' +
      mode +
      '"' +
      (mode === 'new-password' ? ' minlength="12"' : '') +
      (required ? ' required' : ''),
  );
}
function passwordPage(id) {
  const account = id && state.users.find((user) => user.id === id);
  if (id && (!admin() || !account)) return;
  const title = account ? 'Passwort setzen' : 'Passwort ändern';
  formPage(
    title,
    p(account ? account.name + ' · ' + account.email : state.user.name) +
      p(
        demo
          ? 'Verwende hier nur ein fiktives Passwort. Die Demo übernimmt keine Zugangsdaten.'
          : 'Nach dem Speichern wird das betroffene Konto auf allen Geräten abgemeldet.',
      ) +
      (account && !demo
        ? btn('Zurück zu Konten', 'passwordBack', 'admin', 'small')
        : '') +
      form(
        (!account && !demo
          ? field(
              'Aktuelles Passwort',
              passwordInput('current', 'current-password'),
            )
          : '') +
          field(
            'Neues Passwort',
            passwordInput('password'),
            'Mindestens 12 Zeichen',
          ) +
          field('Neues Passwort wiederholen', passwordInput('confirm')),
        demo ? 'Passwort prüfen' : 'Passwort speichern',
      ),
  );
  root.querySelector('form button[data-act="cancel"]').dataset.act =
    'passwordBack';
  root.querySelector('form button[data-act="passwordBack"]').dataset.val =
    account ? 'admin' : 'profile';
  bind(async (fields) => {
    const { current, password, confirm } = obj(fields);
    if (password !== confirm)
      throw Error('Die neuen Passwörter stimmen nicht überein.');
    if (demo) {
      page = account ? 'settings' : 'profile';
      notice = 'Beispielpasswort erfolgreich geprüft.';
    } else {
      const result = await api('action/setPassword', {
        id: account ? account.id : null,
        current,
        password,
        confirm,
      });
      if (result.reauthenticate) {
        state = { user: null };
        page = 'home';
        notice = 'Passwort gespeichert. Bitte erneut anmelden.';
      } else {
        page = 'settings';
        notice =
          'Passwort gespeichert. Das Konto kann sich mit dem neuen Passwort anmelden.';
      }
    }
    show();
  });
}
function dashboard() {
  const available = state.vehicles.filter((v) => !v.busy).length,
    open = state.damages.filter((d) => !d.closed),
    shortages = state.vehicles.flatMap((v) =>
      v.material.filter(missing).map((m) => [v, m]),
    );
  const stat = (label, count, help, i, dest, t = '') =>
    '<button type="button" class="stat" data-act="dashboardLink" data-val="' + dest + '"><span class="stat-head">' +
    tile(i, t) +
    '<span>' + label + '</span>' + icon('arrow') +
    '</span><b>' +
    count +
    '</b><small>' +
    help +
    '</small></button>';
  const signal = (i, a, b, vehicle) =>
    '<button type="button" class="signal signal-link" data-act="dashboardLink" data-val="' + i +
    '" data-vehicle="' + esc(vehicle) + '">' +
    tile(i, 'alert') +
    '<span class="signal-copy"><strong>' +
    esc(a) +
    '</strong><small>' + esc(b) + '</small></span>' + icon('arrow') + '</button>';
  return (
    '<div class="stats">' +
    stat('Verfügbare Busse', available, 'Zur Übernahme bereit', 'bus', 'available', 'good') +
    stat(
      'Übernommene Busse',
      state.vehicles.length - available,
      'Aktuell in Nutzung',
      'trip',
      'busy',
    ) +
    stat(
      'Offene Schäden',
      open.length,
      'In der Fahrzeugflotte',
      'damage',
      'damage',
      'alert',
    ) +
    stat(
      'Busse mit Fehlbestand',
      new Set(shortages.map(([v]) => v.id)).size,
      'Abweichung vom Soll',
      'material',
      'shortages',
      'alert',
    ) +
    '</div><div class="dashboard' + (state.active ? ' active-vehicle' : '') + '"><div class="stack mobile-fleet-area">' +
    panel(
      'Fahrzeugflotte',
      search(),
      'Kennzeichen eingeben oder Fahrzeug auswählen',
    ) +
    panel(
      'Letzte Fahrten',
      state.trips.length ? tripTable(state.trips.slice(0, 4)) :
        empty('trip', 'Noch keine Fahrten', 'Gespeicherte Fahrten werden hier angezeigt.'),
      'Fahrtzeiten in Europe/Berlin',
      btn('Alle Fahrten', 'nav', 'trip', 'small'),
    ) +
    '</div><div class="stack right mobile-work-area">' +
    current() +
    workClock() +
    panel(
      'Offene Hinweise',
      open
        .slice(0, 3)
        .map((d) =>
          signal(
            'damage',
            d.description,
            state.vehicles.find((v) => v.id === d.vehicle)?.name +
              ' · Offener Schaden',
            d.vehicle,
          ),
        )
        .join('') +
        shortages
          .slice(0, 3)
          .map(([v, m]) => signal('material', m.name, v.name + ' · ' + diff(m), v.id))
          .join('') || p('Alles in Ordnung.'),
      'Material und Fahrzeugzustand',
    ) +
    '</div></div>'
  );
}
function details() {
  const v = bus(),
    open = state.damages.filter((d) => d.vehicle === v.id && !d.closed),
    recent = state.trips.filter((t) => t.vehicle === v.id).slice(0, 5),
    own = state.active?.vehicle === v.id;
  return (
    panel(
      'Fahrzeugstatus',
      '<dl class="vehicle-facts"><div><dt>Kennzeichen</dt><dd>' + esc(v.plate) +
      '</dd></div><div><dt>Modell</dt><dd>' + esc(v.model || 'Nicht hinterlegt') +
      '</dd></div><div><dt>Letzter bestätigter Stand</dt><dd>' + km(v.last) +
      '</dd></div><div><dt>Letzte Rückgabe</dt><dd>' + when(v.returned) +
      '</dd></div></dl>' + row(
        (!v.busy && !state.active
          ? btn('Bus übernehmen', 'take', '', 'primary', 'bus')
          : '') +
          (own ? (state.active.trip
            ? btn('Fahrt beenden', 'end', '', 'primary', 'trip')
            : btn('Fahrt starten', 'start', '', 'primary', 'trip') +
              btn('Bus zurückgeben', 'return', '', '', 'bus')) : '') +
          btn('Schaden melden', 'report', '', '', 'damage') +
          btn('Bestandsaufnahme', 'inventory', v.id) +
          (admin()
            ? btn('Bearbeiten', 'saveVehicle', v.id) +
              btn('Soll-Liste', 'saveMaterial', v.id) +
              btn('QR-Code drucken', 'qr')
            : ''),
      ),
      '',
      status(v),
    ) +
    '<div class="detail-grid">' + panel(
      'Letzter bestätigter Rückgabezustand',
      v.photos?.length ? photos(v.photos) : p('Keine Rückgabefotos vorhanden.'),
      v.returned ? when(v.returned) : '',
    ) + panel('Offene Schäden',
        open.length ? open
          .map(
            (d) =>
              '<div class="signal">' +
              tile('damage', 'alert') +
              '<div><h3>' +
              esc(d.description) +
              '</h3>' +
              p(d.place) +
              photos(d.photos) +
              '</div></div>',
          )
          .join('') : p('Keine offenen Schäden.'),
    ) + '</div>' +
    panel('Materialübersicht', material(v)) +
    panel('Letzte Fahrten', recent.length ? tripTable(recent) : p('Keine Fahrten verfügbar.'), '',
      '<div data-vehicle="' + esc(v.id) + '">' + btn('Alle Fahrten', 'vehicleSection', 'trip') + '</div>') +
    (admin()
      ? panel(
          'Fahrzeughistorie',
          state.returns
            .filter((r) => r.vehicle === v.id)
            .map(
              (r) =>
                '<details><summary>' +
                when(r.end) +
                ' · ' +
                km(r.endKm - r.startKm) +
                '</summary>' +
                p(km(r.startKm) + ' bis ' + km(r.endKm)) +
                photos(r.photos) +
                photos(
                  [r.startCondition, r.startOdo, r.endOdo].filter(Boolean),
                ) +
                material({ material: r.material }) +
                btn('Kilometer korrigieren', 'correctKm', r.id) +
                '</details>',
            )
            .join('') || p('Noch keine abgeschlossenen Rückgaben.'),
        )
      : '')
  );
}
function damageOverview() {
  const visible = state.damages.filter((d) =>
    (!vehicleSectionScope || d.vehicle === vehicleSectionScope) &&
    (!damageStatus || Boolean(d.closed) === (damageStatus === 'closed')));
  const filters = '<div class="panel filter-strip">' +
    field('Status', '<select id="damage-status">' + optionList([
      ['', 'Alle Schäden'], ['open', 'Offene Schäden'],
      ...(admin() ? [['closed', 'Erledigte Schäden']] : []),
    ], damageStatus) + '</select>') +
    field('Fahrzeug', '<select id="damage-vehicle">' + optionList([
      ['', 'Alle Fahrzeuge'], ...state.vehicles.map((v) => [v.id, v.name + ' · ' + v.plate]),
    ], vehicleSectionScope || '') + '</select>') + p(visible.length + ' Treffer') + '</div>';
  const cards = visible.map((d) => {
    const vehicle = state.vehicles.find((v) => v.id === d.vehicle);
    const images = d.photos.map((url, index) => {
      const alt = 'Schadensfoto ' + (index + 1) + ' · ' + (vehicle?.name || d.place) + ' · ' + d.description;
      return '<button type="button" class="damage-image" data-act="viewDamagePhoto" aria-label="' +
        esc('Vergrößern: ' + alt) + '"><img loading="lazy" src="' + esc(url) +
        '" alt="' + esc(alt) + '"></button>';
    }).join('');
    return '<article class="panel damage-card"><header class="panel-head"><div><p class="muted">' +
      esc(vehicle?.name || 'Fahrzeug') + '</p><h2>' + esc(d.description) + '</h2></div>' +
      badge(d.closed ? 'Erledigt' : 'Offen', d.closed ? 'good' : 'alert') + '</header>' +
      '<dl class="damage-meta"><div><dt>Position</dt><dd>' + esc(d.place || 'Nicht dokumentiert') +
      '</dd></div><div><dt>Gemeldet am</dt><dd>' + when(d.created) + '</dd></div></dl>' +
      (images ? '<div class="damage-gallery">' + images + '</div>' : p('Keine Fotos vorhanden.')) +
      (admin() && !d.closed ? row(btn('Bearbeiten', 'saveDamage', d.id) +
        btn('Als erledigt markieren', 'closeDamage', d.id)) : '') + '</article>';
  });
  return filters + (cards.length ? '<div class="damage-grid">' + cards.join('') + '</div>' :
    '<section class="panel">' + empty('damage', 'Keine Schäden für diese Auswahl', 'Wähle einen anderen Status oder ein anderes Fahrzeug.') + '</section>');
}
function show() {
  clearTimeout(workRefresh);
  clearTimeout(clockTimer);
  applyLook(state?.user ? look() : { ...defaultLook, mode: loginMode });
  if (!state?.user) return login();
  if (page === 'profile') return profilePage();
  if (page === 'week') { page = 'work'; workArea.open('calendar'); }
  if (page === 'work') return workArea.render();
  if (page === 'home') {
    shell(
      'Übersicht',
      'Fahrzeuge, laufende Fahrten und offene Hinweise im Blick.',
      dashboard(),
    );
    paintDashboardClock();
    return refreshWorkClock();
  }
  if (page === 'bus')
    return shell(
      'Fahrzeuge',
      state.vehicles.length + (state.vehicles.length === 1 ? ' sichtbares Fahrzeug' : ' sichtbare Fahrzeuge'),
      vehicleNav(null) +
        panel(
          'Fahrzeugflotte',
          search(true),
          'Letzte drei oder vier Ziffern genügen.',
        ),
      admin() ? btn('Fahrzeug anlegen', 'saveVehicle', '', 'primary', 'plus') : '',
    );
  if (page === 'vehicle' && bus())
    return shell(
      bus().name,
      'Fahrzeugdetails · ' + bus().plate,
      vehicleNav(selected) + details(),
    );
  if (page === 'trip') {
    const rows = trips(),
      label = (j) => j.number + ' · ' + j.name;
    const filters =
      '<form id="filters" class="formgrid">' +
      field('Startdatum', input('from', filter.from, 'type="date"')) +
      field('Enddatum', input('to', filter.to, 'type="date"')) +
      field('Fahrzeug', options(state.vehicles, 'vehicle', 'Alle Fahrzeuge')) +
      (admin()
        ? field(
            'Mitarbeiter/in',
            options(state.users, 'driver', 'Alle Mitarbeitenden'),
          )
        : '') +
      field('Auftrag', options(state.jobs, 'job', 'Alle Aufträge', label)) +
      '<div class="row filter-actions"><button class="primary">Filter anwenden</button>' +
      btn('Filter zurücksetzen', 'resetTripFilters') + '</div><p class="error" role="alert"></p></form>';
    const totals = admin()
      ? state.jobs
          .map((j) => {
            const n = rows
              .filter((t) => t.job === j.id && t.end)
              .reduce(
                (s, t) => s + (Date.parse(t.end) - Date.parse(t.start)) / 60000,
                0,
              );
            return n
              ? p(label(j) + ' · ' + number.format(Math.round(n)) + ' Min.')
              : '';
          })
          .join('')
      : '';
    return shell(
      'Fahrten',
      admin() ? 'Fahrtenbuch und Auftragszeiten.' : 'Meine Fahrten.',
      vehicleNav(vehicleSectionScope || filter.vehicle) +
        panel(
          'Fahrtenbuch',
          btn('Filter öffnen', 'mobileTripFilters', '', 'mobile-action', 'settings') + filters + tripResults(rows),
        ) +
        (totals ? panel('Dauer pro Auftrag', totals) : ''),
      admin() ? btn('CSV exportieren', 'csv') : '',
    );
  }
  if (page === 'material')
    return shell(
      'Material',
      'Soll und zuletzt bestätigter Bestand je Fahrzeug.',
      vehicleNav() +
        (materialShortages ? '<div class="row">' + badge('Nur Fahrzeuge mit Fehlbestand', 'alert') +
          btn('Alle Bestände', 'nav', 'material') + '</div>' : '') +
        (state.vehicles
          .filter((v) => (!vehicleSectionScope || v.id === vehicleSectionScope) &&
            (!materialShortages || v.material.some(missing)))
          .map((v) =>
            panel(
              v.name,
              material(v),
              v.plate,
              row(
                btn('Bestandsaufnahme', 'inventory', v.id) +
                  (admin() ? btn('Soll-Liste', 'saveMaterial', v.id) : ''),
              ),
            ),
          )
          .join('') || '<section class="panel">' + empty('material', 'Keine Fahrzeuge für diese Auswahl') + '</section>') +
        (demo && !vehicleSectionScope && !materialShortages
          ? panel(
              'Büroausrüstung',
              p('Tachymeter · GNSS-Empfänger'),
              'Beispieldaten für den Standort',
            )
          : ''),
    );
  if (page === 'damage')
    return shell(
      'Schäden',
      'Fahrzeugschäden dokumentieren und nachverfolgen.',
      vehicleNav() + damageOverview(),
    );
  if (page === 'settings' && admin()) return settings();
  page = 'home';
  show();
}
const demoPassword = 'Werkraum-Demo';
function rememberedEmail(email, remember) {
  const key = demo ? 'werkraum-demo-email' : 'werkraum-login-email';
  try {
    if (email === undefined) return localStorage.getItem(key) || '';
    if (remember) localStorage.setItem(key, email);
    else localStorage.removeItem(key);
  } catch {
    // Browser storage is optional for sign-in.
    return '';
  }
}
function login() {
  const stored = rememberedEmail();
  const examples = demo
    ? '<section class="login-examples" aria-label="Demo-Zugänge">' +
      p(
        'Fiktive Demo-Zugänge. Wähle ein Beispielkonto, um die Felder auszufüllen.',
      ) +
      row(
        btn('Demo-Team einsetzen', 'demoFill', 'employee', 'small') +
          btn('Demo-Admin einsetzen', 'demoFill', 'admin', 'small'),
      ) +
      '</section>'
    : config?.demo
      ? btn('Demo öffnen', 'demo')
      : '';
  root.innerHTML =
    '<div class="login-screen"><main class="panel login"><div class="login-brand">' +
    clockMark +
    '<div><h1>Zeiterfassung</h1><p class="muted">Fahrtenbuch</p></div>' +
    btn('Hell- oder Dunkelmodus', 'loginTheme', '', 'iconbutton', 'moon') + '</div>' +
    (notice ? '<p class="notice" role="status">' + esc(notice) + '</p>' : '') +
    (params.has('v')
      ? p('Nach der Anmeldung wird das ausgewählte Fahrzeug geöffnet.')
      : '') +
    '<h2 class="login-heading">Anmelden</h2>' +
    '<form data-save id="login-form" method="post" autocomplete="' +
    (demo ? 'off' : 'on') +
    '">' +
    field(
      'E-Mail',
      input(
        'email',
        stored,
        'type="email" required maxlength="240" autocomplete="' +
          (demo ? 'off' : 'username') +
          '" autocapitalize="none" spellcheck="false"',
      ),
    ) +
    field(
      'Passwort',
      input(
        'password',
        '',
        'type="password" required maxlength="128" autocomplete="' +
          (demo ? 'off' : 'current-password') +
          '"',
      ),
    ) +
    check('remember', 'E-Mail merken', Boolean(stored)) +
    '<p class="error" role="alert"></p><button class="primary" type="submit">Anmelden</button></form>' +
    examples +
    '</main></div>';
  bind(async (f) => {
    const email = f.get('email').trim().toLowerCase();
    const password = f.get('password');
    if (demo) {
      const account = sample.users.find((item) => item.email === email);
      if (!account || password !== demoPassword)
        throw Error('E-Mail oder Demo-Passwort stimmt nicht.');
      sessionStorage.werkraumDemoAccount = account.id;
    } else {
      await api('login', { email, password });
    }
    rememberedEmail(email, f.has('remember'));
    await load();
    page = 'home';
    notice = '';
    routeQR();
    show();
  });
}
function routeQR() {
  const q = new URLSearchParams(location.search).get('v');
  if (!q || !state.user) return;
  const v = state.vehicles.find((v) => v.qr === q);
  if (v) {
    selected = v.id;
    page = 'vehicle';
  } else notice = 'Dieser QR-Code gehört zu keinem freigegebenen Fahrzeug.';
}
const formPage = (title, body) => {
  shell(title, '', '<section class="panel details form-surface">' + body + '</section>');
  root.querySelector('h1')?.focus();
};
function bind(fn) {
  const node = root.querySelector('form[data-save]'),
    key = uid();
  node.onsubmit = async (e) => {
    e.preventDefault();
    const b = node.querySelector('[type=submit]'),
      err = node.querySelector('.error');
    if (b.disabled) return;
    b.disabled = true;
    b.setAttribute('aria-busy', 'true');
    const label = b.textContent;
    b.textContent = 'Wird verarbeitet …';
    err.textContent = '';
    try {
      await fn(new FormData(node), node, key);
    } catch (e) {
      err.textContent = e.message;
      b.disabled = false;
      b.removeAttribute('aria-busy');
      b.textContent = label;
      if (e.message.includes('Kilometerstand')) node.elements.km?.focus();
      else if (/Zeit|vor der Übernahme|nach dem Start/.test(e.message))
        node.elements.time?.focus();
    }
  };
}
function wire(action, fn, next = 'home') {
  const form = root.querySelector('form[data-save]');
  if (form.querySelector('[data-step]')) {
    const vehicle = bus();
    const operation = { take: 'Fahrzeug übernehmen', return: 'Fahrzeug zurückgeben',
      inventory: 'Bestandsaufnahme speichern' }[action];
    form.querySelector('[type=submit]').textContent = operation;
    vehicleWizard = mountWizard(form, {
      vehicle, operation, account: state.user.id, key: uid(),
      payload: fn,
      relevant(condition, node) {
        if (condition === 'odometer') return !node.querySelector('#odo-discrepancy').hidden;
        if (condition === 'material') return node.elements.material.value === 'change';
        return node.elements.damageToggle.checked;
      },
      overview(node) {
        const result = node.querySelector('#return-summary')?.textContent || operation;
        const shortages = node.elements.material?.value === 'none'
          ? vehicle.material.filter(missing).map((item) => item.name + ' · ' + diff(item)) : [];
        return [result, ...shortages].join(' · ');
      },
      async refresh(account) {
        if (demo) {
          if (sessionStorage.werkraumDemoAccount !== account)
            throw Error('Das Demokonto wurde gewechselt. Öffne den Vorgang erneut.');
          return;
        }
        const fresh = await api('state');
        if (!fresh.user || fresh.user.id !== account)
          throw Object.assign(Error('Die Sitzung ist abgelaufen oder das Konto wurde gewechselt. Öffne die Anmeldung in einem anderen Reiter, bevor du den Status erneut prüfst.'), { status: 401 });
      },
      save: (payload, key) => save(action, payload, key),
      done() {
        vehicleWizard = undefined;
        page = next;
        show();
        root.querySelector('h1')?.focus();
        window.scrollTo(0, 0);
      },
      cancel() {
        vehicleWizard = undefined;
        page = bus() ? 'vehicle' : 'home';
        show();
        root.querySelector('h1')?.focus();
      },
    });
    return;
  }
  bind(async (f, n, key) => {
    await save(action, fn(f, n), key);
    page = next;
    show();
    window.scrollTo(0, 0);
  });
}
function file(label, k, required = false, logo = false) {
  return (
    '<div class="photo-input" data-required="' + required + '" data-photo="' +
    esc(k) +
    '">' +
    field(
      label + (required ? ' · Pflicht' : ''),
      '<input type="file" accept="' +
        (logo ? 'image/png' : 'image/jpeg,image/png,image/webp') +
        '" ' +
        (logo ? '' : 'capture="environment"') +
        '>',
    ) +
    '<div class="photo-status muted" role="status">' +
    (required ? 'Foto auswählen' : 'Optional') +
    '</div><div class="photo-preview"></div>' +
    row(
      (demo && !logo ? btn('Beispielfoto verwenden', 'example') : '') +
        btn('Erneut hochladen', 'retry'),
    ) +
    '</div>'
  );
}
function markPhoto(n, url, txt) {
  n.url = url;
  n.querySelector('.photo-preview').innerHTML =
    '<img class="photo" alt="Fotovorschau" src="' + esc(url) + '">';
  n.querySelector('.photo-status').textContent = txt;
}
async function upload(n) {
  if (!n.file || n.uploading) return;
  n.uploading = true;
  const picker = n.querySelector('input');
  picker.disabled = true;
  n.classList.remove('failed');
  n.url = null;
  n.key ??= uid();
  const s = n.querySelector('.photo-status');
  s.textContent = 'Wird geladen …';
  try {
    if (n.file.size > 8 * 1024 * 1024)
      throw new Error('Höchstens 8 MB je Bild.');
    const data = await new Promise((ok, no) => {
      const r = new FileReader();
      r.onload = () => ok(r.result);
      r.onerror = () => no(new Error('Die Datei konnte nicht gelesen werden.'));
      r.readAsDataURL(n.file);
    });
    markPhoto(n, data, 'Vorschau · Upload läuft');
    n.url = null;
    const url = demo
      ? data
      : (
          await api('upload', {
            data,
            key: n.key,
            kind: n.dataset.photo === 'logo' ? 'logo' : 'photo',
          })
        ).url;
    markPhoto(
      n,
      url,
      demo
        ? 'Beispielbild bereit'
        : 'Bild bereit · Formular noch nicht gespeichert',
    );
  } catch (e) {
    n.classList.add('failed');
    s.textContent = e.message + ' Bitte dieses Bild erneut hochladen.';
  } finally {
    n.uploading = false;
    picker.disabled = false;
  }
}
function uploaded(n, k, required = false) {
  const slot = [...n.querySelectorAll('[data-photo]')].find(
    (x) => x.dataset.photo === k,
  );
  if (slot?.uploading || ((required || slot?.file) && !slot?.url)) {
    slot?.querySelector('input').focus();
    throw new Error('Bitte das Foto „' + k + '“ hochladen.');
  }
  return slot?.url || null;
}
const ex = (n) => {
  if (n.uploading) return;
  n.classList.remove('failed');
  n.file = null;
  n.querySelector('input').value = '';
  markPhoto(n, '/example.png', 'Beispielfoto bereit');
};
const num = (key, value = '', opt = '') =>
  input(
    key,
    value,
    'type="number" min="0" step="1" inputmode="numeric" ' +
      (opt.includes('max=') ? '' : 'max="9999999" ') +
      opt,
  );
const timeField = (kind) =>
  field(
    {
      take: 'Übernahmezeit',
      start: 'Einstempelzeit',
      end: 'Ausstempelzeit',
      return: 'Rückgabezeit',
    }[kind] + ' · Datum und Uhrzeit (Berlin)',
    input('time', dateInput(Date.now()), 'type="datetime-local" required'),
    'Vorausgefüllt mit der aktuellen Zeit. Du kannst Datum und Uhrzeit ändern.',
  ) +
  row(
    btn('Aktuelle Zeit verwenden', 'timeNow', '', 'small') +
      (demo
        ? btn('Beispielzeit übernehmen', 'timeExample', kind, 'small')
        : ''),
  );
const time = (f, n) =>
  n.elements.time.dataset.manual === 'yes'
    ? berlinInput(f.get('time'))
    : demo
      ? new Date().toISOString()
      : null;
const jobName = (j) => j.number + ' · ' + j.name;
function jobField(id) {
  const j = state.jobs.find((x) => x.id === id);
  return field(
    'Auftrag (optional)',
    input(
      'job',
      j ? jobName(j) : '',
      'list="jobs" autocomplete="off" placeholder="Auftragsnummer oder -name"',
    ) +
      '<datalist id="jobs">' +
      state.jobs
        .map((j) => '<option value="' + esc(jobName(j)) + '"></option>')
        .join('') +
      '</datalist>',
  );
}
function job(f) {
  const q = f.get('job').trim().toLowerCase();
  if (!q) return null;
  const m = state.jobs.filter((j) => jobName(j).toLowerCase().includes(q));
  if (m.length !== 1)
    throw new Error('Bitte einen eindeutigen Auftrag auswählen.');
  return m[0].id;
}

const value = (f, k) => String(f.get(k) || '').trim(),
  obj = (f) => Object.fromEntries(f);
const damageFields = (d = {}) =>
  field('Betroffene Stelle', input('place', d.place || '', 'maxlength="120"')) +
  field(
    'Beschreibung',
    '<textarea name="description" maxlength="1000">' +
      esc(d.description || '') +
      '</textarea>',
  ) +
  file('Schadensfoto', 'damagePhoto');
const check = (k, label, on) =>
  '<label class="row"><input type="checkbox" name="' +
  esc(k) +
  '" ' +
  (on ? 'checked' : '') +
  '>' +
  esc(label) +
  '</label>';
const required = 'required maxlength="120"',
  reason = () =>
    field('Grund', input('reason', '', 'required maxlength="500"'));
const standard = ['Außen', 'Laderaum', 'Materialschubladen'];
function step(id, label, body, condition = '', symbol = 'list') {
  return '<section data-step="' + esc(id) + '" data-label="' + esc(label) +
    '" data-when="' + esc(condition) + '">' + tile(symbol) + body + '</section>';
}
function damageSteps(materialReference = '') {
  return step('damage-choice', 'Schaden melden', check('damageToggle', 'Schaden melden', false) +
    (materialReference ? '<details><summary>Materialliste ansehen</summary>' + materialReference + '</details>' : ''), '', 'damage') +
    step('damage-location', 'Betroffene Stelle', field('Betroffene Stelle',
      input('place', '', 'required maxlength="120"')), 'damage', 'damage') +
    step('damage-description', 'Beschreibung', field('Beschreibung',
      '<textarea name="description" required maxlength="1000"></textarea>'), 'damage', 'damage') +
    step('damage-photo', 'Schadensfoto', file('Schadensfoto', 'damagePhoto'), 'damage', 'damage');
}
function edit(action, key) {
  const a = state.active;
  if (['start', 'end', 'return'].includes(action)) selected = a.vehicle;
  if (['inventory', 'saveMaterial'].includes(action)) selected = key;
  const v = bus();
  const odo = (hint) =>
    step('odometer', 'Kilometerstand am Tacho', field('Kilometerstand am Tacho',
      num('km', '', 'required data-unit="km"'), hint) + p('Einheit: Kilometer'), '', 'bus') +
    step('odometer-reason', 'Begründung bei abweichendem Stand',
    '<div id="odo-discrepancy" hidden>' +
    field(
      'Begründung bei abweichendem Stand',
      input('reason', '', 'maxlength="500"'),
    ) +
    '<p class="muted" id="odo-comparison" aria-live="polite"></p></div>', 'odometer', 'bus') +
    step('odometer-photo', 'Tachofoto', file('Tachofoto', 'odo'), '', 'bus');
  if (action === 'take') {
    formPage(
      'Bus übernehmen',
      form(
        odo('Letzte Rückgabe: ' + km(v.last)) +
          step('condition-photo', 'Zustandsfoto', file('Zustandsfoto', 'takeCondition'), '', 'bus') +
          damageSteps(material(v)) +
          step('timestamp', 'Übernahmezeit', timeField(action), '', 'trip'),
        'Übernahme bestätigen',
      ),
    );
    wire(action, (f, n) => ({
      vehicle: v.id,
      km: Number(f.get('km')),
      reason: value(f, 'reason'),
      odo: uploaded(n, 'odo'),
      condition: uploaded(n, 'takeCondition'),
      time: time(f, n),
      damage: embedded(f, n),
    }));
    return;
  }
  if (action === 'start' || action === 'end') {
    const title = action === 'start' ? 'Fahrt starten' : 'Fahrt beenden';
    formPage(
      title,
      form(
        p(v.name + ' · ' + v.plate) +
          p(
            action === 'start'
              ? 'Mit „Fahrt starten“ stempelst du für diese Fahrt ein.'
              : 'Mit „Fahrt speichern“ stempelst du aus.',
          ) +
          jobField(a.trip?.job) +
          timeField(action),
        action === 'start' ? title : 'Fahrt speichern',
      ),
    );
    wire(action, (f, n) => ({ use: a.id, job: job(f), time: time(f, n) }));
    return;
  }
  if (action === 'return') {
    const slots = [
      ...new Set([
        ...standard,
        ...v.requirements,
        'Zusätzliches Foto',
        'Weiteres Foto',
      ]),
    ];
    const changes = v.material
      .map(
        (m, i) => step('material:' + m.name, m.name,
          '<div class="inventory-row" data-return-item="' +
          i +
          '"><div class="formgrid">' +
          field(
            m.name + ' · Ist-Anzahl',
            num(
              'm' + i,
              '',
              'placeholder="' +
                esc(
                  m.qty == null ? 'Noch nicht erfasst' : m.qty + ' ' + m.unit,
                ) +
                '"',
            ),
          ) +
          field('Zustand', input('s' + i, m.state || '', 'maxlength="120"')) +
          '</div><p class="inventory-delta muted" aria-live="polite">' +
          esc(materialDelta(m.qty, m.target ?? m.suggestedTarget, m.unit)) +
          '</p></div>', 'material', 'material'),
      )
      .join('');
    formPage(
      'Bus zurückgeben',
      form(
        odo('Übernahme: ' + km(a.km)) +
          slots.map((s, index) => step('photo:' + s, s,
            (demo && index === 0 ? btn('Alle Pflichtfotos als Beispiel verwenden', 'allPhotos') : '') +
            file(s, s, v.requirements.includes(s)), '', 'bus')).join('') +
          step('material-choice', 'Material bei Rückgabe',
          '<div class="wizard-deficit">' +
          v.material
            .filter(missing)
            .map((m) => p(m.name + ' · ' + diff(m)))
            .join('') + '</div>' +
          field(
            'Material bei Rückgabe',
            '<select name="material"><option value="none">Keine Änderungen</option><option value="change">Materialänderung erfassen</option></select>',
          ), '', 'material') +
          changes + damageSteps() +
          step('timestamp', 'Rückgabezeit', timeField(action), '', 'trip') +
          '<p hidden class="summary" id="return-summary">Zusammenfassung · Übernahme bei ' +
          km(a.km) +
          '.</p>',
        'Rückgabe bestätigen',
      ),
    );
    wire(
      action,
      (f, n) => ({
        use: a.id,
        vehicle: v.id,
        km: Number(f.get('km')),
        reason: value(f, 'reason'),
        odo: uploaded(n, 'odo'),
        time: time(f, n),
        photos: Object.fromEntries(
          slots
            .map((s) => [s, uploaded(n, s, v.requirements.includes(s))])
            .filter(([, u]) => u),
        ),
        changes:
          f.get('material') === 'change'
            ? v.material.flatMap((m, i) => {
                const q = value(f, 'm' + i),
                  s = value(f, 's' + i);
                return q || s !== (m.state || '')
                  ? [{ name: m.name, qty: q ? Number(q) : m.qty, state: s }]
                  : [];
              })
            : [],
        damage: embedded(f, n),
      }),
      'vehicle',
    );
    return;
  }
  if (action === 'report' || action === 'saveDamage') {
    const d = state.damages.find((x) => x.id === key) || {};
    formPage(
      action === 'report' ? 'Schaden melden' : 'Schaden bearbeiten',
      form(damageFields(d), 'Schaden speichern'),
    );
    wire(
      action === 'report' ? 'damage' : action,
      (f, n) => ({ id: d.id, vehicle: v?.id, ...damageValues(f, n) }),
      action === 'report' ? 'vehicle' : 'damage',
    );
    return;
  }
  if (action === 'inventory' || action === 'saveMaterial') {
    const target = action === 'saveMaterial',
      editable = target || !v.material.some((m) => m.target != null);
    const item = (m = {}) =>
      '<div class="inventory-row"' + (target ? '' : ' data-step="' +
        esc(m.name ? 'item:' + m.name : 'new:' + uid()) + '"') + '>' +
      (target ? '' : tile('material')) + '<div class="formgrid">' +
      field(
        'Artikel',
        input('name', m.name, editable ? 'maxlength="120"' : 'readonly'),
      ) +
      field(
        'Einheit',
        input(
          'unit',
          m.unit ?? 'Stk.',
          editable ? 'maxlength="30"' : 'readonly',
        ),
      ) +
      field('Ist-Anzahl', num('qty', m.qty, 'max="1000000"')) +
      field(
        editable && !target ? 'Soll-Anzahl (Vorschlag)' : 'Soll-Anzahl',
        num(
          'target',
          m.target ?? m.suggestedTarget,
          editable ? 'max="1000000"' : 'readonly',
        ),
      ) +
      field('Zustand', input('state', m.state, 'maxlength="120"')) +
      '</div><p class="inventory-delta muted" aria-live="polite">' +
      esc(materialDelta(m.qty, m.target ?? m.suggestedTarget, m.unit)) +
      '</p></div>';
    formPage(
      target ? 'Soll-Liste bearbeiten' : 'Bestandsaufnahme',
      form(
        '<h2>' +
          esc(v.name) +
          '</h2>' +
          p(
            target
              ? 'Soll-Anzahl und gezählten Bestand festlegen.'
              : editable
                ? 'Zähle den vorhandenen Bestand. Eine Soll-Anzahl kannst du dem Büro vorschlagen.'
                : 'Trage die gezählte Ist-Anzahl ein. Die Soll-Anzahl kommt aus der bestätigten Liste.',
          ) +
          '<div id="inventory">' +
          (v.material.length ? v.material : [{}]).map(item).join('') +
          '</div><template id="item-template">' +
          item() +
          '</template>' +
          (editable ? btn('Artikel hinzufügen', 'addItem') : '') +
          (target
            ? '<details><summary>Vorlage von anderem Bus kopieren</summary>' +
              state.vehicles
                .filter((x) => x.id !== v.id)
                .map((x) => btn(x.name, 'copyMaterial', x.id))
                .join(' ') +
              '</details>'
            : ''),
        'Bestand bestätigen',
      ),
    );
    wire(
      action,
      (_, n) => ({
        vehicle: v.id,
        items: [...n.querySelectorAll('.inventory-row')]
          .map((r) => {
            const val = (k) =>
              r.querySelector('[name=' + k + ']')?.value.trim() || '';
            return {
              name: val('name'),
              unit: val('unit'),
              target: target
                ? val('target')
                  ? Number(val('target'))
                  : null
                : (v.material.find((m) => m.name === val('name'))?.target ??
                  null),
              suggestedTarget:
                !target && editable && val('target')
                  ? Number(val('target'))
                  : null,
              qty: val('qty') ? Number(val('qty')) : null,
              state: val('state'),
            };
          })
          .filter((x) => x.name),
      }),
      'material',
    );
    return;
  }
  let title,
    fields,
    next = 'settings',
    parse = (f) => ({ ...obj(f), id: key || null });
  if (action === 'saveVehicle') {
    const d = state.vehicles.find((x) => x.id === key) || {};
    title = 'Fahrzeug verwalten';
    next = 'bus';
    fields =
      field('Fahrzeugname', input('name', d.name, required)) +
      field('Kennzeichen', input('plate', d.plate, 'required maxlength="20"')) +
      field('Modell', input('model', d.model, 'maxlength="120"')) +
      '<h2>Pflichtaufnahmen</h2>' +
      standard
        .map((x) => check(x, x, !key || d.requirements.includes(x)))
        .join('');
    parse = (f) => ({
      id: key || null,
      name: value(f, 'name'),
      plate: value(f, 'plate'),
      model: value(f, 'model'),
      requirements: standard.filter((x) => f.has(x)),
    });
  }
  if (action === 'saveUser') {
    const d = state.users.find((x) => x.id === key) || {};
    title = 'Konto verwalten';
    fields =
      field('Name', input('name', d.name, required)) +
      field(
        'E-Mail',
        input('email', d.email, 'type="email" required maxlength="240"'),
      ) +
      (key
        ? ''
        : field('Startpasswort', passwordInput('password')) +
          field('Startpasswort wiederholen', passwordInput('confirm'))) +
      field(
        'Rolle',
        '<select name="role"><option value="employee">Mitarbeiter/in</option><option value="admin" ' +
          (d.role === 'admin' ? 'selected' : '') +
          '>Admin</option></select>',
      ) +
      check('disabled', 'Konto deaktiviert', d.disabled) +
      '<details><summary>Fahrzeugfreigaben für Mitarbeitende</summary>' +
      check(
        'scope',
        'Nur ausgewählte Fahrzeuge freigeben',
        Array.isArray(d.access),
      ) +
      state.vehicles
        .map((v) =>
          check(
            'access-' + v.id,
            v.name + ' · ' + v.plate,
            d.access?.includes(v.id),
          ),
        )
        .join('') +
      '</details>';
    parse = (f) => {
      const { confirm, ...data } = obj(f);
      if (!key && data.password !== confirm)
        throw Error('Die Startpasswörter stimmen nicht überein.');
      return {
        ...data,
        id: key || null,
        disabled: f.has('disabled'),
        access: f.has('scope')
          ? state.vehicles
              .filter((v) => f.has('access-' + v.id))
              .map((v) => v.id)
          : null,
      };
    };
  }
  if (action === 'saveJob') {
    const d = state.jobs.find((x) => x.id === key) || {};
    title = 'Auftrag verwalten';
    fields =
      field(
        'Auftragsnummer',
        input('number', d.number, 'required maxlength="40"'),
      ) +
      field('Auftragsname', input('name', d.name, 'required maxlength="160"'));
  }
  if (action === 'resolve') {
    title = 'Kilometerstand klären';
    fields = reason();
  }
  if (action === 'correctTrip') {
    const d = state.trips.find((x) => x.id === key);
    title = 'Fahrtzeiten korrigieren';
    next = 'trip';
    fields =
      field(
        'Start (Berlin)',
        input('start', dateInput(d.start), 'type="datetime-local" required'),
      ) +
      field(
        'Ende (Berlin)',
        input('end', dateInput(d.end), 'type="datetime-local" required'),
      ) +
      reason();
    parse = (f) => ({
      id: key,
      start: berlinInput(f.get('start')),
      end: berlinInput(f.get('end')),
      reason: value(f, 'reason'),
    });
  }
  if (action === 'correctKm') {
    const d = state.returns.find((x) => x.id === key);
    selected = d.vehicle;
    title = 'Kilometerstände korrigieren';
    next = 'vehicle';
    fields =
      field('Übernahme', num('startKm', d.startKm, 'required')) +
      field('Rückgabe', num('endKm', d.endKm, 'required')) +
      reason();
    parse = (f) => ({
      id: key,
      startKm: Number(f.get('startKm')),
      endKm: Number(f.get('endKm')),
      reason: value(f, 'reason'),
    });
  }
  formPage(title, form(fields));
  wire(action, parse, next);
}
function damageValues(f, n) {
  const place = value(f, 'place'),
    description = value(f, 'description');
  if (!place || !description)
    throw new Error('Bitte Stelle und Schadensbeschreibung eingeben.');
  return {
    place,
    description,
    photos: [uploaded(n, 'damagePhoto')].filter(Boolean),
  };
}
function embedded(f, n) {
  return f.has('damageToggle') ? damageValues(f, n) : null;
}
function settings() {
  const tabs = [
    ['logo', 'Erscheinungsbild'],
    ['users', 'Konten'],
    ['work', 'Arbeitszeiten'],
    ['jobs', 'Aufträge'],
    ['audit', 'Korrekturen'],
  ];
  const bar =
    '<nav class="panel settings-nav tabs" aria-label="Einstellungsbereiche">' +
    tabs.map(([k, l], index) => press(l, 'tab', k, tab === k,
      ['sun', 'settings', 'trip', 'list', 'damage'][index])).join('') +
    '</nav>';
  let body = '';
  if (tab === 'logo')
    body = panel('Persönliches Erscheinungsbild',
      row(btn('Darstellung und Farben', 'profile', 'appearance', '', 'sun')),
      'Hell, Dunkel oder System sowie Farbpaletten mit Live-Vorschau.') + panel(
      'Firmenlogo importieren',
      (state.logo
        ? '<img class="logo-preview" src="' +
          esc(state.logo) +
          '" alt="Aktuelles Firmenlogo">'
        : '') +
        form(
          file('PNG-Datei mit Transparenz', 'logo', true, true) +
            (state.logo ? btn('Logo entfernen', 'removeLogo', '', 'danger') : ''),
          'Logo speichern',
        ),
      'Das Logo erscheint auf hellen Flächen schwarz und auf dunklen weiß. Die Vorschau zeigt die Originaldatei.',
    );
  if (demo && tab === 'logo')
    body += panel('Beispieldaten', btn('Demo zurücksetzen', 'resetDemo', '', 'danger'));
  if (tab === 'users')
    body = panel(
      'Konten',
      state.users
        .map(
          (u) =>
            '<article class="account-item"><div class="profile-user">' + avatar(u.name) + '<div><h3>' +
            esc(u.name) +
            '</h3>' +
            p(
              u.email + ' · ' + roleLabel(u.role),
            ) +
            '</div>' + badge(u.disabled ? 'Deaktiviert' : 'Aktiv', u.disabled ? 'alert' : 'good') + '</div>' +
            row(
              btn('Bearbeiten', 'saveUser', u.id, 'small') +
                btn('Passwort setzen', 'setPassword', u.id, 'small'),
            ) +
            '</article>',
        )
        .join(''),
      '',
      btn('Konto anlegen', 'saveUser'),
    );
  if (tab === 'work')
    body = panel(
      'Arbeitszeiten im Team',
      row(btn('Mitarbeiterübersicht öffnen','workEnter','team','primary') +
        btn('Modelle und Regeln öffnen','workEnter','models')),
      'Zeiterfassung, Korrekturen und Berichte werden im Arbeitszeitbereich verwaltet.',
    );
  if (tab === 'jobs')
    body = panel(
      'Aufträge',
      table(
        ['Nummer', 'Name', ''],
        state.jobs.map((j) => [
          esc(j.number),
          esc(j.name),
          btn('Bearbeiten', 'saveJob', j.id),
        ]),
      ),
      '',
      btn('Auftrag anlegen', 'saveJob'),
    );
  if (tab === 'audit')
    body =
      panel(
        'Kilometerklärung',
        state.pending
          .filter((x) => !x.resolved)
          .map(
            (x) =>
              '<div class="vehicle"><div class="vehicle-info"><strong>' +
              esc(x.vehicleName + ' · ' + x.driverName) +
              '</strong>' +
              p(km(x.expected) + ' → ' + km(x.proposed) + ' · ' + x.reason) +
              '</div>' +
              btn('Klärung dokumentieren', 'resolve', x.id) +
              '</div>',
          )
          .join('') || p('Keine offenen Klärungen.'),
      ) +
      panel(
        'Protokoll',
        state.audits
          .map(
            (x) =>
              '<div class="signal"><div><strong>' +
              esc(x.reason) +
              '</strong>' +
              p(JSON.stringify(x.old) + ' → ' + JSON.stringify(x.new)) +
              p(when(x.at) + ' · ' + x.editor) +
              '</div></div>',
          )
          .join('') || p('Keine Korrekturen vorhanden.'),
      );
  shell('Einstellungen', 'Unternehmen und Zugänge verwalten.',
    '<div class="settings-layout">' + bar + '<div class="stack">' + body + '</div></div>');
  if (tab === 'logo')
    wire('logo', (_, n) => ({ url: uploaded(n, 'logo', true) }), 'settings');
}
function stop() {
  if (stream) {
    stream.getTracks().forEach((t) => t.stop());
    stream = null;
  }
}
async function scan() {
  formPage(
    'QR-Code scannen',
    p('Richte die Kamera auf den Fahrzeugcode.') +
      '<video playsinline muted></video><p class="error" role="alert"></p>' +
      row(
        btn('Kennzeichen eingeben', 'search') +
          (demo ? btn('Beispielcode von Bus 03 öffnen', 'vehicle', '03') : ''),
      ),
  );
  if (demo) return;
  const video = root.querySelector('video'),
    err = root.querySelector('.error');
  try {
    const detector =
      'BarcodeDetector' in window
        ? new BarcodeDetector({ formats: ['qr_code'] })
        : null;
    const decode = detector ? null : (await import('/vendor/jsqr.js')).default;
    const canvas = document.createElement('canvas'),
      ctx = canvas.getContext('2d', { willReadFrequently: true });
    const current = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
    });
    if (!video.isConnected) {
      current.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = current;
    video.srcObject = current;
    await video.play();
    while (stream === current && video.isConnected) {
      let raw;
      if (detector) raw = (await detector.detect(video))[0]?.rawValue;
      else if (video.videoWidth) {
        canvas.width = Math.min(640, video.videoWidth);
        canvas.height = Math.round(
          (video.videoHeight * canvas.width) / video.videoWidth,
        );
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        raw = decode(
          ctx.getImageData(0, 0, canvas.width, canvas.height).data,
          canvas.width,
          canvas.height,
        )?.data;
      }
      if (raw) {
        let q;
        try {
          q = new URL(raw).searchParams.get('v');
        } catch {}
        const v = state.vehicles.find((x) => x.qr === q);
        if (v) {
          stop();
          selected = v.id;
          page = 'vehicle';
          return show();
        }
        err.textContent = 'Unbekannter Fahrzeugcode.';
      }
      await new Promise((r) => setTimeout(r, 240));
    }
  } catch {
    stop();
    err.textContent =
      'Kamera nicht verfügbar. Verwende die Kennzeichensuche oder scanne mit der Kamera-App.';
  }
}
function csv() {
  const safe = (s) => {
    s = String(s ?? '');
    if (/^\s*[=+@-]/.test(s) || /^[\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  };
  const rows = [
    [
      'Fahrzeug',
      'Mitarbeiter/in',
      'Auftrag',
      'Start Berlin',
      'Ende Berlin',
      'Dauer Minuten',
    ],
    ...trips().map((t) => [
      t.vehicleName,
      t.driverName,
      t.jobName,
      when(t.start),
      t.end ? when(t.end) : '',
      t.end
        ? Math.round((Date.parse(t.end) - Date.parse(t.start)) / 60000)
        : '',
    ]),
  ];
  const url = URL.createObjectURL(
    new Blob(['\ufeff' + rows.map((r) => r.map(safe).join(';')).join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = 'werkraum-fahrten.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}
async function handle(b) {
  const { act: a, val: v } = b.dataset;
  if (a === 'loginTheme') {
    loginMode = quickMode();
    applyLook({ ...defaultLook, mode: loginMode });
    return;
  }
  if (vehicleWizard?.form.isConnected) {
    const wizard = vehicleWizard;
    if (a === 'cancel') return wizard.requestLeave(() => {
      vehicleWizard = undefined;
      page = 'vehicle';
      show();
      root.querySelector('h1')?.focus();
    });
    if (!wizard.form.contains(b) && !['theme', 'collapse'].includes(a)) {
      return wizard.requestLeave(() => {
        vehicleWizard = undefined;
        delete wizard.form.dataset.dirty;
        handle(b).catch((error) => { notice = error.message; show(); });
      });
    }
    if (['timeNow', 'timeExample', 'example', 'allPhotos'].includes(a)) wizard.markChanged();
  }
  const draft = root.querySelector('form[data-dirty]');
  if (draft && (!draft.contains(b) || ['cancel', 'passwordBack'].includes(a)) &&
      !['theme', 'collapse', 'viewDamagePhoto'].includes(a) && !confirm('Ungespeicherte Eingaben verwerfen?')) return;
  stop();
  if (a === 'viewDamagePhoto') {
    const image = b.querySelector('img').cloneNode();
    image.loading = 'eager';
    const dialog = document.createElement('dialog');
    dialog.className = 'image-dialog';
    dialog.setAttribute('aria-label', image.alt);
    dialog.innerHTML = '<div class="dialog-head"><h2>Schadensfoto</h2><form method="dialog"><button autofocus aria-label="Schadensfoto schließen">' + icon('close') + 'Schließen</button></form></div>';
    dialog.append(image);
    dialog.addEventListener('close', () => {
      dialog.remove();
      b.focus();
    }, { once: true });
    root.append(dialog);
    dialog.showModal();
    return;
  }
  if (a === 'mobileTripFilters') {
    const filterForm = root.querySelector('#filters');
    const placeholder = document.createComment('Fahrtenfilter');
    const dialog = document.createElement('dialog');
    dialog.className = 'image-dialog filter-dialog';
    dialog.setAttribute('aria-label', 'Fahrtenfilter');
    dialog.innerHTML = '<div class="dialog-head"><h2>Fahrtenfilter</h2><form method="dialog"><button>Schließen</button></form></div>';
    filterForm.before(placeholder);
    dialog.append(filterForm);
    root.querySelector('main').append(dialog);
    dialog.addEventListener('close', () => {
      placeholder.replaceWith(filterForm);
      dialog.remove();
      b.focus();
    }, { once: true });
    dialog.showModal();
    return;
  }
  if (a === 'dashboardLink') {
    vehicleSectionScope = b.dataset.vehicle || undefined;
    damageStatus = v === 'damage' ? 'open' : '';
    materialShortages = v === 'shortages';
    fleetStatus = ['available', 'busy'].includes(v) ? v : '';
    query = '';
    notice = '';
    page = fleetStatus ? 'bus' : v === 'damage' ? 'damage' : 'material';
    show();
    root.querySelector('h1').focus();
    window.scrollTo(0, 0);
    return;
  }
  if (a === 'vehicleView') {
    vehicleView = v;
    saveLayout();
    root.querySelector('#vehicle-results').innerHTML = vehicleRows();
    root.querySelectorAll('[data-act=vehicleView]').forEach((button) => {
      const active = b === button;
      button.classList.toggle('on', active);
      button.setAttribute('aria-pressed', active);
    });
    return;
  }
  if (a === 'resetTripFilters' || a === 'tripPage') {
    if (a === 'resetTripFilters') {
      filter = {};
      vehicleSectionScope = undefined;
      tripPage = 0;
    } else tripPage = Math.max(0, tripPage + Number(v));
    show();
    (root.querySelector('[data-act="' + a + '"][data-val="' + v + '"]:not(:disabled)') ||
      root.querySelector('#trip-sort'))?.focus();
    return;
  }
  if (a === 'setPassword') return passwordPage(v);
  if (a === 'workSettings') return pauseSettingsPage();
  if (a === 'passwordBack') {
    page = v === 'admin' ? 'settings' : 'profile';
    return show();
  }
  if (a === 'workEnter') {
    page = 'work';
    workArea.open(v || 'live');
    notice = '';
    show();
    root.querySelector('h1')?.focus({preventScroll:true});
    window.scrollTo(0,0);
    return;
  }
  if (a === 'workCheckout') return showCheckout();
  if (['workView','workMode','workDay','workPerson','workRequest','workOffset','workExport','workReload','workReportRange'].includes(a))
    return workArea.interact(a,v);
  if (a === 'workStamp') {
    if (b.disabled) return;
    const current = state.user.id;
    if (workPending && v !== 'retry') return;
    const location = v === 'arrive' ? root.querySelector('#work-location').value :
      v === 'location' ? activeWork()?.location === 'office' ? 'field' : 'office' : null;
    const pending = workPending || { owner:current,payload:{event:v,location},key:uid() };
    b.disabled = true;
    const dialog = b.closest('dialog');
    const buttons = b.closest('.work-clock')?.querySelectorAll('button') || [];
    for (const control of buttons) control.disabled = true;
    try {
      if (!demo) {
        const fresh = await api('state');
        if (fresh.user?.id !== pending.owner) throw Object.assign(Error('Die Sitzung ist abgelaufen. Bitte mit demselben Konto anmelden.'),{status:401});
      }
      try { await save('workStamp',pending.payload,pending.key); }
      catch (error) {
        if (error.uncertain) workPending = pending;
        else if (![401,403].includes(error.status)) workPending = undefined;
        throw error;
      }
      workPending = undefined;
      dialog?.close();
      show();
    } catch (error) {
      if (workPending) { dialog?.close(); notice = error.message; show(); }
      else {
        const holder = dialog || b.closest('section');
        const message = holder?.querySelector('.work-action-error') || holder?.appendChild(document.createElement('p'));
        if (message) {
          message.className = 'error work-action-error';
          message.setAttribute('role','alert');
          message.textContent = error.message;
        }
      }
    } finally {
      b.disabled = false;
      for (const control of buttons) control.disabled = false;
    }
    return;
  }
  if (a === 'timeNow' || a === 'timeExample') {
    const date = b.closest('form').elements.time;
    date.value =
      a === 'timeNow'
        ? dateInput(Date.now())
        : '2026-11-27T' + ({ end: '10:00', return: '10:05' }[v] || '05:00');
    date.dataset.manual = a === 'timeNow' ? 'no' : 'yes';
    return;
  }
  if (a === 'theme') {
    const mode = quickMode();
    const f = root.querySelector('#profile-look');
    if (f) {
      f.look.mode = mode;
      f.dataset.dirty = '';
      paintLook(f);
    } else await saveLook({ ...look(), mode });
    return;
  }
  if (a === 'collapse') {
    slim = !slim;
    sidebarChoice = slim;
    syncSidebar(b);
    saveLayout();
    return;
  }
  if (a === 'resetDemo') {
    if (!confirm('Alle lokalen Beispieldaten zurücksetzen?')) return;
    localStorage.removeItem('werkraum-demo-v1');
    await load();
    page = 'home';
    notice = 'Beispieldaten zurückgesetzt.';
    return show();
  }
  if (a === 'demo') {
    location.href = '/?demo=1';
    return;
  }
  if (a === 'logout') {
    if (demo) delete sessionStorage.werkraumDemoAccount;
    else await api('logout', {});
    state = { user: null };
    workPending = undefined;
    filter = {};
    page = 'home';
    return show();
  }
  if (a === 'demoFill') {
    const account = sample.users.find((item) => item.id === v);
    const form = root.querySelector('#login-form');
    if (!demo || !account || !form) return;
    form.elements.email.value = account.email;
    form.elements.password.value = demoPassword;
    form.querySelector('.error').textContent = '';
    form.querySelector('[type=submit]').focus();
    return;
  }
  if (a === 'profile') {
    page = 'profile';
    notice = '';
    show();
    if (v === 'appearance') root.querySelector('#profile-look h2')?.scrollIntoView();
    else window.scrollTo(0, 0);
    return;
  }
  if (
    [
      'profileMode',
      'choosePalette',
      'newPalette',
      'resetColors',
      'removePalette',
    ].includes(a)
  )
    return editLook(a, b);
  if (a === 'nav') {
    if (vehicleSectionScope && v === 'trip')
      filter = { ...filter, vehicle: '' };
    vehicleSectionScope = undefined;
    fleetStatus = '';
    damageStatus = '';
    materialShortages = false;
    tripPage = 0;
    page = v;
    query = '';
    notice = '';
    show();
    root.querySelector('h1')?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    return;
  }
  if (a === 'vehicleSection') {
    const vehicle = b.closest('[data-vehicle]').dataset.vehicle;
    vehicleSectionScope = vehicle || undefined;
    damageStatus = '';
    materialShortages = false;
    tripPage = 0;
    if (v === 'trip') filter = { ...filter, vehicle };
    if (v === 'bus' && vehicle) selected = vehicle;
    page = v === 'bus' && vehicle ? 'vehicle' : v;
    notice = '';
    show();
    window.scrollTo(0, 0);
    return;
  }
  if (a === 'tab') {
    tab = v;
    notice = '';
    return show();
  }
  if (a === 'vehicle') {
    page = 'vehicle';
    selected = v;
    notice = '';
    show();
    window.scrollTo(0, 0);
    return;
  }
  if (a === 'cancel') {
    if (state?.user) {
      page = page === 'profile' ? 'home' : bus() ? 'vehicle' : 'home';
      show();
    } else b.closest('form').reset();
    return;
  }
  if (a === 'search') {
    page = 'bus';
    fleetStatus = '';
    notice = '';
    show();
    root.querySelector('#plate-search').focus();
    return;
  }
  if (a === 'scan') return scan();
  if (a === 'example') return ex(b.closest('[data-photo]'));
  if (a === 'allPhotos')
    return root.querySelectorAll('[data-photo]').forEach((n) => {
      if (bus().requirements.includes(n.dataset.photo)) ex(n);
    });
  if (a === 'retry') return upload(b.closest('[data-photo]'));
  if (a === 'toggleDamage') {
    const x = root.querySelector('#damage-fields');
    x.hidden = !x.hidden;
    if (!x.hidden) x.querySelector('input').focus();
    return;
  }
  if (a === 'addItem') {
    const item = root.querySelector('#item-template').content.firstElementChild.cloneNode(true);
    if (vehicleWizard?.form.isConnected) item.dataset.step = 'new:' + uid();
    root.querySelector('#inventory').append(item);
    if (vehicleWizard?.form.isConnected) vehicleWizard.add(item);
    return;
  }
  if (a === 'csv') return csv();
  if (a === 'print') return print();
  if (a === 'qr') {
    const x = bus(),
      link = config.hosted
        ? new URL('?v=' + encodeURIComponent(x.qr), location.href).href
        : (demo ? 'http://localhost:4173' : config.base || location.origin) +
          '/?v=' +
          encodeURIComponent(x.qr);
    formPage(
      'QR-Code · ' + x.name,
      p(x.plate) +
        (demo
          ? '<div id="demo-qr"></div>'
          : '<img class="qr" src="/api/qr/' +
            esc(x.id) +
            '" alt="QR-Code für ' +
            esc(x.name) +
            '">') +
        p(link) +
        row(btn('Drucken', 'print') + btn('Zurück', 'vehicle', x.id)),
    );
    if (demo) {
      const data =
        typeof demoQr === 'undefined'
          ? await import('./demo-qr.js')
          : { codes: demoQr };
      const qr = root.querySelector('#demo-qr');
      if (qr)
        qr.innerHTML = data.codes[x.id]
          ? '<img class="qr" alt="Beispiel-QR-Code" src="' +
            data.codes[x.id] +
            '">'
          : '<a class="button" href="' +
            esc(link) +
            '">Demo-Fahrzeug öffnen</a>';
    }
    return;
  }
  if (['closeDamage', 'removeLogo', 'copyMaterial'].includes(a)) {
    if (a === 'removeLogo' && !confirm('Firmenlogo entfernen?')) return;
    b.disabled = true;
    b.key ??= uid();
    try {
      await save(
        a === 'removeLogo' ? 'logo' : a,
        { id: v, url: null, vehicle: selected, source: v },
        b.key,
      );
      if (a === 'copyMaterial') page = 'material';
      show();
    } catch (e) {
      b.disabled = false;
      throw e;
    }
    return;
  }
  notice = '';
  edit(a, v);
  window.scrollTo(0, 0);
}
root.addEventListener('click', (e) => {
  const profile = root.querySelector('.sidebar-profile[open]');
  if (profile && !profile.contains(e.target)) profile.open = false;
  const b = e.target.closest('[data-act]');
  if (!b) return;
  handle(b).catch((err) => {
    const p = document.createElement('p');
    p.className = 'error';
    p.textContent = err.message;
    root.querySelector('main')?.prepend(p);
  });
});
root.addEventListener('submit', (e) => {
  if (e.target.dataset.workForm) return workArea.submit(e);
  if (e.target.id === 'filters') {
    e.preventDefault();
    const next = obj(new FormData(e.target));
    if (next.from && next.to && next.from > next.to) {
      e.target.querySelector('.error').textContent = 'Das Enddatum liegt vor dem Startdatum.';
      e.target.elements.to.focus();
      return;
    }
    filter = next;
    tripPage = 0;
    if (page === 'trip') vehicleSectionScope = filter.vehicle || undefined;
    show();
  }
});
root.addEventListener('input', (e) => {
  const draft = e.target.closest('form[data-save]:not(#login-form), form[data-work-form=correction], form[data-work-form=review], form[data-work-form=model], form[data-work-form=rules], form[data-work-form=autoPause]');
  if (draft) draft.dataset.dirty = '';
  profileInput(e.target);
  const inventory = e.target.closest('.inventory-row');
  if (inventory) updateInventoryDelta(inventory);
  if (e.target.name === 'time') e.target.dataset.manual = 'yes';
  if (e.target.name === 'km') showOdometerComparison(e.target);
  if (e.target.id === 'plate-search') {
    query = e.target.value;
    root.querySelector('#vehicle-results').innerHTML = vehicleRows();
  }
  const sum = root.querySelector('#return-summary');
  if (sum) {
    const f = sum.closest('form'),
      k = f.elements.km.value;
    sum.textContent =
      'Zusammenfassung · ' +
      km(state.active.km) +
      ' bis ' +
      km(k === '' ? null : Number(k)) +
      (k === '' ? '' : ' · ' + km(Number(k) - state.active.km)) +
      ' · ' +
      f.elements.material.selectedOptions[0].textContent;
  }
});
root.addEventListener('change', async (e) => {
  const x = e.target;
  if (x.id === 'fleet-status') {
    fleetStatus = x.value;
    root.querySelector('#vehicle-results').innerHTML = vehicleRows();
  }
  if (['damage-status', 'damage-vehicle', 'trip-sort'].includes(x.id)) {
    if (x.id === 'damage-status') damageStatus = x.value;
    if (x.id === 'damage-vehicle') vehicleSectionScope = x.value || undefined;
    if (x.id === 'trip-sort') {
      tripSort = x.value;
      tripPage = 0;
    }
    show();
    root.querySelector('#' + x.id)?.focus({ preventScroll: true });
  }
  if (x.closest('#profile-look') && x.dataset.color) profileInput(x);
  if (x.id === 'role') {
    const requested = x.value;
    const changeAccount = async () => {
      vehicleWizard = undefined;
      sessionStorage.werkraumDemoAccount = requested;
      await load();
      filter = {};
      page = 'home';
      notice = '';
      show();
    };
    if (vehicleWizard?.form.isConnected) {
      x.value = role;
      vehicleWizard.requestLeave(changeAccount);
      return;
    }
    if (root.querySelector('form[data-dirty]') && !confirm('Ungespeicherte Eingaben verwerfen?')) {
      x.value = role;
      return;
    }
    await changeAccount();
  }
  if (x.name === 'material') x.form.elements.km.dispatchEvent(new Event('input', { bubbles: true }));
  if (x.type === 'file' && x.files[0]) {
    const draft = x.closest('form[data-save]');
    if (draft) draft.dataset.dirty = '';
    const n = x.closest('[data-photo]');
    n.file = x.files[0];
    n.key = null;
    upload(n);
  }
});
document.addEventListener('keydown', (event) => {
  const profile = root.querySelector('.sidebar-profile[open]');
  if (event.key === 'Escape' && profile) {
    profile.open = false;
    profile.querySelector('summary').focus();
  }
});
window.addEventListener('beforeunload', (event) => {
  if (root.querySelector('form[data-dirty]')) {
    event.preventDefault();
    event.returnValue = '';
  }
});
if (window.visualViewport) {
  const viewport = window.visualViewport;
  const textEditor = (node) => node?.matches('input:not([type=file]):not([type=checkbox]):not([type=radio]),textarea');
  let openHeight = window.innerHeight, openWidth = window.innerWidth;
  viewport.addEventListener('resize', () => {
    const focused = document.activeElement;
    const editing = textEditor(focused);
    if (!editing || openWidth !== window.innerWidth) {
      openHeight = window.innerHeight;
      openWidth = window.innerWidth;
    }
    const keyboard = editing && viewport.scale === 1 &&
      Math.max(openHeight, window.innerHeight) - viewport.height > 130;
    document.body.classList.toggle('keyboard-open', keyboard);
    if (keyboard && focused.getBoundingClientRect().bottom > viewport.offsetTop + viewport.height - 16)
      focused.scrollIntoView({ block: 'center' });
  });
  document.addEventListener('focusout', () => queueMicrotask(() => {
    if (!textEditor(document.activeElement)) document.body.classList.remove('keyboard-open');
  }));
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stop();
    clearTimeout(workRefresh);
    clearTimeout(clockTimer);
    return;
  }
  const live = () => root.querySelector('.work-clock') && !root.querySelector('form[data-save],dialog[open]');
  if (state?.user && live())
    load()
      .then(() => {
        if (live()) show();
      })
      .catch(() => { clockUnavailable = true; paintDashboardClock(); refreshWorkClock(); });
});
const workArea = createWorkArea({
  root,shell,panel,p,row,btn,field,input,table,esc,when,badge,
  state:() => state,demo:() => demo,api,save,clock:workClock,
  startClock() { paintDashboardClock(); refreshWorkClock(); },
});
applyLook();
sidebarBreakpoint.addEventListener('change', ({ matches }) => {
  const button = root.querySelector('[data-act="collapse"]');
  if (!button || sidebarChoice !== undefined) return;
  slim = matches;
  syncSidebar(button);
});
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => {
  const f = root.querySelector('#profile-look');
  if (f) paintLook(f);
  else applyLook(state?.user ? look() : { ...defaultLook, mode: loginMode });
});
try {
  config = await api('config');
  demo = config.standalone || (config.demo && params.get('demo') === '1');
  await load();
  routeQR();
  show();
  if (!demo && 'serviceWorker' in navigator)
    navigator.serviceWorker.register('/sw.js').catch(() => {});
} catch (e) {
  root.innerHTML =
    '<main class="panel login"><h1>Zeiterfassung</h1><p class="error">' +
    esc(e.message) +
    '</p><a class="button" href="/">Erneut laden</a></main>';
}

async function saveLook(next, key = uid()) {
  if (!demo) await api('action/profileLook', { key, look: next });
  else demoMutation('profileLook', { look: next }, role);
  state.appearance = next;
  applyLook(next);
}
const displayNames = { light: 'Hell', dark: 'Dunkel', system: 'System' };
const displayIcons = { light: 'sun', dark: 'moon', system: 'monitor' };

function profilePage() {
  const modes =
    '<div class="row" role="group" aria-label="Darstellung">' +
    Object.entries(displayNames)
      .map(([mode, label]) =>
        btn(label, 'profileMode', mode, 'mode-option', displayIcons[mode]),
      )
      .join('') +
    '</div>';
  const fields =
    '<div class="theme-fields">' +
    Object.entries(colorFields)
      .map(
        ([key, label]) =>
          '<label class="theme-field"><input type="color" data-color="' +
          key +
          '"><span>' +
          esc(label) +
          '</span></label>',
      )
      .join('') +
    '</div>';
  const themeForm =
    '<form id="profile-look" class="theme-form" data-save>' +
    panel('Darstellung', modes) +
    panel(
      'Farbvorlagen',
      '<div class="palette-options" id="palette-options" role="group" aria-label="Farbvorlagen"></div>' +
        row(btn('Eigene Palette anlegen', 'newPalette', '', 'small')),
    ) +
    panel(
      'Eigene Farben',
      '<div id="custom-palette-name" hidden>' +
        field('Palettenname', input('paletteName', '', 'maxlength="40"')) +
        '</div>' +
        '<p class="muted" id="color-mode"></p>' +
        fields +
        row(
          btn('Farben dieses Modus zurücksetzen', 'resetColors', '', 'small') +
            btn('Palette löschen', 'removePalette', '', 'small danger'),
        ),
    ) +
    '<p class="error" role="alert"></p>' +
    row(
      '<button type="submit" class="primary">Erscheinungsbild speichern</button>' +
        btn('Abbrechen', 'cancel'),
    ) +
    '</form>';

  shell(
    'Profil und Einstellungen',
    'Dein Konto und dein persönliches Erscheinungsbild.',
    panel(
      'Mein Konto',
      '<div class="profile-account"><div class="profile-user">' +
        avatar(state.user.name) +
        '<div class="profile-identity"><strong>' +
        esc(state.user.name) +
        '</strong>' +
        p(roleLabel(state.user.role)) +
        '</div></div><div class="row profile-actions">' +
        btn('Passwort ändern', 'setPassword') +
        btn('Abmelden', 'logout', '', '', 'exit') +
        '</div></div>',
    ) +
      panel(
        'Arbeitszeit',
        btn('Pauseneinstellungen', 'workSettings'),
        state.workPause?.enabled
          ? 'Automatische Pause aktiviert'
          : 'Automatische Pause ausgeschaltet',
      ) +
      themeForm +
      (admin()
        ? panel(
            'Büroverwaltung',
            btn('Firmen-Einstellungen', 'nav', 'settings', '', 'settings'),
          )
        : ''),
  );
  const formNode = root.querySelector('#profile-look');
  formNode.look = structuredClone(look());
  paintLook(formNode);

  bind(async (_, f, key) => {
    const next = f.look;
    if (next.custom.some((item) => !item.name.trim())) {
      f.elements.paletteName.focus();
      throw Error('Gib deiner eigenen Palette einen Namen.');
    }
    await saveLook(next, key);
    notice = 'Erscheinungsbild gespeichert.';
    show();
  });
}

function paintLook(f) {
  const draft = f.look;
  const mode = effectiveMode(draft),
    colors = paletteColors(draft);
  const selected = draft.custom.find((x) => x.id === draft.palette);
  for (const button of f.querySelectorAll('[data-act=profileMode]')) {
    const active = button.dataset.val === draft.mode;
    button.setAttribute('aria-pressed', String(active));
    button.classList.toggle('mode-active', active);
  }
  const chips = [
    ...Object.entries(presets).map(([id, preset]) => ({
      id,
      name: preset.name,
    })),
    ...draft.custom,
  ];
  const list = f.querySelector('#palette-options');
  const changed = list.dataset.ids !== chips.map((x) => x.id).join(',');
  if (changed) {
    list.dataset.ids = chips.map((x) => x.id).join(',');
    list.innerHTML = chips
      .map(
        ({ id, name }) =>
          '<button type="button" class="palette-option" data-act="choosePalette" data-val="' +
          esc(id) +
          '">' +
          '<span class="palette-dot" aria-hidden="true"></span><span class="palette-label">' +
          esc(name) +
          '</span></button>',
      )
      .join('');
  }
  for (const [index, button] of Array.from(list.children).entries()) {
    const chip = chips[index],
      active = chip.id === draft.palette;
    button.setAttribute('aria-pressed', String(active));
    button.classList.toggle('mode-active', active);
    button.querySelector('.palette-dot').style.backgroundColor = paletteColors(
      draft,
      chip.id,
      mode,
    ).button;
    button.querySelector('.palette-label').textContent =
      chip.name || 'Eigene Palette';
  }
  const name = f.elements.paletteName;
  f.querySelector('#custom-palette-name').hidden = !selected;
  if (document.activeElement !== name) name.value = selected?.name || '';
  f.querySelector('#color-mode').textContent =
    'Du bearbeitest den ' +
    (mode === 'dark' ? 'Dunkelmodus' : 'Hellmodus') +
    '. Beide Modi speichern ihre Farben getrennt.';
  for (const input of f.querySelectorAll('[data-color]')) {
    if (input.value !== colors[input.dataset.color])
      input.value = colors[input.dataset.color];
  }
  f.querySelector('[data-act=resetColors]').hidden =
    !selected || !Object.keys(selected.colors[mode]).length;
  f.querySelector('[data-act=removePalette]').hidden = !selected;
  applyLook(draft);
}

function ownPalette(f) {
  const draft = f.look;
  const existing = draft.custom.find((x) => x.id === draft.palette);
  if (existing) return existing;
  if (draft.custom.length >= 12)
    throw Error('Du kannst bis zu zwölf eigene Paletten speichern.');
  const base = draft.palette,
    preset = presets[base];
  const item = {
    id: uid(),
    name: preset.name + ' · Eigene Farben',
    base,
    colors: { light: {}, dark: {} },
  };
  draft.custom.push(item);
  draft.palette = item.id;
  return item;
}

function editLook(action, control) {
  const f = control.closest('form'),
    draft = f.look;
  if (action === 'removePalette' && !confirm('Eigene Palette löschen?')) return;
  f.dataset.dirty = '';
  if (action === 'profileMode') draft.mode = control.dataset.val;
  if (action === 'choosePalette') draft.palette = control.dataset.val;
  if (action === 'newPalette') {
    const active = draft.custom.find((x) => x.id === draft.palette);
    draft.palette = active?.base || draft.palette;
    ownPalette(f);
  }
  const selected = draft.custom.find((x) => x.id === draft.palette);
  if (action === 'resetColors') selected.colors[effectiveMode(draft)] = {};
  if (action === 'removePalette') {
    draft.custom = draft.custom.filter((x) => x.id !== selected.id);
    draft.palette = selected.base;
  }
  paintLook(f);
  if (action === 'newPalette') f.elements.paletteName.focus();
}

function profileInput(input) {
  const f = input.closest('#profile-look');
  if (!f || (!input.dataset.color && input.name !== 'paletteName')) return;
  try {
    const item = ownPalette(f);
    if (input.dataset.color)
      item.colors[effectiveMode(f.look)][input.dataset.color] = input.value;
    else item.name = input.value.trimStart();
    f.querySelector('.error').textContent = '';
  } catch (e) {
    f.querySelector('.error').textContent = e.message;
  }
  paintLook(f);
}

function materialDelta(qty, target, unit = '') {
  if (target == null) return 'Keine Soll-Anzahl erfasst.';
  if (qty == null)
    return (
      'Soll-Anzahl: ' + number.format(target) + (unit ? ' ' + unit : '') + '.'
    );
  const delta = target - qty;
  const summary =
    number.format(qty) +
    ' von ' +
    number.format(target) +
    (unit ? ' ' + unit : '') +
    ' vorhanden';
  if (delta === 0) return summary + ' · Bestand vollständig';
  return (
    summary +
    ' · ' +
    number.format(Math.abs(delta)) +
    (unit ? ' ' + unit : '') +
    (delta > 0 ? ' nachlegen' : ' über Soll')
  );
}
function updateInventoryDelta(node) {
  const value = (name) => {
    const el = node.querySelector('[name="' + name + '"]');
    return el?.value === '' || !el ? null : Number(el.value);
  };
  let qty, target, unit;
  if (node.hasAttribute('data-return-item')) {
    const i = Number(node.dataset.returnItem),
      m = bus().material[i];
    qty = value('m' + i) ?? m.qty;
    target = m.target ?? m.suggestedTarget;
    unit = m.unit;
  } else {
    qty = value('qty');
    target = value('target');
    unit = node.querySelector('[name=unit]').value.trim();
  }
  node.querySelector('.inventory-delta').textContent = materialDelta(
    qty,
    target,
    unit,
  );
}
function showOdometerComparison(field) {
  const f = field.form,
    panel = f.querySelector('#odo-discrepancy');
  if (!panel) return;
  const isReturn = !!f.querySelector('#return-summary'),
    limit = isReturn ? state.active?.km : bus()?.last;
  const entered = Number(field.value),
    compared = field.value !== '' && limit != null && entered !== limit;
  panel.hidden = !compared || (isReturn && entered >= limit);
  f.elements.reason.required = compared && !isReturn && entered > limit;
  panel.querySelector('#odo-comparison').textContent = !compared
    ? ''
    : km(entered) +
      ' eingegeben · ' +
      km(limit) +
      ' Vergleichswert. ' +
      (entered < limit
        ? 'Das Büro muss die Abweichung klären.'
        : 'Bitte begründe den höheren Stand.');
}
