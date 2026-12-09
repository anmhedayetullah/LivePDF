import { downloadBlob, setupDropzone } from '../core/utils.js';
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  ShadingType,
  PageBreak,
  HeadingLevel
} from 'https://cdn.jsdelivr.net/npm/docx@8.5.0/+esm';

pdfjsLib.GlobalWorkerOptions.workerSrc =
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

// DOM Elements
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const workspaceSection = document.getElementById('workspaceSection');
const statusAlert = document.getElementById('statusAlert');
const changeFileBtn = document.getElementById('changeFileBtn');
const reconvertBtn = document.getElementById('reconvertBtn');

const fileNameDisplay = document.getElementById('fileNameDisplay');
const fileStatsDisplay = document.getElementById('fileStatsDisplay');

const conversionModeSelect = document.getElementById('conversionModeSelect');
const pageRangeInput = document.getElementById('pageRangeInput');
const fontFamilySelect = document.getElementById('fontFamilySelect');

const progressBox = document.getElementById('progressBox');
const progressLabel = document.getElementById('progressLabel');
const progressPct = document.getElementById('progressPct');
const progressBar = document.getElementById('progressBar');

const preserveHeadingsCheck = document.getElementById('preserveHeadingsCheck');
const preserveTablesCheck = document.getElementById('preserveTablesCheck');
const pageBreaksCheck = document.getElementById('pageBreaksCheck');

const previewTabBtn = document.getElementById('previewTabBtn');
const editTextTabBtn = document.getElementById('editTextTabBtn');
const visualPreviewPanel = document.getElementById('visualPreviewPanel');
const rawEditorTextarea = document.getElementById('rawEditorTextarea');
const charCountLabel = document.getElementById('charCountLabel');

const outputFilenameInput = document.getElementById('outputFilename');
const downloadDocxBtn = document.getElementById('downloadDocxBtn');

// State
let pdfJsDoc = null;
let convertedPages = [];
let isBusy = false;
let isRawEditedManually = false;

lucide.createIcons();

function normalizeFiles(input) {
  if (!input) return [];
  if (input instanceof File) return [input];
  if (input.target && input.target.files) return Array.from(input.target.files);
  if (Array.isArray(input)) return input;
  if (typeof input.length === 'number') return Array.from(input);
  return [];
}

setupDropzone(dropzone, fileInput, (incoming) => {
  handleFileSelected(normalizeFiles(incoming));
});

fileInput.addEventListener('change', (e) => {
  const files = normalizeFiles(e.target.files);
  if (files.length) handleFileSelected(files);
});

changeFileBtn.addEventListener('click', () => {
  if (isBusy) return;
  fileInput.value = '';
  fileInput.click();
});

reconvertBtn.addEventListener('click', () => {
  if (pdfJsDoc && !isBusy) {
    isRawEditedManually = false;
    runConversion();
  }
});

// View Tabs
previewTabBtn.addEventListener('click', () => {
  previewTabBtn.className = 'px-3.5 py-1.5 rounded-lg bg-white text-stone-900 shadow-sm transition';
  editTextTabBtn.className = 'px-3.5 py-1.5 rounded-lg text-stone-600 hover:text-stone-900 transition';
  visualPreviewPanel.classList.remove('hidden');
  rawEditorTextarea.classList.add('hidden');
  renderVisualPreview();
});

editTextTabBtn.addEventListener('click', () => {
  editTextTabBtn.className = 'px-3.5 py-1.5 rounded-lg bg-white text-stone-900 shadow-sm transition';
  previewTabBtn.className = 'px-3.5 py-1.5 rounded-lg text-stone-600 hover:text-stone-900 transition';
  visualPreviewPanel.classList.add('hidden');
  rawEditorTextarea.classList.remove('hidden');
  if (!isRawEditedManually) {
    rawEditorTextarea.value = blocksToPlainText(convertedPages);
  }
  updateCounts();
});

rawEditorTextarea.addEventListener('input', () => {
  isRawEditedManually = true;
  updateCounts();
});

preserveHeadingsCheck.addEventListener('change', () => {
  isRawEditedManually = false;
  if (pdfJsDoc && !isBusy) runConversion();
});

preserveTablesCheck.addEventListener('change', () => {
  isRawEditedManually = false;
  if (pdfJsDoc && !isBusy) runConversion();
});

function showAlert(message, type = 'error') {
  statusAlert.classList.remove(
    'hidden',
    'bg-red-50',
    'text-red-700',
    'border-red-200',
    'bg-emerald-50',
    'text-emerald-700',
    'border-emerald-200'
  );
  statusAlert.classList.add('border');
  if (type === 'error') {
    statusAlert.classList.add('bg-red-50', 'text-red-700', 'border-red-200');
  } else {
    statusAlert.classList.add('bg-emerald-50', 'text-emerald-700', 'border-emerald-200');
  }
  statusAlert.textContent = message;
}

function hideAlert() {
  statusAlert.classList.add('hidden');
}

function setProgress(pct, text) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  progressBox.classList.remove('hidden');
  progressBar.style.width = `${clamped}%`;
  progressPct.textContent = `${clamped}%`;
  if (text) progressLabel.textContent = text;
}

function hideProgress() {
  progressBox.classList.add('hidden');
  progressBar.style.width = '0%';
  progressPct.textContent = '0%';
}

function escapeHtml(str) {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function updateCounts() {
  const textForCount = !rawEditorTextarea.classList.contains('hidden')
    ? rawEditorTextarea.value
    : blocksToPlainText(convertedPages);
  const words = textForCount.trim() ? textForCount.trim().split(/\s+/).length : 0;
  const pageTotal = pdfJsDoc ? pdfJsDoc.numPages : 0;
  fileStatsDisplay.textContent = `${convertedPages.length}/${pageTotal} pages • ${words} words`;
  charCountLabel.textContent = `${textForCount.length} characters`;
}

function resolvePages(maxPage) {
  const raw = (pageRangeInput.value || '').trim();
  if (!raw) {
    return { pages: Array.from({ length: maxPage }, (_, i) => i + 1) };
  }
  const set = new Set();
  for (const part of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
    if (part.includes('-')) {
      const [aStr, bStr] = part.split('-').map((s) => s.trim());
      const a = Number(aStr);
      const b = Number(bStr);
      if (!Number.isInteger(a) || !Number.isInteger(b)) {
        return { error: `Invalid range "${part}". Use format like 1-3, 5.` };
      }
      for (let p = Math.max(1, Math.min(a, b)); p <= Math.min(maxPage, Math.max(a, b)); p++) {
        set.add(p);
      }
    } else {
      const p = Number(part);
      if (!Number.isInteger(p) || p < 1 || p > maxPage) {
        return { error: `Page "${part}" must be between 1 and ${maxPage}.` };
      }
      set.add(p);
    }
  }
  return { pages: Array.from(set).sort((x, y) => x - y) };
}

async function loadTesseract() {
  if (window.Tesseract && typeof window.Tesseract.createWorker === 'function') {
    return window.Tesseract;
  }
  try {
    const mod = await import('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.esm.min.js');
    if (mod && typeof mod.createWorker === 'function') return mod;
  } catch (_) {}

  await new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-tesseract="true"]');
    if (existing) {
      if (window.Tesseract) return resolve();
      existing.addEventListener('load', resolve, { once: true });
      existing.addEventListener('error', reject, { once: true });
      return;
    }
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    s.async = true;
    s.dataset.tesseract = 'true';
    s.onload = resolve;
    s.onerror = reject;
    document.head.appendChild(s);
  });

  if (!window.Tesseract) throw new Error('OCR library unavailable.');
  return window.Tesseract;
}

function buildStructuredBlocksFromNative(items, { detectHeadings, detectTables }) {
  const positioned = items
    .filter((it) => it && typeof it.str === 'string' && it.str.trim() !== '')
    .map((it) => {
      const tr = it.transform || [12, 0, 0, 12, 0, 0];
      const fontHeight = Math.max(8, Math.abs(tr[3]) || Math.abs(tr[0]) || 12);
      return {
        str: it.str,
        x: tr[4] || 0,
        y: tr[5] || 0,
        fontHeight
      };
    });

  if (!positioned.length) return [];

  const sizes = positioned.map((p) => Math.round(p.fontHeight * 10) / 10).sort((a, b) => a - b);
  const bodySize = sizes[Math.floor(sizes.length * 0.6)] || 12;

  positioned.sort((a, b) => {
    const dy = b.y - a.y;
    if (Math.abs(dy) > 4) return dy;
    return a.x - b.x;
  });

  const rows = [];
  let curRow = [];
  let curY = null;

  for (const item of positioned) {
    if (curY === null || Math.abs(item.y - curY) <= 4) {
      curRow.push(item);
      if (curY === null) curY = item.y;
    } else {
      rows.push(curRow);
      curRow = [item];
      curY = item.y;
    }
  }
  if (curRow.length) rows.push(curRow);

  const blocks = [];
  let pendingTableRows = [];
  let paragraphBuffer = '';

  function flushParagraph() {
    if (paragraphBuffer.trim()) {
      blocks.push({ type: 'p', text: paragraphBuffer.trim() });
      paragraphBuffer = '';
    }
  }

  function flushTable() {
    if (!pendingTableRows.length) return;
    if (pendingTableRows.length >= 2) {
      blocks.push({ type: 'table', rows: pendingTableRows });
    } else {
      pendingTableRows[0].forEach((cellText) => {
        if (cellText.trim()) blocks.push({ type: 'p', text: cellText.trim() });
      });
    }
    pendingTableRows = [];
  }

  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    const maxFont = Math.max(...row.map((r) => r.fontHeight));

    const cols = [];
    let colTokens = [row[0]];
    let prevEnd = row[0].x + row[0].str.length * (row[0].fontHeight * 0.45);

    for (let i = 1; i < row.length; i++) {
      const tok = row[i];
      const gap = tok.x - prevEnd;
      if (detectTables && gap > 26) {
        cols.push(colTokens.map((t) => t.str).join(' ').replace(/\s+/g, ' ').trim());
        colTokens = [tok];
      } else {
        if (gap > 5 && !colTokens[colTokens.length - 1].str.endsWith(' ') && !tok.str.startsWith(' ')) {
          colTokens.push({ ...tok, str: ' ' + tok.str });
        } else {
          colTokens.push(tok);
        }
      }
      prevEnd = Math.max(prevEnd, tok.x + tok.str.length * (tok.fontHeight * 0.45));
    }
    cols.push(colTokens.map((t) => t.str).join('').replace(/\s+/g, ' ').trim());
    const cleanCols = cols.filter(Boolean);

    if (detectTables && cleanCols.length >= 2) {
      flushParagraph();
      pendingTableRows.push(cleanCols);
      continue;
    }

    flushTable();
    const lineText = cleanCols.join(' ').trim();
    if (!lineText) continue;

    const bulletMatch = detectHeadings && lineText.match(/^([•▪◦▸\-*]|\d+[.)])\s+(.*)$/);
    if (bulletMatch) {
      flushParagraph();
      blocks.push({
        type: 'li',
        prefix: /^\d+[.)]/.test(bulletMatch[1]) ? bulletMatch[1] : '•',
        text: bulletMatch[2].trim()
      });
      continue;
    }

    if (detectHeadings && maxFont >= bodySize * 1.22 && lineText.length <= 120) {
      flushParagraph();
      const level = maxFont >= bodySize * 1.55 ? 'h1' : maxFont >= bodySize * 1.35 ? 'h2' : 'h3';
      blocks.push({ type: level, text: lineText });
      continue;
    }

    if (!paragraphBuffer) {
      paragraphBuffer = lineText;
    } else if (paragraphBuffer.endsWith('-')) {
      paragraphBuffer = paragraphBuffer.slice(0, -1) + lineText;
    } else if (/[.!?:;]$/.test(paragraphBuffer) && lineText.length < 70 && /^[A-Z]/.test(lineText)) {
      flushParagraph();
      paragraphBuffer = lineText;
    } else {
      paragraphBuffer += ' ' + lineText;
    }
  }

  flushTable();
  flushParagraph();
  return blocks;
}

function buildStructuredBlocksFromOcr(ocrText, { detectHeadings }) {
  const lines = String(ocrText || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean);

  const blocks = [];
  let buf = '';

  const flush = () => {
    if (buf.trim()) {
      blocks.push({ type: 'p', text: buf.trim() });
      buf = '';
    }
  };

  for (const line of lines) {
    const bMatch = detectHeadings && line.match(/^([•▪◦▸\-*]|\d+[.)])\s+(.*)$/);
    if (bMatch) {
      flush();
      blocks.push({
        type: 'li',
        prefix: /^\d+[.)]/.test(bMatch[1]) ? bMatch[1] : '•',
        text: bMatch[2].trim()
      });
      continue;
    }

    const looksLikeHeading =
      detectHeadings &&
      line.length <= 70 &&
      !/[.!?;]$/.test(line) &&
      (/^[A-Z][A-Za-z0-9\s,&:-]{2,}$/.test(line) || /^[\u0980-\u09FF\s:]{3,50}$/.test(line));

    if (looksLikeHeading && line.split(/\s+/).length <= 8) {
      flush();
      blocks.push({ type: 'h2', text: line });
      continue;
    }

    if (!buf) buf = line;
    else if (buf.endsWith('-')) buf = buf.slice(0, -1) + line;
    else if (/[.!?:;]$/.test(buf)) {
      flush();
      buf = line;
    } else buf += ' ' + line;
  }

  flush();
  return blocks;
}

async function renderPageCanvas(page, scale = 2.4) {
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas;
}

function blocksToPlainText(pagesArr) {
  const parts = [];
  for (const p of pagesArr) {
    parts.push(`--- Page ${p.pageNum} ---`);
    for (const b of p.blocks || []) {
      if (b.type === 'table') {
        for (const r of b.rows || []) {
          parts.push((r || []).join(' | '));
        }
      } else if (b.type === 'li') {
        parts.push(`${b.prefix || '•'} ${b.text || ''}`);
      } else if (b.text) {
        parts.push(b.text);
      }
    }
  }
  return parts.join('\n\n');
}

function parsePlainTextToBlocks(rawText) {
  const pages = [];
  let curPage = { pageNum: 1, blocks: [] };
  let tableBuf = [];

  const flushTable = () => {
    if (tableBuf.length) {
      curPage.blocks.push({ type: 'table', rows: tableBuf });
      tableBuf = [];
    }
  };

  for (const rawLine of String(rawText || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      flushTable();
      continue;
    }
    const pMatch = line.match(/^---\s*Page\s+(\d+)\s*---$/i);
    if (pMatch) {
      flushTable();
      if (curPage.blocks.length) pages.push(curPage);
      curPage = { pageNum: Number(pMatch[1]) || pages.length + 1, blocks: [] };
      continue;
    }
    if (line.includes(' | ')) {
      tableBuf.push(line.split(' | ').map((c) => c.trim()));
      continue;
    }
    flushTable();
    const liMatch = line.match(/^([•\-*]|\d+[.)])\s+(.*)$/);
    if (liMatch) {
      curPage.blocks.push({ type: 'li', prefix: liMatch[1], text: liMatch[2] });
    } else {
      curPage.blocks.push({ type: 'p', text: line });
    }
  }

  flushTable();
  if (curPage.blocks.length || !pages.length) pages.push(curPage);
  return pages;
}

function renderVisualPreview() {
  if (!convertedPages.length) {
    visualPreviewPanel.innerHTML = '<p class="text-stone-400 text-sm italic">No content found.</p>';
    updateCounts();
    return;
  }

  const html = [];
  for (const p of convertedPages) {
    html.push(
      `<div class="text-[11px] font-bold uppercase tracking-wider text-coral border-b border-stone-200 pb-1">Page ${p.pageNum}</div>`
    );

    for (const b of p.blocks || []) {
      if (b.type === 'h1') {
        html.push(`<h3 class="text-xl font-extrabold text-stone-900">${escapeHtml(b.text)}</h3>`);
      } else if (b.type === 'h2') {
        html.push(`<h4 class="text-lg font-bold text-stone-900">${escapeHtml(b.text)}</h4>`);
      } else if (b.type === 'h3') {
        html.push(`<h5 class="text-base font-bold text-stone-800">${escapeHtml(b.text)}</h5>`);
      } else if (b.type === 'li') {
        html.push(
          `<div class="pl-3 flex items-start gap-2 text-sm text-stone-800"><span class="font-bold text-coral">${escapeHtml(b.prefix || '•')}</span><span>${escapeHtml(b.text)}</span></div>`
        );
      } else if (b.type === 'table') {
        const rowsHtml = (b.rows || [])
          .map(
            (r, rIdx) =>
              `<tr class="${rIdx === 0 ? 'bg-stone-100 font-bold' : 'bg-white'}">${(r || [])
                .map((c) => `<td class="border border-stone-300 px-3 py-1.5 text-xs text-stone-800">${escapeHtml(c)}</td>`)
                .join('')}</tr>`
          )
          .join('');
        html.push(`<div class="overflow-x-auto"><table class="w-full border-collapse border border-stone-300 rounded-lg">${rowsHtml}</table></div>`);
      } else {
        html.push(`<p class="text-sm text-stone-700">${escapeHtml(b.text)}</p>`);
      }
    }
  }

  visualPreviewPanel.innerHTML = html.join('');
  updateCounts();
}

async function handleFileSelected(files) {
  if (isBusy) return;
  hideAlert();

  const file = files[0];
  if (!file || (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf'))) {
    showAlert('Please select a valid .pdf file.');
    return;
  }

  isBusy = true;
  isRawEditedManually = false;
  dropzone.classList.add('hidden');
  workspaceSection.classList.remove('hidden');
  fileNameDisplay.textContent = file.name;
  outputFilenameInput.value = file.name.replace(/\.pdf$/i, '');
  convertedPages = [];
  visualPreviewPanel.innerHTML = '<p class="text-stone-400 text-sm">Preparing document...</p>';
  setProgress(5, 'Loading PDF document...');

  try {
    const buf = await file.arrayBuffer();
    pdfJsDoc = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    await runConversion(true);
  } catch (err) {
    console.error(err);
    dropzone.classList.remove('hidden');
    workspaceSection.classList.add('hidden');
    hideProgress();
    showAlert(
      err?.name === 'PasswordException'
        ? 'This PDF is password-protected. Please unlock it first.'
        : 'Unable to load this PDF. Make sure it is not corrupted.'
    );
  } finally {
    isBusy = false;
    lucide.createIcons();
  }
}

async function runConversion(alreadyBusy = false) {
  if (!pdfJsDoc) return;
  if (!alreadyBusy && isBusy) return;
  if (!alreadyBusy) isBusy = true;

  hideAlert();
  const pageRes = resolvePages(pdfJsDoc.numPages);
  if (pageRes.error) {
    showAlert(pageRes.error);
    if (!alreadyBusy) isBusy = false;
    return;
  }

  const mode = conversionModeSelect.value;
  const lang = 'eng';
  const detectHeadings = preserveHeadingsCheck.checked;
  const detectTables = preserveTablesCheck.checked;
  const targetPages = pageRes.pages;

  reconvertBtn.disabled = true;
  downloadDocxBtn.disabled = true;
  convertedPages = [];
  let ocrWorker = null;

  try {
    for (let i = 0; i < targetPages.length; i++) {
      const pageNum = targetPages[i];
      const base = (i / targetPages.length) * 100;
      const span = 100 / targetPages.length;

      setProgress(base + span * 0.15, `Analyzing Page ${pageNum} of ${pdfJsDoc.numPages}...`);
      const page = await pdfJsDoc.getPage(pageNum);

      let blocks = [];
      if (mode !== 'ocr') {
        const textContent = await page.getTextContent();
        blocks = buildStructuredBlocksFromNative(textContent.items || [], {
          detectHeadings,
          detectTables
        });
      }

      const totalChars = blocks.reduce(
        (acc, b) =>
          acc +
          (b.text ? b.text.length : 0) +
          (b.rows ? b.rows.flat().join('').length : 0),
        0
      );

      if (mode === 'ocr' || (mode === 'auto' && totalChars < 15)) {
        if (!ocrWorker) {
          setProgress(base + span * 0.25, 'Starting OCR for scanned pages...');
          const Tesseract = await loadTesseract();
          ocrWorker = await Tesseract.createWorker(lang);
        }
        setProgress(base + span * 0.45, `Running OCR on Page ${pageNum}...`);
        const canvas = await renderPageCanvas(page, 2.5);
        const { data } = await ocrWorker.recognize(canvas);
        blocks = buildStructuredBlocksFromOcr(data?.text || '', { detectHeadings });
      }

      convertedPages.push({ pageNum, blocks });
      setProgress(((i + 1) / targetPages.length) * 100, `Converted Page ${pageNum}...`);
    }

    rawEditorTextarea.value = blocksToPlainText(convertedPages);
    renderVisualPreview();
    showAlert(`Converted ${convertedPages.length} page(s). Ready to download as Word (.docx).`, 'success');
  } catch (err) {
    console.error(err);
    showAlert('Conversion failed. Check your connection if using OCR or try another PDF.');
  } finally {
    if (ocrWorker) {
      try {
        await ocrWorker.terminate();
      } catch (_) {}
    }
    hideProgress();
    reconvertBtn.disabled = false;
    downloadDocxBtn.disabled = false;
    if (!alreadyBusy) isBusy = false;
    lucide.createIcons();
  }
}

downloadDocxBtn.addEventListener('click', async () => {
  const pagesData = !rawEditorTextarea.classList.contains('hidden') && isRawEditedManually
    ? parsePlainTextToBlocks(rawEditorTextarea.value)
    : convertedPages;

  if (!pagesData.length) {
    showAlert('No document content available to export.');
    return;
  }

  hideAlert();
  downloadDocxBtn.disabled = true;
  const origHtml = downloadDocxBtn.innerHTML;
  downloadDocxBtn.innerHTML = '<span>Building .docx...</span>';

  try {
    const fontName = fontFamilySelect.value || 'Calibri';
    const addBreaks = pageBreaksCheck.checked;
    const children = [];

    const thinBorder = {
      style: BorderStyle.SINGLE,
      size: 4,
      color: 'CBD5E1'
    };

    for (let pIdx = 0; pIdx < pagesData.length; pIdx++) {
      const pageEntry = pagesData[pIdx];
      if (pIdx > 0 && addBreaks) {
        children.push(new Paragraph({ children: [new PageBreak()] }));
      }

      for (const b of pageEntry.blocks || []) {
        if (b.type === 'h1') {
          children.push(
            new Paragraph({
              text: b.text || '',
              heading: HeadingLevel.HEADING_1,
              spacing: { before: 240, after: 120 }
            })
          );
        } else if (b.type === 'h2') {
          children.push(
            new Paragraph({
              text: b.text || '',
              heading: HeadingLevel.HEADING_2,
              spacing: { before: 200, after: 100 }
            })
          );
        } else if (b.type === 'h3') {
          children.push(
            new Paragraph({
              text: b.text || '',
              heading: HeadingLevel.HEADING_3,
              spacing: { before: 160, after: 80 }
            })
          );
        } else if (b.type === 'li') {
          children.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: `${b.prefix || '•'} ${b.text || ''}`,
                  font: fontName,
                  size: 22
                })
              ],
              indent: { left: 360 },
              spacing: { after: 100 }
            })
          );
        } else if (b.type === 'table') {
          const tableRows = (b.rows || []).map((rowCells, rIdx) => {
            const cells = (rowCells || []).map(
              (cellVal) =>
                new TableCell({
                  width: {
                    size: Math.floor(100 / Math.max(1, rowCells.length)),
                    type: WidthType.PERCENTAGE
                  },
                  shading:
                    rIdx === 0
                      ? { fill: 'FFF1ED', type: ShadingType.CLEAR, color: 'auto' }
                      : undefined,
                  borders: {
                    top: thinBorder,
                    bottom: thinBorder,
                    left: thinBorder,
                    right: thinBorder
                  },
                  children: [
                    new Paragraph({
                      children: [
                        new TextRun({
                          text: cellVal || '',
                          font: fontName,
                          size: 20,
                          bold: rIdx === 0
                        })
                      ],
                      spacing: { before: 60, after: 60 }
                    })
                  ]
                })
            );
            return new TableRow({ children: cells });
          });

          if (tableRows.length) {
            children.push(
              new Table({
                width: { size: 100, type: WidthType.PERCENTAGE },
                rows: tableRows
              })
            );
            children.push(new Paragraph({ text: '', spacing: { after: 100 } }));
          }
        } else if (b.text) {
          children.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: b.text,
                  font: fontName,
                  size: 22
                })
              ],
              spacing: { after: 140, line: 276 }
            })
          );
        }
      }
    }

    const doc = new Document({
      creator: 'Live PDF',
      title: fileNameDisplay.textContent || 'Converted Document',
      sections: [
        {
          properties: {},
          children: children.length
            ? children
            : [new Paragraph({ children: [new TextRun({ text: '', font: fontName })] })]
        }
      ]
    });

    const blob = await Packer.toBlob(doc);
    const rawName = outputFilenameInput.value.trim() || 'Live PDF-converted';
    const cleanName = rawName.endsWith('.docx') ? rawName : `${rawName}.docx`;

    downloadBlob(blob, cleanName);
    showAlert(`Downloaded "${cleanName}" successfully!`, 'success');
  } catch (err) {
    console.error(err);
    showAlert('Failed to generate Word (.docx) file. Please try again.');
  } finally {
    downloadDocxBtn.disabled = false;
    downloadDocxBtn.innerHTML = origHtml;
    lucide.createIcons();
  }
});