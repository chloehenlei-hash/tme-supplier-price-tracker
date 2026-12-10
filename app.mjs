import { costs, isMonth, previousMonths } from './model.mjs';

const $ = selector => document.querySelector(selector);
const month = $('#month');
const intake = $('#intake');
const editor = $('#editor');
const form = $('#invoice-form');
const latestReport = $('#latest-report');
const pagesBackend = document.querySelector('meta[name="tme-api-origin"]')?.content;
const apiURL = path => new URL('./api/' + path, pagesBackend || location.href);
const workspace = $('#workspace');
const pagesLogin = $('#pages-login');
let pagesToken = '';
const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
const today = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
let invoices = [];
let example = false;
let standalone = false;
let reportMonthInitialized = false;
let active = null;
let busy = false;
let noticeTimer;
month.value = today.slice(0,7);
const todayLabel = $('#today');
todayLabel.dateTime = today;
todayLabel.textContent = new Intl.DateTimeFormat('en-MY', {dateStyle:'medium',timeZone:'Asia/Kuala_Lumpur'}).format(new Date());

const number = (value, digits = 2) => new Intl.NumberFormat('en-MY',{maximumFractionDigits:digits,minimumFractionDigits:digits}).format(value);
const amount = (value, digits = 2) => value === null ? '—' : number(value,digits);
const signed = (value,digits = 2) => value === null ? '—' : (value > 0 ? '+' : '') + number(value,digits);
const percent = value => value === null ? '—' : signed(value*100,1) + '%';
const monthName = value => new Intl.DateTimeFormat('en-MY',{month:'short',year:'2-digit',timeZone:'UTC'}).format(new Date(value + '-01T00:00:00Z'));

function element(tag, text, className) {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  if (className) item.className = className;
  return item;
}

function notice(text = '', error = false, toast = false) {
  const box = $('#notice');
  clearTimeout(noticeTimer);
  box.hidden = !text;
  box.textContent = text;
  box.classList.toggle('error',error);
  box.classList.toggle('toast',toast);
  if (toast) noticeTimer = setTimeout(() => { box.hidden = true; },6000);
}

function requestSignIn() {
  pagesToken = '';
  if (!pagesLogin.open) pagesLogin.showModal();
}

async function apiRequest(path, options) {
  const headers = new Headers(options?.headers);
  if (pagesToken) headers.set('Authorization','Bearer ' + pagesToken);
  const response = await fetch(apiURL(path),{
    ...options, headers, credentials:pagesBackend ? 'omit' : 'same-origin', redirect:'error',
  });
  if (pagesBackend && response.status === 401 && path !== 'pages-session') requestSignIn();
  return response;
}

async function api(path, options) {
  const response = await apiRequest(path,options);
  const isJSON = response.headers.get('Content-Type')?.includes('application/json');
  const result = isJSON ? await response.json() : null;
  if (!response.ok || !isJSON) {
    throw Object.assign(new Error(result?.error || 'The shared invoice server is unavailable.'), { noServer:!isJSON });
  }
  return result;
}

pagesLogin.addEventListener('cancel',event => event.preventDefault());
$('#pages-login-form').addEventListener('submit',async event => {
  event.preventDefault();
  if (!pagesBackend || window.top !== window.self) return;
  const pin = $('#pages-pin');
  const button = event.submitter;
  const error = $('#pages-login-error');
  button.disabled = true;
  error.textContent = '';
  try {
    const session = await api('pages-session',{method:'POST',body:new URLSearchParams({pin:pin.value})});
    pagesToken = session.token;
    pin.value = '';
    workspace.hidden = false;
    pagesLogin.close();
    await load();
  } catch (failure) {
    error.textContent = failure.message;
    pin.select();
  } finally {
    button.disabled = false;
  }
});

async function load() {
  try {
    invoices = await api('invoices');
    if (!Array.isArray(invoices)) throw new Error('The invoice server returned an unexpected result.');
    if (!reportMonthInitialized) month.value = latestReportMonth() || month.value;
    reportMonthInitialized = true;
    $('#connection').hidden = false;
    notice();
  } catch (error) {
    invoices = [];
    standalone = error.noServer === true;
    notice(standalone ? 'Preview only. Use sample invoices to explore the report.' : error.message,!standalone);
  }
  document.querySelectorAll('[data-upload], #manual').forEach(button => button.disabled = standalone);
  render();
}

function samples(selected) {
  const months = [...previousMonths(selected)].reverse().concat(selected);
  const items = [
    ['Fresh Field Produce','Choy sum','kg',[4.25,4.70,5.10,7.20],[54,60,72,88]],
    ['Northside Poultry','Chicken breast','kg',[12.1,12.5,12.25,14.15],[110,125,121,138]],
    ['Fresh Field Produce','Cucumber','kg',[4.8,5.5,4.3,4.05],[65,56,52,62]],
    ['Market Lane Supply','Red onion','kg',[3.9,4.2,3.95,4.15],[44,50,55,64]],
    ['Northside Poultry','Chicken thigh','kg',[10.25,10.8,10.6,10.55],[70,74,86,90]],
  ];
  return months.flatMap((date, index) => items.map(([supplier,item,unit,prices,quantities], row) => ({
    id:'sample-' + index + '-' + row, supplier, currency:'MYR', date:date + '-04', number:'SAMPLE-' + index + '-' + (row+1),
    filename:'Sample', status:'approved',
    lines:[{ item, unit, quantity:quantities[index], cents:Math.round(prices[index]*quantities[index]*100) }],
  })));
}

function currentInvoices() {
  return example ? samples(month.value || today.slice(0,7)) : invoices;
}

function latestReportMonth() {
  let latest = '';
  for (const invoice of invoices) {
    if (invoice.status !== 'approved' || !invoice.lines?.length) continue;
    const period = invoice.date?.slice(0,7);
    if (isMonth(period) && period > latest) latest = period;
  }
  return latest;
}

function render() {
  if (!isMonth(month.value)) return;
  renderCosts();
  renderInvoices();
}

function renderCosts() {
  const rows = costs(currentInvoices(),month.value);
  $('#sample').hidden = rows.length > 0;
  $('#report').hidden = !rows.length;
  if (!rows.length && latestReport) {
    const latest = latestReportMonth();
    $('#empty-report-title').textContent = `No confirmed costs for ${monthName(month.value)}`;
    $('#empty-report-description').textContent = latest
      ? 'Choose a different report month to see your saved costs.'
      : 'Confirm an invoice to see its costs in the monthly report.';
    latestReport.hidden = !latest;
    $('#demo').hidden = !!latest;
  }
  const max = (field, predicate = () => true) => [...rows].filter(row => row[field] !== null && predicate(row)).sort((a,b) => b[field]-a[field])[0];
  const increased = max('changePct', row => row.changePct > 0);
  const fluctuated = max('volatility');
  const impact = max('impact', row => row.impact > 0 && row.currency === 'MYR');
  const pending = currentInvoices().filter(invoice => invoice.status === 'review').length;
  const totals = [
    ['Largest price rise',increased ? percent(increased.changePct) : '—',increased ? increased.item : 'No comparable increase','primary-tile'],
    ['Largest price swing',fluctuated ? number(fluctuated.volatility*100,1) + '%' : '—',fluctuated ? fluctuated.item : 'Two months needed'],
    ['Highest added cost',impact ? 'RM ' + number(impact.impact) : '—',impact ? impact.item : 'No comparable increase','cost-tile'],
    ['Invoices to review',String(pending),pending ? 'Awaiting confirmation' : 'Review queue clear',pending ? 'waiting-tile' : 'done-tile'],
  ];
  $('#highlights').replaceChildren(...totals.map(([label, metric, description, tone]) => {
    const card = element('article',undefined,'card');
    if (tone) card.classList.add(tone);
    card.append(element('h2',label),element('strong',metric),element('p',description));
    return card;
  }));
  if (!rows.length) return;
  const columns = ['Supplier / item',monthName(month.value), ...previousMonths(month.value).map(monthName),
    'Prior avg.', 'Change', 'Fluctuation', 'Cost impact'];
  $('#cost-head').replaceChildren(...columns.map((label,index) => {
    const th = element('th',label,index ? 'numeric' : '');
    th.scope = 'col';
    return th;
  }));
  const search = $('#search').value.trim().toLowerCase();
  const sort = $('#sort').value;
  const filtered = rows.filter(row => (row.supplier + ' ' + row.item).toLowerCase().includes(search));
  if (sort !== 'supplier') {
    const metric = sort === 'change' ? 'changePct' : sort;
    filtered.sort((a,b) => sort === 'impact' && a.currency !== b.currency ?
      a.currency.localeCompare(b.currency) : (b[metric] ?? -Infinity) - (a[metric] ?? -Infinity));
  }
  const tbody = $('#cost-rows');
  tbody.replaceChildren(...filtered.map(row => {
    const tr = element('tr');
    const labels = element('td');
    labels.append(element('strong',row.item),element('span',row.supplier + ' · ' + row.currency + '/' + row.unit,'coverage'));
    const baseline = element('td',amount(row.baseline),'numeric');
    baseline.append(element('span',row.coverage + '/3 prior months','coverage'));
    const change = element('td',percent(row.changePct),'numeric');
    if (row.change > 0) change.classList.add('change-up');
    if (row.change < 0) change.classList.add('change-down');
    change.append(element('span',signed(row.change) + ' / ' + row.unit,'coverage'));
    tr.append(labels,element('td',amount(row.currentCost),'numeric'),...row.past.map(value => element('td',amount(value),'numeric')),
      baseline,change,element('td',row.volatility === null ? '—' : number(row.volatility*100,1) + '%','numeric'),
      element('td',row.impact === null ? '—' : row.currency + ' ' + signed(row.impact),'numeric'));
    return tr;
  }));
  if (!filtered.length) emptyRow(tbody,columns.length,'No items match your search.');
}

function emptyRow(tbody, columns, message) {
  const row = element('tr');
  const cell = element('td',message,'muted');
  cell.colSpan = columns;
  row.append(cell);
  tbody.append(row);
}

function renderInvoices() {
  const entries = currentInvoices();
  const count = entries.filter(invoice => invoice.status === 'review').length;
  $('#nav-count').textContent = count;
  $('#nav-count').hidden = !count;
  const tbody = $('#invoice-rows');
  tbody.replaceChildren(...entries.map(invoice => {
    const row = element('tr');
    const cell = element('td');
    const queue = invoice.status === 'queued';
    const label = queue ? 'Waiting for scan' : invoice.status === 'review' ? 'Needs review' : 'Approved';
    cell.append(element('span',label,'status ' + invoice.status));
    const action = element('td');
    if (!example) {
      const button = element('button',queue ? 'Check scan' : invoice.status === 'review' ? 'Review' : 'Open');
      button.type = 'button';
      button.addEventListener('click',async () => {
        if (!queue) return openInvoice(invoice);
        button.disabled = true;
        try {
          const scanned = await api('invoices/' + invoice.id);
          if (scanned.status === 'queued') return notice('This invoice is saved and waiting for the scanner.');
          invoices = [scanned,...invoices.filter(item => item.id !== invoice.id)];
          render();
          openInvoice(scanned,scanOutcome(scanned));
        } catch (error) { notice(error.message,true); }
        finally { button.disabled = false; }
      });
      action.append(button);
    }
    row.append(element('td',invoice.number || invoice.filename),element('td',invoice.supplier || '—'),
      element('td',invoice.date || '—'),cell,action);
    return row;
  }));
  if (!entries.length) emptyRow(tbody,5,'Upload a scan or enter a historical invoice to get started.');
}

function view(name) {
  document.querySelectorAll('[data-view]').forEach(button => {
    if (button.dataset.view === name) button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  });
  $('#costs-page').hidden = name !== 'costs';
  $('#invoices-page').hidden = name !== 'invoices';
}

function openInvoice(invoice = null, outcome = null) {
  active = invoice;
  $('#editor-title').textContent = invoice ? 'Review invoice' : 'Enter historical invoice';
  $('#editor-note').textContent = invoice ? (invoice.note || invoice.filename) : 'Enter the invoice date as recorded by the supplier.';
  for (const name of ['supplier','number','date','currency']) form.elements[name].value = invoice?.[name] || (name === 'currency' ? 'MYR' : '');
  $('#form-error').textContent = '';
  $('#scan-result').hidden = !outcome;
  if (outcome) {
    $('#scan-result').classList.toggle('needs-entry',outcome.needsEntry);
    $('#scan-result-title').textContent = outcome.title;
    $('#scan-result-detail').textContent = outcome.detail;
  }
  $('#line-rows').replaceChildren();
  (invoice?.lines?.length ? invoice.lines : [{}]).forEach(addLine);
  const original = $('#original');
  original.hidden = !invoice || invoice.filename === 'Historical entry';
  if (!original.hidden) {
    original.href = pagesBackend ? '#' : apiURL('invoices/' + invoice.id + '/original');
    original.textContent = pagesBackend ? 'Download original' : 'Open or download original';
  }
  $('#scan-details').hidden = !invoice?.text;
  $('#scan-details').open = false;
  $('#scan-text').textContent = invoice?.text || '';
  editor.showModal();
}

$('#original').addEventListener('click',async event => {
  if (!pagesBackend) return;
  event.preventDefault();
  const {id,filename} = active;
  try {
    const response = await apiRequest('invoices/' + id + '/original');
    if (!response.ok) throw new Error((await response.json()).error);
    const url = URL.createObjectURL(await response.blob());
    const download = document.createElement('a');
    download.href = url;
    download.download = filename;
    download.click();
    setTimeout(() => URL.revokeObjectURL(url),30000);
  } catch (error) {
    $('#form-error').textContent = error.message;
  }
});

function addLine(line = {}) {
  const row = element('fieldset',undefined,'invoice-item');
  row.append(element('legend','Invoice item'));
  const fields = [['Item','text',line.item,200],['Base unit','text',line.unit,40],['Quantity','number',line.quantity],
    ['Net cost','number',line.cents === undefined ? '' : (line.cents/100).toFixed(2)]];
  for (const [name,type,value,limit] of fields) {
    const label = element('label',name);
    const field = element('input');
    field.type = type;
    field.value = value ?? '';
    field.required = true;
    if (type === 'number') {
      field.min = name === 'Quantity' ? '0.000001' : '0';
      field.step = name === 'Quantity' ? 'any' : '0.01';
    } else field.maxLength = limit;
    label.append(field);
    row.append(label);
  }
  const remove = element('button','Remove');
  remove.type = 'button';
  remove.addEventListener('click',() => {
    row.remove();
    if (!$('#line-rows').childElementCount) addLine();
  });
  row.append(remove);
  $('#line-rows').append(row);
}

document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click',() => view(button.dataset.view)));
document.querySelectorAll('[data-upload]').forEach(button => button.addEventListener('click',() => {
  if (!busy) intake.showModal();
}));
document.querySelectorAll('[data-pick]').forEach(button => button.addEventListener('click',() => {
  $('#' + button.dataset.pick).click();
}));
$('#close-intake').addEventListener('click',() => intake.close());
intake.addEventListener('cancel',event => { if (busy) event.preventDefault(); });
intake.addEventListener('close',() => { $('#intake-error').hidden = true; });
$('#manual').addEventListener('click',() => openInvoice());
$('#demo').addEventListener('click',() => {
  example = true;
  notice('Sample invoices are for preview only.');
  const exit = element('button','Exit sample');
  exit.type = 'button';
  exit.addEventListener('click',() => {
    example = false;
    notice(standalone ? 'Preview only. Use sample invoices to explore the report.' : '');
    render();
  });
  $('#notice').append(' ',exit);
  render();
});
month.addEventListener('change',() => {
  reportMonthInitialized = true;
  render();
});
latestReport?.addEventListener('click',() => {
  month.value = latestReportMonth() || month.value;
  render();
});
$('#search').addEventListener('input',renderCosts);
$('#sort').addEventListener('change',renderCosts);
$('#close-editor').addEventListener('click',() => editor.close());
editor.addEventListener('cancel',event => { if (busy) event.preventDefault(); });
for (const dialog of [intake,editor]) {
  dialog.addEventListener('click',event => {
    if (busy || event.target !== dialog) return;
    const {left,right,top,bottom} = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
      dialog.close();
    }
  });
}
$('#add-line').addEventListener('click',() => addLine());

function progress(value, phase) {
  $('#scan-progress').value = value;
  $('#scan-percent').textContent = value + '%';
  if ($('#scan-phase').textContent !== phase) $('#scan-phase').textContent = phase;
}

function scanOutcome(invoice, duplicate = false) {
  const count = invoice.lines?.length ?? 0;
  return {
    title:duplicate ? 'Invoice already uploaded' : count ? 'Scan successful · 100%' : 'Upload complete · 100%',
    detail:invoice.status === 'approved' ? 'This invoice has already been confirmed.' :
      count ? `${count} item${count === 1 ? '' : 's'} found. Check the details before confirming.` :
        'No item lines were recognized. Compare with the original and enter the items before confirming.',
    needsEntry:!count,
  };
}

function uploadInvoice(file) {
  const formats = {pdf:'application/pdf',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',heic:'image/heic',heif:'image/heif'};
  const guessed = formats[file.name.split('.').at(-1).toLowerCase()];
  const mime = Object.values(formats).includes(file.type) ? file.type : guessed;
  if (!mime) throw new Error('Choose a PDF, JPG, PNG or HEIC invoice.');
  if (file.size > 12 * 1024 * 1024) throw new Error('Choose an invoice under 12 MB.');
  return new Promise((resolve,reject) => {
    const request = new XMLHttpRequest();
    request.open('POST',apiURL('invoices'));
    request.responseType = 'json';
    request.timeout = 180000;
    request.setRequestHeader('Content-Type',mime);
    request.setRequestHeader('X-File-Name',encodeURIComponent(file.name));
    if (pagesToken) request.setRequestHeader('Authorization','Bearer ' + pagesToken);
    request.upload.addEventListener('progress',event => {
      if (event.lengthComputable) progress(Math.round(event.loaded / event.total * 70),'Uploading invoice');
    });
    request.upload.addEventListener('load',() => progress(70,'Reading invoice'));
    request.addEventListener('load',() => {
      if (pagesBackend && request.status === 401) requestSignIn();
      if (request.status >= 200 && request.status < 300 && request.response?.invoice) resolve(request.response);
      else reject(new Error(request.response?.error || 'Upload failed. Try again.'));
    });
    request.addEventListener('error',() => reject(new Error('Connection lost. Try uploading again.')));
    request.addEventListener('timeout',() => reject(new Error('Upload timed out. Try again.')));
    request.send(file);
  });
}

async function scanFile(event) {
  const file = event.currentTarget.files[0];
  event.currentTarget.value = '';
  if (!file || busy) return;
  busy = true;
  example = false;
  $('#intake-error').hidden = true;
  $('#intake-options').hidden = true;
  $('#intake-progress').hidden = false;
  $('#close-intake').disabled = true;
  $('#scan-filename').textContent = file.name;
  progress(0,'Uploading invoice');
  try {
    const result = await uploadInvoice(file);
    let invoice = result.invoice;
    const replace = current => { invoices = [current,...invoices.filter(item => item.id !== current.id)]; };
    replace(invoice);
    if (invoice.status === 'queued') {
      progress(75,'Reading invoice');
      const deadline = Date.now() + 75000;
      while (invoice.status === 'queued' && Date.now() < deadline) {
        await wait(2500);
        invoice = await api('invoices/' + invoice.id);
      }
      replace(invoice);
    }
    notice();
    view('invoices');
    render();
    intake.close();
    if (invoice.status === 'queued') {
      notice('Invoice saved. Check its scan status in Invoices.');
    } else {
      progress(100,'Upload complete');
      openInvoice(invoice,scanOutcome(invoice,result.duplicate));
    }
  } catch (error) {
    $('#intake-error').textContent = error.message;
    $('#intake-error').hidden = false;
  } finally {
    busy = false;
    $('#intake-progress').hidden = true;
    $('#intake-options').hidden = false;
    $('#close-intake').disabled = false;
  }
}
$('#file').addEventListener('change',scanFile);
$('#camera').addEventListener('change',scanFile);

form.addEventListener('submit',async event => {
  event.preventDefault();
  if (busy) return;
  const selected = active;
  const fields = Object.fromEntries(new FormData(form));
  const lines = [...$('#line-rows').children].map(row => {
    const [item,unit,quantity,cost] = [...row.querySelectorAll('input')].map(input => input.value);
    return {item,unit,quantity:Number(quantity),cents:Math.round(Number(cost)*100)};
  });
  busy = true;
  const button = form.querySelector('[type=submit]');
  button.disabled = true;
  button.setAttribute('aria-busy','true');
  $('#close-editor').disabled = true;
  try {
    const saved = await api('approve',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...fields,lines,id:selected?.id,version:selected?.version})});
    invoices = [saved,...invoices.filter(invoice => invoice.id !== saved.id)];
    example = false;
    month.value = saved.date.slice(0,7);
    editor.close();
    render();
    notice('Invoice confirmed. The items are included in monthly costs.',false,true);
  } catch (error) { $('#form-error').textContent = error.message; }
  finally {
    busy = false;
    button.disabled = false;
    button.removeAttribute('aria-busy');
    $('#close-editor').disabled = false;
  }
});

if (!pagesBackend) {
  workspace.hidden = false;
  load();
} else if (window.top === window.self) {
  requestSignIn();
}
