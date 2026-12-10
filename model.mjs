const period = /^\d{4}-(0[1-9]|1[0-2])$/;
export const isMonth = value => period.test(value);
export function previousMonths(month) {
  const [year, number] = month.split('-').map(Number);
  return [1, 2, 3].map(offset => new Date(Date.UTC(year, number - 1 - offset, 1)).toISOString().slice(0, 7));
}
const normalize = value => value.trim().replace(/\s+/g, ' ').toLowerCase();

export function costs(invoices, month) {
  const previous = previousMonths(month);
  const groups = new Map();
  for (const invoice of invoices) {
    if (invoice.status !== 'approved') continue;
    const date = invoice.date.slice(0, 7);
    if (date !== month && !previous.includes(date)) continue;
    for (const line of invoice.lines) {
      const labels = [invoice.supplier, line.item, line.unit, invoice.currency];
      const key = JSON.stringify(labels.map(normalize));
      if (!groups.has(key)) groups.set(key, { labels, monthly: new Map() });
      const { monthly } = groups.get(key);
      const totals = monthly.get(date) ?? { quantity: 0, cents: 0 };
      totals.quantity += line.quantity;
      totals.cents += line.cents;
      monthly.set(date, totals);
    }
  }
  const rows = [];
  for (const { labels, monthly } of groups.values()) {
    const current = monthly.get(month);
    if (!current) continue;
    const historical = previous.map(date => monthly.get(date) ?? null);
    const priorTotals = historical.filter(Boolean);
    const average = ({ cents, quantity }) => cents / 100 / quantity;
    const currentCost = average(current);
    const past = historical.map(entry => entry && average(entry));
    const baseline = priorTotals.length ? average(priorTotals.reduce((sum, row) => ({
      quantity: sum.quantity + row.quantity, cents: sum.cents + row.cents,
    }), { quantity: 0, cents: 0 })) : null;
    const change = baseline === null ? null : currentCost - baseline;
    const values = [currentCost, ...past.filter(x => x !== null)];
    const minimum = Math.min(...values);
    const volatility = values.length > 1 && minimum > 0 ? Math.max(...values) / minimum - 1 : null;
    rows.push({
      supplier: labels[0], item: labels[1], unit: labels[2], currency: labels[3], quantity: current.quantity,
      currentCost, past, coverage: priorTotals.length, baseline, change,
      changePct: baseline > 0 ? change / baseline : null,
      impact: change === null ? null : change * current.quantity, volatility,
    });
  }
  return rows.sort((a,b) => a.supplier.localeCompare(b.supplier) || a.item.localeCompare(b.item));
}

export function parseScannedText(text) {
  const segments = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const heading = segments.findIndex(line => /\b(?:invoice|receipt)\b/i.test(line));
  const header = heading > 0 ? segments.slice(0,heading) : [];
  const explicitSupplier = segments.find(line => /^(?:supplier|vendor)\s*:/i.test(line));
  const supplier = explicitSupplier?.replace(/^[^:]+:\s*/,'') ??
    header.find(line => /\b(?:sdn\.?\s*bhd\.?|enterprise|trading|supplies|produce|poultry|foods?)\b/i.test(line)) ?? '';
  const currency = text.match(/\b(?:currency\s*:\s*)?(MYR|SGD|USD|RM)\b/i)?.[1].toUpperCase() || 'MYR';
  const date = text.match(/(?:invoice date|date)\s*[:#]?\s*(\d{4}-\d{2}-\d{2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4})/i)?.[1] ?? '';
  const local = date.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  const lines = [];
  for (const raw of segments) {
    const match = raw.trim().match(/^(.*?)\s+([\d.]+)\s+(kg|g|pc|pcs|ea|tray|box|ctn|carton|pack|bag|unit)\s+(?:(?:RM|MYR)\s*)?([\d,.]+)\s+(?:(?:RM|MYR)\s*)?([\d,.]+)$/i);
    if (!match) continue;
    const [, item, quantity, unit, rate, total] = match;
    const price = Number(rate.replaceAll(',', ''));
    const amount = Number(total.replaceAll(',', ''));
    if (Number(quantity) > 0 && Math.abs(Number(quantity) * price - amount) <= 0.011) {
      lines.push({ item, quantity: Number(quantity), unit: unit.toLowerCase(), cents: Math.round(amount * 100) });
    }
  }
  return {
    supplier,
    currency:currency === 'RM' ? 'MYR' : currency,
    date: local ? [local[3], local[2].padStart(2,'0'), local[1].padStart(2,'0')].join('-') : date,
    number: text.match(/invoice\s*(?:no\.?|number|#|:)\s*[:#]?\s*([\w/-]+)/i)?.[1] ?? '',
    lines,
  };
}
