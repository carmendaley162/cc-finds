const fs = require('fs');
const path = require('path');

// Google Sheets published CSV URLs (one per tab/sheet)
// To get these: File > Share > Publish to web > select sheet > CSV
const SHEETS = {
  wine: process.env.SHEET_URL_WINE || '',
  'happy-hours': process.env.SHEET_URL_HAPPY_HOURS || '',
  'restaurant-deals': process.env.SHEET_URL_RESTAURANT_DEALS || '',
};

function parseCSV(text) {
  const lines = text.trim().split('\n');
  if (lines.length < 2) return [];
  const headers = splitCSVLine(lines[0]);
  return lines.slice(1).map(line => {
    const values = splitCSVLine(line);
    const row = {};
    headers.forEach((h, i) => {
      row[h.trim()] = (values[i] || '').trim();
    });
    return row;
  });
}

function splitCSVLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        result.push(current);
        current = '';
      } else {
        current += ch;
      }
    }
  }
  result.push(current);
  return result;
}

function escapeHTML(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildTableRows(rows) {
  if (!rows.length) return '';
  const keys = Object.keys(rows[0]);
  return rows.map(row => {
    const cells = keys.map(k => `<td>${escapeHTML(row[k])}</td>`).join('');
    return `            <tr>${cells}</tr>`;
  }).join('\n');
}

async function fetchSheet(url) {
  if (!url) return [];
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    return parseCSV(text);
  } catch (err) {
    console.warn(`Warning: Could not fetch sheet: ${err.message}`);
    return [];
  }
}

async function main() {
  const outDir = path.join(__dirname, 'dist');
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  // Fetch all sheets in parallel
  const [wineRows, happyHourRows, dealRows] = await Promise.all([
    fetchSheet(SHEETS.wine),
    fetchSheet(SHEETS['happy-hours']),
    fetchSheet(SHEETS['restaurant-deals']),
  ]);

  console.log(`Fetched: ${wineRows.length} wine, ${happyHourRows.length} happy hours, ${dealRows.length} deals`);

  // Read template
  let html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');

  // Inject table rows
  const inject = (tableId, rows) => {
    const rowsHTML = buildTableRows(rows);
    // Replace the tbody placeholder comment with actual rows
    const tbodyRegex = new RegExp(
      `(<table id="${tableId}">\\s*<thead>[\\s\\S]*?</thead>\\s*<tbody>)[\\s\\S]*?(</tbody>)`
    );
    if (rowsHTML) {
      html = html.replace(tbodyRegex, `$1\n${rowsHTML}\n          $2`);
    }
  };

  inject('wine-table', wineRows);
  inject('happy-hours-table', happyHourRows);
  inject('restaurant-deals-table', dealRows);

  // Hide empty states for tables that have data
  if (wineRows.length) html = html.replace(/(id="wine"[\s\S]*?)<p class="empty-state">[\s\S]*?<\/p>/, '$1');
  if (happyHourRows.length) html = html.replace(/(id="happy-hours"[\s\S]*?)<p class="empty-state">[\s\S]*?<\/p>/, '$1');
  if (dealRows.length) html = html.replace(/(id="restaurant-deals"[\s\S]*?)<p class="empty-state">[\s\S]*?<\/p>/, '$1');

  // Inject build date
  const buildDate = new Date().toLocaleDateString('en-US', {
    year: 'numeric', month: 'long', day: 'numeric',
  });
  html = html.replace('<!--BUILD_DATE-->', buildDate);

  // Write output
  fs.writeFileSync(path.join(outDir, 'index.html'), html);
  fs.copyFileSync(path.join(__dirname, 'styles.css'), path.join(outDir, 'styles.css'));

  console.log('Build complete! Output in dist/');
}

main().catch(err => {
  console.error('Build failed:', err);
  process.exit(1);
});
