import { PDFDocument } from 'pdfkit';
import { formatDateOnly, historyDate, historyEventLabel } from '../public/fleet-history.js';

const titles = {
  overview: 'Fahrzeugübersicht',
  trips: 'Fahrtenbericht',
  maintenance: 'Wartungsübersicht',
  history: 'Fahrzeughistorie',
};
const escCsv = (value) => {
  let text = String(value ?? '');
  if (/^[\s\uFEFF]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
};
const escHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
);
const dateTime = (value) => value ? historyDate({ at: value }) : '';
const dateOnly = (value) => value ? formatDateOnly(value) : '';
const number = (value) => value == null ? '' : new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 }).format(value);
const km = (value) => value == null ? '' : new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 }).format(value);
const columns = {
  overview: ['Fahrzeug', 'Kennzeichen', 'Hersteller / Modell', 'Zustand', 'Kilometerstand (km)', 'Offene Schäden', 'Wartungstermine', 'Fehlende Materialien'],
  trips: ['Fahrzeug', 'Fahrer/in', 'Beginn', 'Rückgabe', 'Kilometerstand bei Übernahme (km)', 'Kilometerstand bei Rückgabe (km)', 'Gefahrene Strecke (km)', 'Arbeitsauftrag', 'Hinweis'],
  maintenance: ['Fahrzeug', 'Kennzeichen', 'Kategorie', 'Beschreibung', 'Fälligkeitsdatum', 'Fällig bei (km)', 'Status', 'Durchgeführt am', 'Werkstatt', 'Kosten (EUR)'],
  history: ['Fahrzeug', 'Kennzeichen', 'Zeitpunkt / Datum', 'Ereignis', 'Verantwortlich', 'Beschreibung'],
};
function values(report, row) {
  if (report.kind === 'overview') return [
    row.vehicle.name, row.vehicle.plate,
    [row.vehicle.manufacturer, row.vehicle.model].filter(Boolean).join(' '),
    row.vehicle.adminStateLabel, km(row.vehicle.currentKm), number(row.openDamages),
    row.maintenance, number(row.materialMissing),
  ];
  if (report.kind === 'trips') return [
    row.vehicleName, row.driverName, dateTime(row.start), dateTime(row.end),
    km(row.startKm), km(row.endKm), km(row.distanceKm), row.jobName,
    [row.startReason, row.endReason].filter(Boolean).join(' · '),
  ];
  if (report.kind === 'maintenance') return [
    row.vehicleName, row.plate, row.categoryLabel, row.description, dateOnly(row.dueDate),
    km(row.dueKm), row.label, dateOnly(row.completedOn), row.workshop, number(row.costEur),
  ];
  return [
    row.vehicleName, row.plate, historyDate(row), historyEventLabel(row.type), row.actor, row.description,
  ];
}
export function fleetCSV(report) {
  const rows = [columns[report.kind], ...report.rows.map((row) => values(report, row))];
  return '\uFEFF' + rows.map((r) => r.map(escCsv).join(';')).join('\r\n') + '\r\n';
}
export function fleetPrintHTML(report) {
  const headers = columns[report.kind] || [];
  const head = headers.map((x) => '<th>' + escHtml(x) + '</th>').join('');
  const body = report.rows.map((row) =>
    '<tr>' + values(report, row).map((v) => '<td>' + escHtml(v ?? '—') + '</td>').join('') + '</tr>',
  ).join('');
  const logo = report.logo ? '<img class="logo" src="/api/file/' + encodeURIComponent(report.logo) + '" alt="Firmenlogo">' : '';
  return '<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    escHtml(titles[report.kind] || 'Fahrzeugbericht') +
    '</title><style>*{box-sizing:border-box}body{font:13px/1.4 Arial,sans-serif;color:#1d1d1f;margin:24px}header{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #aaa;padding-bottom:12px;margin-bottom:16px}h1{font-size:20px;margin:0}p{color:#555;margin:4px 0}.logo{max-width:120px;max-height:60px;object-fit:contain}table{width:100%;border-collapse:collapse;font-size:11px}thead{display:table-header-group}th,td{padding:7px 6px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top;overflow-wrap:anywhere;word-break:normal}th{background:#f1f1f4}tr{break-inside:avoid}@page{size:A4 landscape;margin:14mm}@media print{body{margin:0}}</style><header><div><h1>' +
    escHtml(report.companyName || '') + '</h1><p>' + escHtml(titles[report.kind] || 'Fahrzeugbericht') +
    '</p><p>Berichtszeitraum: ' + escHtml(dateOnly(report.from) || 'gesamter Verlauf') + ' bis ' +
    escHtml(dateOnly(report.to) || 'heute') + ' · Erstellt: ' + escHtml(dateTime(report.createdAt)) +
    '</p></div>' + logo + '</header><table><thead><tr>' + head + '</tr></thead><tbody>' +
    (body || '<tr><td colspan="' + headers.length + '">Keine Einträge für die gewählten Filter.</td></tr>') +
    '</tbody></table></html>';
}
export function buildFleetPdf(report, logo = null) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margins: { top: 40, bottom: 48, left: 34, right: 34 }, bufferPages: true });
  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    try {
      const title = titles[report.kind] || 'Fahrzeugbericht';
      if (logo) {
        try { doc.image(logo, doc.page.width - 102, 28, { fit: [68, 42] }); } catch {}
      }
      doc.font('Helvetica-Bold').fontSize(18).fillColor('#1d1d1f')
        .text(report.companyName || 'Fahrzeugbericht', 34, 34, { width: doc.page.width - 150 });
      doc.font('Helvetica').fontSize(12).text(title, 34, 60);
      doc.fontSize(8).fillColor('#636366').text(
        'Berichtszeitraum: ' + (dateOnly(report.from) || 'gesamter Verlauf') + ' bis ' +
          (dateOnly(report.to) || 'heute') + ' · Erstellt: ' + dateTime(report.createdAt),
        34, 78,
      );
      doc.moveTo(34, 96).lineTo(doc.page.width - 34, 96).strokeColor('#d1d1d6').stroke();
      let y = 108;
      const widths = report.kind === 'trips'
        ? [70, 80, 93, 93, 65, 68, 72, 100, 100]
        : report.kind === 'overview'
          ? [80, 70, 120, 105, 80, 70, 180, 60]
          : report.kind === 'maintenance'
            ? [68, 62, 90, 158, 68, 70, 62, 68, 70, 58]
            : [80, 74, 112, 146, 112, 190];
      const drawHeader = () => {
        doc.font('Helvetica-Bold').fontSize(7).fillColor('#1d1d1f');
        let x = 34;
        columns[report.kind].forEach((label, i) => {
          doc.text(label, x, y, { width: widths[i] - 4, height: 30 });
          x += widths[i];
        });
        y += 31;
        doc.moveTo(34, y - 4).lineTo(doc.page.width - 34, y - 4).strokeColor('#a1a1a6').stroke();
      };
      drawHeader();
      for (const row of report.rows) {
        const cells = values(report, row).map((v) => String(v ?? '—'));
        const estimated = Math.max(24, ...cells.map((value, i) =>
          doc.heightOfString(value, { width: widths[i] - 8, font: 'Helvetica', fontSize: 7 }) + 6,
        ));
        if (y + estimated > doc.page.height - 48) {
          doc.addPage();
          y = 38;
          drawHeader();
        }
        doc.font('Helvetica').fontSize(7).fillColor('#242426');
        let x = 34;
        cells.forEach((value, i) => {
          doc.text(value, x, y, { width: widths[i] - 8, height: estimated - 2 });
          x += widths[i];
        });
        y += estimated;
        doc.moveTo(34, y - 3).lineTo(doc.page.width - 34, y - 3).strokeColor('#e5e5ea').stroke();
      }
      if (!report.rows.length) doc.font('Helvetica').fontSize(9).fillColor('#636366')
        .text('Keine Einträge für die gewählten Filter.', 34, y + 4);
      const range = doc.bufferedPageRange();
      for (let i = range.start; i < range.start + range.count; i++) {
        doc.switchToPage(i);
        doc.font('Helvetica').fontSize(8).fillColor('#636366')
          .text((i + 1) + ' / ' + range.count, doc.page.width - 75, doc.page.height - 62, { width: 40, align: 'right' });
      }
      doc.end();
    } catch (e) { reject(e); }
  });
}
