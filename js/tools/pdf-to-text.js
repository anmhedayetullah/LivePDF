import { downloadBlob } from '../core/utils.js';

pdfjsLib.GlobalWorkerOptions.workerSrc =
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

// DOM Elements
const dropzone = document.getElementById('dropzone');
const selectPdfBtn = document.getElementById('selectPdfBtn');
const fileInput = document.getElementById('fileInput');
const workspaceSection = document.getElementById('workspaceSection');
const statusAlert = document.getElementById('statusAlert');
const changeFileBtn = document.getElementById('changeFileBtn');
const reextractBtn = document.getElementById('reextractBtn');

const fileNameDisplay = document.getElementById('fileNameDisplay');
const fileStatsDisplay = document.getElementById('fileStatsDisplay');

const pageRangeInput = document.getElementById('pageRangeInput');
const pageHeadersCheck = document.getElementById('pageHeadersCheck');
const joinLinesCheck = document.getElementById('joinLinesCheck');

const progressBox = document.getElementById('progressBox');
const progressText = document.getElementById('progressText');
const progressPct = document.getElementById('progressPct');
const progressBar = document.getElementById('progressBar');

const textOutputArea = document.getElementById('textOutputArea');
const copyTextBtn = document.getElementById('copyTextBtn');
const copyTextLabel = document.getElementById('copyTextLabel');

const outputFilenameInput = document.getElementById('outputFilename');
const downloadTxtBtn = document.getElementById('downloadTxtBtn');

// State
let pdfJsDoc = null;
let extractedPageLines = []; // Array<{ pageNum: number, lines: string[] }>
let isBusy = false;

if (window.lucide && typeof window.lucide.createIcons === 'function') {
  window.lucide.createIcons();
}

function showAlert(message, type = 'error') {
  statusAlert.classList.remove(
    'hidden',
    'bg-red-50',
    'text-red-700',
    'border-red-200',
    'bg-emerald-50',
    'text-emerald-700',
    'border-emerald-200',
    'bg-amber-50',
    'text-amber-800',
    'border-amber-200'
  );
  statusAlert.classList.add('border');
  if (type === 'error') {
    statusAlert.classList.add('bg-red-50', 'text-red-700', 'border-red-200');
  } else if (type === 'info') {
    statusAlert.classList.add('bg-amber-50', 'text-amber-800', 'border-amber-200');
  } else {
    statusAlert.classList.add('bg-emerald-50', 'text-emerald-700', 'border-emerald-200');
  }
  statusAlert.textContent = message;
}

function hideAlert() {
  statusAlert.classList.add('hidden');
}

function setProgress(pct, label) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  progressBox.classList.remove('hidden');
  progressBar.style.width = `${clamped}%`;
  progressPct.textContent = `${clamped}%`;
  if (label) progressText.textContent = label;
}

function hideProgress() {
  progressBox.classList.add('hidden');
  progressBar.style.width = '0%';
  progressPct.textContent = '0%';
}

function updateStats() {
  const text = textOutputArea.value || '';
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const chars = text.length;
  const totalPages = pdfJsDoc ? pdfJsDoc.numPages : 0;
  fileStatsDisplay.textContent = `${totalPages} ${totalPages === 1 ? 'page' : 'pages'} • ${words} words • ${chars} characters`;
}

// Dropzone & File Picker
selectPdfBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!isBusy) fileInput.click();
});

dropzone.addEventListener('click', () => {
  if (!isBusy) fileInput.click();
});

dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.classList.add('border-coral', 'bg-coral-light/30');
});

dropzone.addEventListener('dragleave', (e) => {
  if (!dropzone.contains(e.relatedTarget)) {
    dropzone.classList.remove('border-coral', 'bg-coral-light/30');
  }
});

dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('border-coral', 'bg-coral-light/30');
  const files = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
  if (files.length) handleFileSelected(files[0]);
});

fileInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (file) handleFileSelected(file);
});

changeFileBtn.addEventListener('click', () => {
  if (!isBusy) fileInput.click();
});

reextractBtn.addEventListener('click', () => {
  if (pdfJsDoc && !isBusy) extractTextFromDoc(false);
});

pageHeadersCheck.addEventListener('change', () => {
  if (extractedPageLines.length) rebuildFormattedOutput();
});

joinLinesCheck.addEventListener('change', () => {
  if (extractedPageLines.length) rebuildFormattedOutput();
});

textOutputArea.addEventListener('input', updateStats);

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
        return { error: `Invalid page range "${part}". Example: 1-3, 5` };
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

function itemsToLines(items) {
  const positioned = (items || [])
    .filter((it) => it && typeof it.str === 'string' && it.str.trim() !== '')
    .map((it) => {
      const tr = it.transform || [12, 0, 0, 12, 0, 0];
      return {
        str: it.str,
        x: tr[4] || 0,
        y: tr[5] || 0
      };
    });

  if (!positioned.length) return [];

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

  return rows
    .map((row) => {
      row.sort((a, b) => a.x - b.x);
      let line = '';
      let prevX = null;
      for (const tok of row) {
        if (prevX !== null && tok.x - prevX > 12 && line && !line.endsWith(' ') && !tok.str.startsWith(' ')) {
          line += ' ';
        }
        line += tok.str;
        prevX = tok.x + tok.str.length * 5;
      }
      return line.replace(/\s+/g, ' ').trim();
    })
    .filter(Boolean);
}

function formatPageLines(lines, mergeWrapped) {
  if (!lines.length) return '';
  if (!mergeWrapped) return lines.join('\n');

  const paragraphs = [];
  let buf = '';

  for (const line of lines) {
    if (!buf) {
      buf = line;
    } else if (buf.endsWith('-')) {
      buf = buf.slice(0, -1) + line;
    } else if (/[.!?:;]$/.test(buf) && line.length < 65 && /^[A-Z]/.test(line)) {
      paragraphs.push(buf);
      buf = line;
    } else {
      buf += ' ' + line;
    }
  }
  if (buf) paragraphs.push(buf);
  return paragraphs.join('\n\n');
}

function rebuildFormattedOutput() {
  const showHeaders = pageHeadersCheck.checked;
  const mergeWrapped = joinLinesCheck.checked;
  const sections = [];

  for (const entry of extractedPageLines) {
    const body = formatPageLines(entry.lines, mergeWrapped);
    if (showHeaders) {
      sections.push(`--- Page ${entry.pageNum} ---\n${body || '[No selectable text on this page]'}`);
    } else if (body) {
      sections.push(body);
    }
  }

  textOutputArea.value = sections.join('\n\n');
  updateStats();
}

async function handleFileSelected(file) {
  if (isBusy) return;
  hideAlert();

  if (!file || (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf'))) {
    showAlert('Please select a valid .pdf file.');
    return;
  }

  isBusy = true;
  extractedPageLines = [];
  dropzone.classList.add('hidden');
  workspaceSection.classList.remove('hidden');
  fileNameDisplay.textContent = file.name;
  outputFilenameInput.value = file.name.replace(/\.pdf$/i, '');
  textOutputArea.value = '';
  setProgress(8, 'Loading PDF document...');

  try {
    const buf = await file.arrayBuffer();
    pdfJsDoc = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    updateStats();
    await extractTextFromDoc(true);
  } catch (err) {
    console.error(err);
    dropzone.classList.remove('hidden');
    workspaceSection.classList.add('hidden');
    hideProgress();
    showAlert(
      err?.name === 'PasswordException'
        ? 'This PDF is password-protected. Please unlock it first.'
        : 'Unable to read this PDF. Make sure it is not corrupted.'
    );
  } finally {
    isBusy = false;
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }
}

async function extractTextFromDoc(alreadyBusy = false) {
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

  const targetPages = pageRes.pages;
  extractedPageLines = [];
  reextractBtn.disabled = true;
  downloadTxtBtn.disabled = true;

  try {
    for (let i = 0; i < targetPages.length; i++) {
      const pageNum = targetPages[i];
      setProgress(((i + 0.3) / targetPages.length) * 100, `Extracting Page ${pageNum} of ${pdfJsDoc.numPages}...`);
      const page = await pdfJsDoc.getPage(pageNum);
      const content = await page.getTextContent();
      const lines = itemsToLines(content.items || []);
      extractedPageLines.push({ pageNum, lines });
      setProgress(((i + 1) / targetPages.length) * 100, `Extracted Page ${pageNum}...`);
    }

    rebuildFormattedOutput();
    const totalChars = (textOutputArea.value || '').trim().length;
    if (totalChars === 0) {
      showAlert('No selectable text found. This PDF may be a scanned image document.', 'info');
    } else {
      showAlert(`Extracted text from ${targetPages.length} page(s).`, 'success');
    }
  } catch (err) {
    console.error(err);
    showAlert('Failed to extract text from this PDF.');
  } finally {
    hideProgress();
    reextractBtn.disabled = false;
    downloadTxtBtn.disabled = false;
    if (!alreadyBusy) isBusy = false;
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }
}

copyTextBtn.addEventListener('click', async () => {
  const val = textOutputArea.value || '';
  if (!val.trim()) return;
  try {
    await navigator.clipboard.writeText(val);
    copyTextLabel.textContent = 'Copied!';
    setTimeout(() => {
      copyTextLabel.textContent = 'Copy Text';
    }, 1800);
  } catch (_) {
    textOutputArea.select();
    document.execCommand('copy');
    copyTextLabel.textContent = 'Copied!';
    setTimeout(() => {
      copyTextLabel.textContent = 'Copy Text';
    }, 1800);
  }
});

downloadTxtBtn.addEventListener('click', () => {
  const content = textOutputArea.value || '';
  if (!content.trim()) {
    showAlert('There is no text to download.');
    return;
  }
  const rawName = outputFilenameInput.value.trim() || 'Live PDF-extracted';
  const cleanName = rawName.endsWith('.txt') ? rawName : `${rawName}.txt`;
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  downloadBlob(blob, cleanName);
  showAlert(`Downloaded "${cleanName}" successfully!`, 'success');
});