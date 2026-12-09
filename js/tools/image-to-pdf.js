import { downloadBlob } from '../core/utils.js';

// DOM Elements
const dropzone = document.getElementById('dropzone');
const selectImagesBtn = document.getElementById('selectImagesBtn');
const fileInput = document.getElementById('fileInput');
const workspaceSection = document.getElementById('workspaceSection');
const statusAlert = document.getElementById('statusAlert');
const addMoreBtn = document.getElementById('addMoreBtn');
const clearAllBtn = document.getElementById('clearAllBtn');

const imageCountLabel = document.getElementById('imageCountLabel');
const imageCardsGrid = document.getElementById('imageCardsGrid');

const pageSizeSelect = document.getElementById('pageSizeSelect');
const orientationBox = document.getElementById('orientationBox');
const orientPortraitBtn = document.getElementById('orientPortraitBtn');
const orientLandscapeBtn = document.getElementById('orientLandscapeBtn');
const marginSelect = document.getElementById('marginSelect');

const outputFilenameInput = document.getElementById('outputFilename');
const generatePdfBtn = document.getElementById('generatePdfBtn');

// State
let orientation = 'portrait'; // 'portrait' | 'landscape'
// Array<{ id, name, mime, url, width, height, rotation }>
let imagesQueue = [];
let isBusy = false;

if (window.lucide && typeof window.lucide.createIcons === 'function') {
  window.lucide.createIcons();
}

function makeId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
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

function syncOrientationVisibility() {
  orientationBox.classList.toggle('hidden', pageSizeSelect.value === 'FIT');
}

pageSizeSelect.addEventListener('change', syncOrientationVisibility);

function setOrientation(mode) {
  orientation = mode;
  if (mode === 'portrait') {
    orientPortraitBtn.className = 'py-2 px-3 rounded-xl border-2 border-coral bg-coral-light text-coral text-xs font-extrabold transition';
    orientLandscapeBtn.className = 'py-2 px-3 rounded-xl border border-stone-200 hover:border-coral text-stone-700 text-xs font-bold transition';
  } else {
    orientLandscapeBtn.className = 'py-2 px-3 rounded-xl border-2 border-coral bg-coral-light text-coral text-xs font-extrabold transition';
    orientPortraitBtn.className = 'py-2 px-3 rounded-xl border border-stone-200 hover:border-coral text-stone-700 text-xs font-bold transition';
  }
}

orientPortraitBtn.addEventListener('click', () => setOrientation('portrait'));
orientLandscapeBtn.addEventListener('click', () => setOrientation('landscape'));

// File Input & Dropzone
selectImagesBtn.addEventListener('click', (e) => {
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
  if (files.length) handleFilesSelected(files);
});

fileInput.addEventListener('change', (e) => {
  const files = e.target.files ? Array.from(e.target.files) : [];
  e.target.value = '';
  if (files.length) handleFilesSelected(files);
});

addMoreBtn.addEventListener('click', () => {
  if (!isBusy) fileInput.click();
});

function clearAllImages() {
  for (const img of imagesQueue) {
    if (img.url) URL.revokeObjectURL(img.url);
  }
  imagesQueue = [];
  imageCardsGrid.innerHTML = '';
  workspaceSection.classList.add('hidden');
  dropzone.classList.remove('hidden');
  hideAlert();
}

clearAllBtn.addEventListener('click', () => {
  if (!isBusy) clearAllImages();
});

function escapeHtml(str) {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function loadImageDimensions(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 800, height: img.naturalHeight || 600 });
    img.onerror = reject;
    img.src = url;
  });
}

async function handleFilesSelected(files) {
  if (isBusy) return;
  hideAlert();

  const accepted = files.filter((f) => {
    if (!f) return false;
    const lower = f.name.toLowerCase();
    return (
      ['image/jpeg', 'image/png', 'image/webp'].includes(f.type) ||
      lower.endsWith('.jpg') ||
      lower.endsWith('.jpeg') ||
      lower.endsWith('.png') ||
      lower.endsWith('.webp')
    );
  });

  if (!accepted.length) {
    showAlert('Please select JPG, PNG, or WebP image files.');
    return;
  }

  isBusy = true;
  try {
    for (const file of accepted) {
      const url = URL.createObjectURL(file);
      const dims = await loadImageDimensions(url);
      imagesQueue.push({
        id: makeId(),
        name: file.name,
        mime: file.type || (file.name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg'),
        url,
        width: dims.width,
        height: dims.height,
        rotation: 0
      });
    }

    if (imagesQueue.length === 1 && (!outputFilenameInput.value || outputFilenameInput.value === 'Live PDF-images')) {
      outputFilenameInput.value = imagesQueue[0].name.replace(/\.[^.]+$/, '');
    }

    dropzone.classList.add('hidden');
    workspaceSection.classList.remove('hidden');
    syncOrientationVisibility();
    renderCards();
  } catch (err) {
    console.error(err);
    showAlert('Could not load one of the selected images.');
  } finally {
    isBusy = false;
  }
}

function moveImage(index, delta) {
  const target = index + delta;
  if (target < 0 || target >= imagesQueue.length) return;
  const temp = imagesQueue[index];
  imagesQueue[index] = imagesQueue[target];
  imagesQueue[target] = temp;
  renderCards();
}

function rotateImage(index) {
  const item = imagesQueue[index];
  if (!item) return;
  item.rotation = (item.rotation + 90) % 360;
  renderCards();
}

function removeImage(id) {
  const target = imagesQueue.find((i) => i.id === id);
  if (target?.url) URL.revokeObjectURL(target.url);
  imagesQueue = imagesQueue.filter((i) => i.id !== id);
  if (!imagesQueue.length) {
    clearAllImages();
    return;
  }
  renderCards();
}

function renderCards() {
  imageCountLabel.textContent = `${imagesQueue.length} ${imagesQueue.length === 1 ? 'page' : 'pages'}`;

  imageCardsGrid.innerHTML = imagesQueue
    .map(
      (item, idx) => `
      <div class="bg-stone-50 border border-stone-200/90 rounded-2xl p-3 flex flex-col justify-between gap-3">
        <div class="relative bg-white rounded-xl border border-stone-200/70 h-44 flex items-center justify-center overflow-hidden p-2">
          <span class="absolute top-2 left-2 z-10 px-2 py-0.5 rounded-md bg-stone-900/80 text-white text-[10px] font-bold">
            Page ${idx + 1}
          </span>
          <img
            src="${item.url}"
            alt="${escapeHtml(item.name)}"
            style="transform: rotate(${item.rotation}deg);"
            class="max-h-full max-w-full object-contain transition-transform duration-200"
          />
        </div>

        <div class="space-y-2">
          <p class="text-xs font-bold text-stone-900 truncate" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</p>
          <div class="flex items-center justify-between gap-1">
            <div class="flex items-center gap-1">
              <button type="button" data-move-left="${idx}" ${idx === 0 ? 'disabled' : ''} class="move-left-btn p-1.5 rounded-lg bg-white border border-stone-200 text-stone-600 hover:text-coral disabled:opacity-30" title="Move earlier">
                <i data-lucide="chevron-left" class="w-3.5 h-3.5"></i>
              </button>
              <button type="button" data-move-right="${idx}" ${idx === imagesQueue.length - 1 ? 'disabled' : ''} class="move-right-btn p-1.5 rounded-lg bg-white border border-stone-200 text-stone-600 hover:text-coral disabled:opacity-30" title="Move later">
                <i data-lucide="chevron-right" class="w-3.5 h-3.5"></i>
              </button>
              <button type="button" data-rotate-idx="${idx}" class="rotate-btn p-1.5 rounded-lg bg-white border border-stone-200 text-stone-600 hover:text-coral" title="Rotate 90°">
                <i data-lucide="rotate-cw" class="w-3.5 h-3.5"></i>
              </button>
            </div>
            <button type="button" data-remove-id="${item.id}" class="remove-img-btn p-1.5 rounded-lg bg-white border border-stone-200 text-stone-500 hover:text-red-600" title="Remove">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </div>
      </div>
    `
    )
    .join('');

  imageCardsGrid.querySelectorAll('.move-left-btn').forEach((btn) => {
    btn.addEventListener('click', () => moveImage(Number(btn.dataset.moveLeft), -1));
  });

  imageCardsGrid.querySelectorAll('.move-right-btn').forEach((btn) => {
    btn.addEventListener('click', () => moveImage(Number(btn.dataset.moveRight), 1));
  });

  imageCardsGrid.querySelectorAll('.rotate-btn').forEach((btn) => {
    btn.addEventListener('click', () => rotateImage(Number(btn.dataset.rotateIdx)));
  });

  imageCardsGrid.querySelectorAll('.remove-img-btn').forEach((btn) => {
    btn.addEventListener('click', () => removeImage(btn.dataset.removeId));
  });

  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

async function toPngBytesIfNeeded(item) {
  const res = await fetch(item.url);
  const blob = await res.blob();
  const mime = item.mime || blob.type;

  if (mime === 'image/jpeg' || mime === 'image/jpg') {
    return { kind: 'jpg', bytes: new Uint8Array(await blob.arrayBuffer()) };
  }
  if (mime === 'image/png') {
    return { kind: 'png', bytes: new Uint8Array(await blob.arrayBuffer()) };
  }

  // Convert WebP or other formats to PNG via canvas
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0);
  const pngBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  return { kind: 'png', bytes: new Uint8Array(await pngBlob.arrayBuffer()) };
}

function getFixedPageSize(code, orient) {
  const dims = code === 'LETTER' ? [612, 792] : [595.28, 841.89]; // A4 default
  let [w, h] = dims;
  if (orient === 'landscape' && w < h) [w, h] = [h, w];
  else if (orient === 'portrait' && w > h) [w, h] = [h, w];
  return { width: w, height: h };
}

generatePdfBtn.addEventListener('click', async () => {
  if (!imagesQueue.length || isBusy) return;

  hideAlert();
  isBusy = true;
  generatePdfBtn.disabled = true;
  const origHtml = generatePdfBtn.innerHTML;
  generatePdfBtn.innerHTML = '<span>Generating PDF...</span>';

  try {
    const { PDFDocument, degrees } = window.PDFLib;
    const pdfDoc = await PDFDocument.create();
    const pageMode = pageSizeSelect.value; // 'FIT' | 'A4' | 'LETTER'
    const margin = Number(marginSelect.value) || 0;

    for (const item of imagesQueue) {
      const encoded = await toPngBytesIfNeeded(item);
      const embedded =
        encoded.kind === 'jpg'
          ? await pdfDoc.embedJpg(encoded.bytes)
          : await pdfDoc.embedPng(encoded.bytes);

      const rot = item.rotation % 360;
      const isSwapped = rot === 90 || rot === 270;
      const natW = isSwapped ? embedded.height : embedded.width;
      const natH = isSwapped ? embedded.width : embedded.height;

      let pageWidth;
      let pageHeight;

      if (pageMode === 'FIT') {
        pageWidth = Math.max(72, natW + margin * 2);
        pageHeight = Math.max(72, natH + margin * 2);
      } else {
        const fixed = getFixedPageSize(pageMode, orientation);
        pageWidth = fixed.width;
        pageHeight = fixed.height;
      }

      const page = pdfDoc.addPage([pageWidth, pageHeight]);
      const availW = Math.max(20, pageWidth - margin * 2);
      const availH = Math.max(20, pageHeight - margin * 2);
      const scale = Math.min(availW / natW, availH / natH);

      const drawW = natW * scale;
      const drawH = natH * scale;
      const centerX = margin + (availW - drawW) / 2;
      const centerY = margin + (availH - drawH) / 2;

      // Position coordinates account for PDF-Lib rotation origin
      let x = centerX;
      let y = centerY;
      if (rot === 90) {
        x = centerX + drawW;
        y = centerY;
      } else if (rot === 180) {
        x = centerX + drawW;
        y = centerY + drawH;
      } else if (rot === 270) {
        x = centerX;
        y = centerY + drawH;
      }

      page.drawImage(embedded, {
        x,
        y,
        width: embedded.width * scale,
        height: embedded.height * scale,
        rotate: degrees(rot)
      });
    }

    const pdfBytes = await pdfDoc.save();
    const rawName = outputFilenameInput.value.trim() || 'Live PDF-images';
    const cleanName = rawName.endsWith('.pdf') ? rawName : `${rawName}.pdf`;

    downloadBlob(pdfBytes, cleanName);
    showAlert(`Created "${cleanName}" with ${imagesQueue.length} page(s).`, 'success');
  } catch (err) {
    console.error(err);
    showAlert('Failed to build PDF from images. Please try again.');
  } finally {
    isBusy = false;
    generatePdfBtn.disabled = false;
    generatePdfBtn.innerHTML = origHtml;
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }
});