import { downloadBlob, setupDropzone } from '../core/utils.js';

pdfjsLib.GlobalWorkerOptions.workerSrc =
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

// DOM Elements
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const workspaceSection = document.getElementById('workspaceSection');
const statusAlert = document.getElementById('statusAlert');
const changeFileBtn = document.getElementById('changeFileBtn');

const fileNameDisplay = document.getElementById('fileNameDisplay');
const fileStatsDisplay = document.getElementById('fileStatsDisplay');

const imageFormatSelect = document.getElementById('imageFormatSelect');
const resolutionSelect = document.getElementById('resolutionSelect');
const pageRangeInput = document.getElementById('pageRangeInput');
const filePrefixInput = document.getElementById('filePrefixInput');

const jpgQualityBox = document.getElementById('jpgQualityBox');
const jpgQualityInput = document.getElementById('jpgQualityInput');
const jpgQualityVal = document.getElementById('jpgQualityVal');

const renderImagesBtn = document.getElementById('renderImagesBtn');
const downloadAllBtn = document.getElementById('downloadAllBtn');
const downloadAllLabel = document.getElementById('downloadAllLabel');

const progressBox = document.getElementById('progressBox');
const progressText = document.getElementById('progressText');
const progressPct = document.getElementById('progressPct');
const progressBar = document.getElementById('progressBar');

const imagesGrid = document.getElementById('imagesGrid');

// State
let pdfJsDoc = null;
let generatedImages = []; // Array<{ pageNum, filename, blob, url, width, height }>
let isBusy = false;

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

imageFormatSelect.addEventListener('change', () => {
  jpgQualityBox.classList.toggle('hidden', imageFormatSelect.value !== 'jpeg');
});

jpgQualityInput.addEventListener('input', () => {
  jpgQualityVal.textContent = `${jpgQualityInput.value}%`;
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

function clearGeneratedImages() {
  for (const item of generatedImages) {
    if (item.url) URL.revokeObjectURL(item.url);
  }
  generatedImages = [];
  imagesGrid.innerHTML = '';
  downloadAllBtn.disabled = true;
  downloadAllLabel.textContent = 'Download All (0)';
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

function renderCards() {
  imagesGrid.innerHTML = generatedImages
    .map(
      (img, idx) => `
      <div class="bg-stone-50 border border-stone-200/90 rounded-2xl p-3.5 flex flex-col justify-between gap-3">
        <div class="bg-white rounded-xl border border-stone-200/70 p-2 flex items-center justify-center h-52 overflow-hidden">
          <img src="${img.url}" alt="Page ${img.pageNum}" class="max-h-full max-w-full object-contain rounded-lg" />
        </div>
        <div class="flex items-center justify-between gap-2">
          <div class="min-w-0">
            <p class="text-xs font-bold text-stone-900 truncate">${img.filename}</p>
            <p class="text-[11px] text-stone-500">Page ${img.pageNum} • ${img.width}×${img.height}px</p>
          </div>
          <button
            type="button"
            data-dl-index="${idx}"
            class="dl-single-btn px-3 py-1.5 rounded-xl bg-coral hover:bg-coral-dark text-white text-xs font-bold transition shrink-0"
          >
            Download
          </button>
        </div>
      </div>
    `
    )
    .join('');

  imagesGrid.querySelectorAll('.dl-single-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.dlIndex);
      const target = generatedImages[i];
      if (target) {
        downloadBlob(target.blob, target.filename);
      }
    });
  });

  downloadAllBtn.disabled = generatedImages.length === 0;
  downloadAllLabel.textContent = `Download All (${generatedImages.length})`;
}

downloadAllBtn.addEventListener('click', async () => {
  if (!generatedImages.length) return;
  for (let i = 0; i < generatedImages.length; i++) {
    const item = generatedImages[i];
    downloadBlob(item.blob, item.filename);
    await new Promise((r) => setTimeout(r, 140));
  }
});

async function handleFileSelected(files) {
  if (isBusy) return;
  hideAlert();

  const file = files[0];
  if (!file || (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf'))) {
    showAlert('Please select a valid .pdf file.');
    return;
  }

  isBusy = true;
  clearGeneratedImages();
  dropzone.classList.add('hidden');
  workspaceSection.classList.remove('hidden');
  fileNameDisplay.textContent = file.name;
  filePrefixInput.value = `${file.name.replace(/\.pdf$/i, '')}-page`;
  setProgress(10, 'Loading PDF document...');

  try {
    const buf = await file.arrayBuffer();
    pdfJsDoc = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    fileStatsDisplay.textContent = `${pdfJsDoc.numPages} ${pdfJsDoc.numPages === 1 ? 'page' : 'pages'} total`;
    await convertPagesToImages(true);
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

renderImagesBtn.addEventListener('click', () => {
  if (pdfJsDoc && !isBusy) {
    convertPagesToImages(false);
  }
});

async function convertPagesToImages(alreadyBusy = false) {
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

  const format = imageFormatSelect.value === 'jpeg' ? 'image/jpeg' : 'image/png';
  const ext = format === 'image/jpeg' ? 'jpg' : 'png';
  const quality = Number(jpgQualityInput.value) / 100 || 0.92;
  const scale = Number(resolutionSelect.value) || 2.0;
  const prefix = (filePrefixInput.value || 'page').trim().replace(/\.[^.]+$/, '') || 'page';
  const targetPages = pageRes.pages;

  clearGeneratedImages();
  renderImagesBtn.disabled = true;

  try {
    for (let i = 0; i < targetPages.length; i++) {
      const pageNum = targetPages[i];
      setProgress(((i + 0.3) / targetPages.length) * 100, `Rendering Page ${pageNum} of ${pdfJsDoc.numPages}...`);

      const page = await pdfJsDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d');

      if (format === 'image/jpeg') {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }

      await page.render({ canvasContext: ctx, viewport }).promise;

      const blob = await new Promise((resolve) => {
        if (format === 'image/jpeg') {
          canvas.toBlob(resolve, format, quality);
        } else {
          canvas.toBlob(resolve, format);
        }
      });

      const url = URL.createObjectURL(blob);
      const filename = `${prefix}-${pageNum}.${ext}`;

      generatedImages.push({
        pageNum,
        filename,
        blob,
        url,
        width: canvas.width,
        height: canvas.height
      });

      setProgress(((i + 1) / targetPages.length) * 100, `Exported Page ${pageNum}...`);
    }

    renderCards();
    showAlert(`Converted ${generatedImages.length} page(s) to ${ext.toUpperCase()}.`, 'success');
  } catch (err) {
    console.error(err);
    showAlert('Failed to convert PDF pages into images. Try lowering Resolution/Scale.');
  } finally {
    hideProgress();
    renderImagesBtn.disabled = false;
    if (!alreadyBusy) isBusy = false;
    lucide.createIcons();
  }
}