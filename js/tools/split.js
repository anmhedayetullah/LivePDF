import { formatFileSize, downloadBlob, setupDropzone } from '../core/utils.js';

pdfjsLib.GlobalWorkerOptions.workerSrc =
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const workspaceSection = document.getElementById('workspaceSection');
const statusAlert = document.getElementById('statusAlert');
const fileNameLabel = document.getElementById('fileNameLabel');
const fileMetaLabel = document.getElementById('fileMetaLabel');
const changeFileBtn = document.getElementById('changeFileBtn');

const tabRanges = document.getElementById('tabRanges');
const tabVisual = document.getElementById('tabVisual');
const panelRanges = document.getElementById('panelRanges');
const panelVisual = document.getElementById('panelVisual');

const rangeInput = document.getElementById('rangeInput');
const presetAllPagesBtn = document.getElementById('presetAllPagesBtn');
const presetHalfBtn = document.getElementById('presetHalfBtn');
const rangePreviewSummary = document.getElementById('rangePreviewSummary');

const selectedCountLabel = document.getElementById('selectedCountLabel');
const selectAllBtn = document.getElementById('selectAllBtn');
const deselectAllBtn = document.getElementById('deselectAllBtn');
const visualSeparateCheckbox = document.getElementById('visualSeparateCheckbox');

const outputPrefixInput = document.getElementById('outputPrefix');
const splitBtn = document.getElementById('splitBtn');
const pagesGrid = document.getElementById('pagesGrid');
const renderProgress = document.getElementById('renderProgress');

const resultsPanel = document.getElementById('resultsPanel');
const resultsList = document.getElementById('resultsList');
const downloadZipBtn = document.getElementById('downloadZipBtn');

let currentFile = null;
let pdfBytes = null;
let totalPages = 0;
let activeMode = 'ranges'; // 'ranges' | 'visual'
let selectedPages = new Set();
let generatedSplits = []; // { filename, label, bytes }

lucide.createIcons();
setupDropzone(dropzone, fileInput, handleFileSelected);

changeFileBtn.addEventListener('click', () => fileInput.click());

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

// Switch between Range Mode & Visual Selection Mode
function setMode(mode) {
  activeMode = mode;
  if (mode === 'ranges') {
    tabRanges.className = 'px-4 py-2 rounded-xl text-sm font-semibold bg-coral text-white transition';
    tabVisual.className = 'px-4 py-2 rounded-xl text-sm font-semibold bg-stone-100 text-stone-700 hover:bg-stone-200 transition';
    panelRanges.classList.remove('hidden');
    panelVisual.classList.add('hidden');
  } else {
    tabVisual.className = 'px-4 py-2 rounded-xl text-sm font-semibold bg-coral text-white transition';
    tabRanges.className = 'px-4 py-2 rounded-xl text-sm font-semibold bg-stone-100 text-stone-700 hover:bg-stone-200 transition';
    panelVisual.classList.remove('hidden');
    panelRanges.classList.add('hidden');
  }
  updatePageHighlights();
}

tabRanges.addEventListener('click', () => setMode('ranges'));
tabVisual.addEventListener('click', () => setMode('visual'));

// Parse strings like "1-3, 5, 7-9" into array of page arrays: [[1,2,3], [5], [7,8,9]]
function parseRanges(inputStr, maxPage) {
  const parts = inputStr
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (parts.length === 0) {
    throw new Error('Please enter at least one page number or range (e.g. 1-3, 4-6).');
  }

  const groups = [];
  for (const part of parts) {
    if (/^\d+$/.test(part)) {
      const page = Number(part);
      if (page < 1 || page > maxPage) {
        throw new Error(`Page ${page} is out of bounds (document has ${maxPage} pages).`);
      }
      groups.push({ label: `Page ${page}`, pages: [page] });
    } else if (/^(\d+)\s*-\s*(\d+)$/.test(part)) {
      const [, startStr, endStr] = part.match(/^(\d+)\s*-\s*(\d+)$/);
      const start = Number(startStr);
      const end = Number(endStr);
      if (start < 1 || end > maxPage || start > end) {
        throw new Error(`Invalid range "${part}". Valid pages are 1 to ${maxPage}.`);
      }
      const pages = [];
      for (let p = start; p <= end; p++) pages.push(p);
      groups.push({ label: `Pages ${start}-${end}`, pages });
    } else {
      throw new Error(`Invalid format "${part}". Use numbers or ranges like "1-3, 5".`);
    }
  }
  return groups;
}

rangeInput.addEventListener('input', () => {
  try {
    const groups = parseRanges(rangeInput.value, totalPages);
    rangePreviewSummary.textContent = `Ready to create ${groups.length} separate PDF ${groups.length === 1 ? 'file' : 'files'}.`;
    rangePreviewSummary.className = 'text-xs font-medium text-emerald-700';
  } catch (err) {
    rangePreviewSummary.textContent = err.message;
    rangePreviewSummary.className = 'text-xs text-stone-500';
  }
  updatePageHighlights();
});

presetAllPagesBtn.addEventListener('click', () => {
  if (!totalPages) return;
  const all = Array.from({ length: totalPages }, (_, i) => i + 1);
  rangeInput.value = all.join(', ');
  rangeInput.dispatchEvent(new Event('input'));
});

presetHalfBtn.addEventListener('click', () => {
  if (totalPages < 2) {
    rangeInput.value = '1';
  } else {
    const mid = Math.ceil(totalPages / 2);
    rangeInput.value = `1-${mid}, ${mid + 1}-${totalPages}`;
  }
  rangeInput.dispatchEvent(new Event('input'));
});

selectAllBtn.addEventListener('click', () => {
  for (let i = 1; i <= totalPages; i++) selectedPages.add(i);
  updateSelectionUI();
});

deselectAllBtn.addEventListener('click', () => {
  selectedPages.clear();
  updateSelectionUI();
});

function updateSelectionUI() {
  selectedCountLabel.textContent = `${selectedPages.size} ${selectedPages.size === 1 ? 'page' : 'pages'}`;
  updatePageHighlights();
}

function updatePageHighlights() {
  let highlightedPages = new Set();

  if (activeMode === 'visual') {
    highlightedPages = selectedPages;
  } else {
    try {
      const groups = parseRanges(rangeInput.value, totalPages);
      groups.forEach((g) => g.pages.forEach((p) => highlightedPages.add(p)));
    } catch {
      // Ignore partial typing errors
    }
  }

  pagesGrid.querySelectorAll('[data-page]').forEach((card) => {
    const pageNum = Number(card.dataset.page);
    const badge = card.querySelector('.page-check');
    if (highlightedPages.has(pageNum)) {
      card.classList.add('border-coral', 'ring-2', 'ring-coral/30', 'bg-coral-light/30');
      card.classList.remove('border-stone-200', 'bg-white');
      if (badge) badge.classList.remove('hidden');
    } else {
      card.classList.remove('border-coral', 'ring-2', 'ring-coral/30', 'bg-coral-light/30');
      card.classList.add('border-stone-200', 'bg-white');
      if (badge) badge.classList.add('hidden');
    }
  });
}

async function handleFileSelected(files) {
  hideAlert();
  resultsPanel.classList.add('hidden');
  const file = files[0];

  if (!file || (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf'))) {
    showAlert('Please select a valid .pdf file.');
    return;
  }

  try {
    currentFile = file;
    pdfBytes = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice(0) });
    const pdfDoc = await loadingTask.promise;
    totalPages = pdfDoc.numPages;

    selectedPages.clear();
    const baseName = file.name.replace(/\.pdf$/i, '');
    outputPrefixInput.value = `${baseName}-split`;
    fileNameLabel.textContent = file.name;
    fileMetaLabel.textContent = `${totalPages} ${totalPages === 1 ? 'page' : 'pages'} • ${formatFileSize(file.size)}`;

    // Default helpful range preset
    if (totalPages >= 2) {
      const mid = Math.ceil(totalPages / 2);
      rangeInput.value = `1-${mid}, ${mid + 1}-${totalPages}`;
    } else {
      rangeInput.value = '1';
    }

    dropzone.classList.add('hidden');
    workspaceSection.classList.remove('hidden');
    pagesGrid.innerHTML = '';

    // Render thumbnails progressively
    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      renderProgress.textContent = `Rendering page ${pageNum} of ${totalPages}...`;
      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 0.35 });
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: ctx, viewport }).promise;

      const card = document.createElement('div');
      card.dataset.page = pageNum;
      card.className =
        'bg-white rounded-2xl border border-stone-200 p-2.5 cursor-pointer transition hover:border-coral flex flex-col items-center relative select-none';
      card.innerHTML = `
        <span class="page-check hidden absolute top-2 right-2 w-5 h-5 rounded-full bg-coral text-white flex items-center justify-center shadow">
          <i data-lucide="check" class="w-3 h-3"></i>
        </span>
        <div class="w-full h-36 bg-stone-50 rounded-xl flex items-center justify-center overflow-hidden mb-2">
          <img src="${canvas.toDataURL('image/jpeg', 0.75)}" alt="Page ${pageNum}" class="max-h-full max-w-full object-contain shadow-sm" />
        </div>
        <span class="text-xs font-semibold text-stone-700">Page ${pageNum}</span>
      `;

      card.addEventListener('click', () => {
        if (activeMode !== 'visual') setMode('visual');
        if (selectedPages.has(pageNum)) {
          selectedPages.delete(pageNum);
        } else {
          selectedPages.add(pageNum);
        }
        updateSelectionUI();
      });

      pagesGrid.appendChild(card);
    }

    renderProgress.textContent = '';
    lucide.createIcons();
    rangeInput.dispatchEvent(new Event('input'));
    updateSelectionUI();
  } catch (err) {
    console.error(err);
    showAlert('Unable to read this PDF. It may be corrupted or encrypted with a password.');
  }
}

splitBtn.addEventListener('click', async () => {
  hideAlert();
  if (!pdfBytes) return;

  let splitGroups = [];
  try {
    if (activeMode === 'ranges') {
      splitGroups = parseRanges(rangeInput.value, totalPages);
    } else {
      if (selectedPages.size === 0) {
        showAlert('Please click and select at least 1 page to split.');
        return;
      }
      const sorted = Array.from(selectedPages).sort((a, b) => a - b);
      if (visualSeparateCheckbox.checked) {
        splitGroups = sorted.map((p) => ({ label: `Page ${p}`, pages: [p] }));
      } else {
        splitGroups = [{ label: `${sorted.length} Selected Pages`, pages: sorted }];
      }
    }
  } catch (err) {
    showAlert(err.message);
    return;
  }

  splitBtn.disabled = true;
  const originalHtml = splitBtn.innerHTML;
  splitBtn.innerHTML = '<span>Splitting PDF...</span>';

  try {
    const srcDoc = await PDFLib.PDFDocument.load(pdfBytes);
    const prefix = (outputPrefixInput.value.trim() || 'Live PDF-split').replace(/\.pdf$/i, '');
    generatedSplits = [];

    for (let i = 0; i < splitGroups.length; i++) {
      const group = splitGroups[i];
      const newDoc = await PDFLib.PDFDocument.create();
      const zeroBasedIndices = group.pages.map((p) => p - 1);
      const copiedPages = await newDoc.copyPages(srcDoc, zeroBasedIndices);
      copiedPages.forEach((p) => newDoc.addPage(p));

      const bytes = await newDoc.save();
      const filename =
        splitGroups.length === 1
          ? `${prefix}.pdf`
          : `${prefix}-part-${i + 1}.pdf`;

      generatedSplits.push({
        filename,
        label: group.label,
        bytes
      });
    }

    renderResults();

    if (generatedSplits.length === 1) {
      downloadBlob(generatedSplits[0].bytes, generatedSplits[0].filename);
      showAlert(`Success! Downloaded "${generatedSplits[0].filename}".`, 'success');
    } else {
      await downloadAllAsZip();
      showAlert(`Success! Split into ${generatedSplits.length} PDF files and downloaded ZIP archive.`, 'success');
    }
  } catch (err) {
    console.error(err);
    showAlert('Failed to split PDF. Please ensure the file is not password-protected.');
  } finally {
    splitBtn.disabled = false;
    splitBtn.innerHTML = originalHtml;
    lucide.createIcons();
  }
});

function renderResults() {
  resultsPanel.classList.remove('hidden');
  downloadZipBtn.classList.toggle('hidden', generatedSplits.length < 2);

  resultsList.innerHTML = generatedSplits
    .map(
      (item, idx) => `
      <div class="p-3.5 rounded-2xl border border-stone-200 bg-cream/60 flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="text-sm font-bold text-stone-900 truncate">${item.filename}</p>
          <p class="text-xs text-stone-500">${item.label} • ${formatFileSize(item.bytes.byteLength)}</p>
        </div>
        <button data-dl-idx="${idx}" type="button" class="px-3 py-1.5 rounded-xl bg-coral hover:bg-coral-dark text-white text-xs font-semibold shrink-0 transition">
          Download
        </button>
      </div>
    `
    )
    .join('');

  resultsList.querySelectorAll('[data-dl-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = generatedSplits[Number(btn.dataset.dlIdx)];
      if (item) downloadBlob(item.bytes, item.filename);
    });
  });

  lucide.createIcons();
}

async function downloadAllAsZip() {
  const zip = new JSZip();
  generatedSplits.forEach((item) => {
    zip.file(item.filename, item.bytes);
  });
  const zipBlob = await zip.generateAsync({ type: 'uint8array' });
  const prefix = (outputPrefixInput.value.trim() || 'Live PDF-split').replace(/\.pdf$/i, '');
  downloadBlob(zipBlob, `${prefix}.zip`, 'application/zip');
}

downloadZipBtn.addEventListener('click', downloadAllAsZip);