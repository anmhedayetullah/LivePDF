import { downloadBlob, setupDropzone } from '../core/utils.js';

pdfjsLib.GlobalWorkerOptions.workerSrc =
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const workspaceSection = document.getElementById('workspaceSection');
const statusAlert = document.getElementById('statusAlert');
const changeFileBtn = document.getElementById('changeFileBtn');

const prevPageBtn = document.getElementById('prevPageBtn');
const nextPageBtn = document.getElementById('nextPageBtn');
const pageIndicator = document.getElementById('pageIndicator');
const scopeCurrentPageNum = document.getElementById('scopeCurrentPageNum');
const cropDimensionsBadge = document.getElementById('cropDimensionsBadge');

const presetTrim5Btn = document.getElementById('presetTrim5Btn');
const presetTrim10Btn = document.getElementById('presetTrim10Btn');
const resetCropBtn = document.getElementById('resetCropBtn');

const marginTopInput = document.getElementById('marginTopInput');
const marginBottomInput = document.getElementById('marginBottomInput');
const marginLeftInput = document.getElementById('marginLeftInput');
const marginRightInput = document.getElementById('marginRightInput');

const outputFilenameInput = document.getElementById('outputFilename');
const cropPdfBtn = document.getElementById('cropPdfBtn');

const pdfCanvas = document.getElementById('pdfCanvas');
const overlayCanvas = document.getElementById('cropOverlayCanvas');
const pdfCtx = pdfCanvas.getContext('2d');
const ctx = overlayCanvas.getContext('2d');

// State
let pdfBytes = null;
let pdfJsDoc = null;
let totalPages = 0;
let currentPage = 1;

// Normalized crop rectangle in top-left visual coordinates (0..1)
let globalCrop = { nx: 0.05, ny: 0.05, nw: 0.9, nh: 0.9 };
let pageCrops = {}; // Per-page override when "Only current page" is selected

// Drag / Resize Interaction State
let activeHandle = null; // 'move' | 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
let dragStartMouse = { x: 0, y: 0 };
let dragStartBox = null;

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

function getScope() {
  return document.querySelector('input[name="cropScope"]:checked').value;
}

function getActiveCrop() {
  if (getScope() === 'current' && pageCrops[currentPage]) {
    return pageCrops[currentPage];
  }
  return globalCrop;
}

function setActiveCrop(newBox) {
  // Clamp safely inside [0, 1] with at least 8% width/height
  const minSize = 0.08;
  let nx = Math.max(0, Math.min(1 - minSize, newBox.nx));
  let ny = Math.max(0, Math.min(1 - minSize, newBox.ny));
  let nw = Math.max(minSize, Math.min(1 - nx, newBox.nw));
  let nh = Math.max(minSize, Math.min(1 - ny, newBox.nh));

  const clamped = { nx, ny, nw, nh };
  if (getScope() === 'current') {
    pageCrops[currentPage] = clamped;
  } else {
    globalCrop = clamped;
    pageCrops = {};
  }
  syncInputsFromCrop();
  renderOverlay();
}

document.querySelectorAll('input[name="cropScope"]').forEach((radio) => {
  radio.addEventListener('change', () => {
    if (getScope() === 'current' && !pageCrops[currentPage]) {
      pageCrops[currentPage] = { ...globalCrop };
    }
    syncInputsFromCrop();
    renderOverlay();
  });
});

function syncInputsFromCrop() {
  const c = getActiveCrop();
  const topPct = +(c.ny * 100).toFixed(1);
  const leftPct = +(c.nx * 100).toFixed(1);
  const rightPct = +((1 - c.nx - c.nw) * 100).toFixed(1);
  const bottomPct = +((1 - c.ny - c.nh) * 100).toFixed(1);

  marginTopInput.value = Math.max(0, topPct);
  marginLeftInput.value = Math.max(0, leftPct);
  marginRightInput.value = Math.max(0, rightPct);
  marginBottomInput.value = Math.max(0, bottomPct);

  cropDimensionsBadge.textContent = `${Math.round(c.nw * 100)}% × ${Math.round(c.nh * 100)}% kept`;
}

function applyInputsToCrop() {
  const top = Math.max(0, Math.min(85, Number(marginTopInput.value) || 0)) / 100;
  const bottom = Math.max(0, Math.min(85, Number(marginBottomInput.value) || 0)) / 100;
  const left = Math.max(0, Math.min(85, Number(marginLeftInput.value) || 0)) / 100;
  const right = Math.max(0, Math.min(85, Number(marginRightInput.value) || 0)) / 100;

  if (left + right >= 0.92 || top + bottom >= 0.92) return;

  setActiveCrop({
    nx: left,
    ny: top,
    nw: 1 - left - right,
    nh: 1 - top - bottom
  });
}

[marginTopInput, marginBottomInput, marginLeftInput, marginRightInput].forEach((inp) => {
  inp.addEventListener('input', applyInputsToCrop);
});

// Quick Presets
presetTrim5Btn.addEventListener('click', () => {
  setActiveCrop({ nx: 0.05, ny: 0.05, nw: 0.9, nh: 0.9 });
});

presetTrim10Btn.addEventListener('click', () => {
  setActiveCrop({ nx: 0.1, ny: 0.1, nw: 0.8, nh: 0.8 });
});

resetCropBtn.addEventListener('click', () => {
  setActiveCrop({ nx: 0, ny: 0, nw: 1, nh: 1 });
});

// Load PDF
async function handleFileSelected(files) {
  hideAlert();
  const file = files[0];
  if (!file || (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf'))) {
    showAlert('Please select a valid .pdf file.');
    return;
  }

  try {
    pdfBytes = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice(0) });
    pdfJsDoc = await loadingTask.promise;
    totalPages = pdfJsDoc.numPages;
    currentPage = 1;
    globalCrop = { nx: 0.05, ny: 0.05, nw: 0.9, nh: 0.9 };
    pageCrops = {};

    const baseName = file.name.replace(/\.pdf$/i, '');
    outputFilenameInput.value = `${baseName}-cropped`;

    dropzone.classList.add('hidden');
    workspaceSection.classList.remove('hidden');

    syncInputsFromCrop();
    await renderCurrentPage();
  } catch (err) {
    console.error(err);
    showAlert('Unable to load this PDF. Make sure it is not password-protected or corrupted.');
  }
}

async function renderCurrentPage() {
  const page = await pdfJsDoc.getPage(currentPage);
  const unscaled = page.getViewport({ scale: 1.0 });

  const maxW = Math.min(640, window.innerWidth - 64);
  const scale = Math.max(0.65, Math.min(1.3, maxW / unscaled.width));
  const viewport = page.getViewport({ scale });

  pdfCanvas.width = Math.floor(viewport.width);
  pdfCanvas.height = Math.floor(viewport.height);
  overlayCanvas.width = pdfCanvas.width;
  overlayCanvas.height = pdfCanvas.height;

  await page.render({ canvasContext: pdfCtx, viewport }).promise;

  pageIndicator.textContent = `Page ${currentPage} of ${totalPages}`;
  scopeCurrentPageNum.textContent = currentPage;
  prevPageBtn.disabled = currentPage <= 1;
  nextPageBtn.disabled = currentPage >= totalPages;

  syncInputsFromCrop();
  renderOverlay();
}

prevPageBtn.addEventListener('click', async () => {
  if (currentPage > 1) {
    currentPage--;
    await renderCurrentPage();
  }
});

nextPageBtn.addEventListener('click', async () => {
  if (currentPage < totalPages) {
    currentPage++;
    await renderCurrentPage();
  }
});

// Handle positions in pixel coordinates
function getHandleCoords(crop) {
  const W = overlayCanvas.width;
  const H = overlayCanvas.height;
  const x1 = crop.nx * W;
  const y1 = crop.ny * H;
  const x2 = (crop.nx + crop.nw) * W;
  const y2 = (crop.ny + crop.nh) * H;
  const xm = (x1 + x2) / 2;
  const ym = (y1 + y2) / 2;

  return {
    nw: { x: x1, y: y1 },
    n: { x: xm, y: y1 },
    ne: { x: x2, y: y1 },
    e: { x: x2, y: ym },
    se: { x: x2, y: y2 },
    s: { x: xm, y: y2 },
    sw: { x: x1, y: y2 },
    w: { x: x1, y: ym }
  };
}

function getMousePos(e) {
  const rect = overlayCanvas.getBoundingClientRect();
  const clientX = e.touches ? e.touches[0].clientX : e.clientX;
  const clientY = e.touches ? e.touches[0].clientY : e.clientY;
  return {
    x: clientX - rect.left,
    y: clientY - rect.top
  };
}

function detectHitTarget(mx, my) {
  const crop = getActiveCrop();
  const handles = getHandleCoords(crop);
  const hitRadius = 12;

  for (const [key, pt] of Object.entries(handles)) {
    if (Math.hypot(mx - pt.x, my - pt.y) <= hitRadius) {
      return key;
    }
  }

  const W = overlayCanvas.width;
  const H = overlayCanvas.height;
  const x1 = crop.nx * W;
  const y1 = crop.ny * H;
  const x2 = (crop.nx + crop.nw) * W;
  const y2 = (crop.ny + crop.nh) * H;

  if (mx >= x1 && mx <= x2 && my >= y1 && my <= y2) {
    return 'move';
  }
  return null;
}

const CURSOR_MAP = {
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  move: 'move'
};

overlayCanvas.addEventListener('mousedown', (e) => {
  const pos = getMousePos(e);
  const hit = detectHitTarget(pos.x, pos.y);
  if (!hit) return;
  activeHandle = hit;
  dragStartMouse = pos;
  dragStartBox = { ...getActiveCrop() };
});

overlayCanvas.addEventListener('touchstart', (e) => {
  const pos = getMousePos(e);
  const hit = detectHitTarget(pos.x, pos.y);
  if (!hit) return;
  e.preventDefault();
  activeHandle = hit;
  dragStartMouse = pos;
  dragStartBox = { ...getActiveCrop() };
}, { passive: false });

function handlePointerMove(e) {
  const pos = getMousePos(e);

  if (!activeHandle) {
    const hoverTarget = detectHitTarget(pos.x, pos.y);
    overlayCanvas.style.cursor = hoverTarget ? CURSOR_MAP[hoverTarget] : 'default';
    return;
  }

  if (e.cancelable) e.preventDefault();

  const W = overlayCanvas.width;
  const H = overlayCanvas.height;
  const dx = (pos.x - dragStartMouse.x) / W;
  const dy = (pos.y - dragStartMouse.y) / H;

  const b = dragStartBox;
  const minSize = 0.08;

  if (activeHandle === 'move') {
    const nx = Math.max(0, Math.min(1 - b.nw, b.nx + dx));
    const ny = Math.max(0, Math.min(1 - b.nh, b.ny + dy));
    setActiveCrop({ nx, ny, nw: b.nw, nh: b.nh });
    return;
  }

  let left = b.nx;
  let top = b.ny;
  let right = b.nx + b.nw;
  let bottom = b.ny + b.nh;

  if (activeHandle.includes('w')) {
    left = Math.max(0, Math.min(right - minSize, b.nx + dx));
  }
  if (activeHandle.includes('e')) {
    right = Math.min(1, Math.max(left + minSize, b.nx + b.nw + dx));
  }
  if (activeHandle.includes('n')) {
    top = Math.max(0, Math.min(bottom - minSize, b.ny + dy));
  }
  if (activeHandle.includes('s')) {
    bottom = Math.min(1, Math.max(top + minSize, b.ny + b.nh + dy));
  }

  setActiveCrop({
    nx: left,
    ny: top,
    nw: right - left,
    nh: bottom - top
  });
}

window.addEventListener('mousemove', handlePointerMove);
window.addEventListener('touchmove', handlePointerMove, { passive: false });

window.addEventListener('mouseup', () => {
  activeHandle = null;
});
window.addEventListener('touchend', () => {
  activeHandle = null;
});

// Draw darkened outside area + coral crop frame + rule-of-thirds grid + handles
function renderOverlay() {
  const W = overlayCanvas.width;
  const H = overlayCanvas.height;
  ctx.clearRect(0, 0, W, H);

  const crop = getActiveCrop();
  const x = crop.nx * W;
  const y = crop.ny * H;
  const w = crop.nw * W;
  const h = crop.nh * H;

  // Dimmed backdrop outside cropped zone
  ctx.save();
  ctx.fillStyle = 'rgba(20, 18, 16, 0.48)';
  ctx.fillRect(0, 0, W, y); // Top
  ctx.fillRect(0, y + h, W, H - (y + h)); // Bottom
  ctx.fillRect(0, y, x, h); // Left
  ctx.fillRect(x + w, y, W - (x + w), h); // Right

  // Subtle rule-of-thirds guide lines inside crop frame
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + w / 3, y);
  ctx.lineTo(x + w / 3, y + h);
  ctx.moveTo(x + (2 * w) / 3, y);
  ctx.lineTo(x + (2 * w) / 3, y + h);
  ctx.moveTo(x, y + h / 3);
  ctx.lineTo(x + w, y + h / 3);
  ctx.moveTo(x, y + (2 * h) / 3);
  ctx.lineTo(x + w, y + (2 * h) / 3);
  ctx.stroke();

  // Coral outer border
  ctx.strokeStyle = '#FF6B4A';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(x, y, w, h);

  // 8 Resize Handles
  const handles = getHandleCoords(crop);
  Object.values(handles).forEach((pt) => {
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#FF6B4A';
    ctx.stroke();
  });

  ctx.restore();
}

// Convert normalized visual crop box into PDF bottom-left coordinates (accounting for page rotation)
function computePdfCropRect(origBox, rotationDeg, crop) {
  const rot = ((rotationDeg % 360) + 360) % 360;
  let cropX, cropY, cropW, cropH;

  if (rot === 90) {
    cropX = origBox.x + crop.ny * origBox.width;
    cropY = origBox.y + crop.nx * origBox.height;
    cropW = crop.nh * origBox.width;
    cropH = crop.nw * origBox.height;
  } else if (rot === 180) {
    cropX = origBox.x + (1 - crop.nx - crop.nw) * origBox.width;
    cropY = origBox.y + crop.ny * origBox.height;
    cropW = crop.nw * origBox.width;
    cropH = crop.nh * origBox.height;
  } else if (rot === 270) {
    cropX = origBox.x + (1 - crop.ny - crop.nh) * origBox.width;
    cropY = origBox.y + (1 - crop.nx - crop.nw) * origBox.height;
    cropW = crop.nh * origBox.width;
    cropH = crop.nw * origBox.height;
  } else {
    cropX = origBox.x + crop.nx * origBox.width;
    cropY = origBox.y + (1 - crop.ny - crop.nh) * origBox.height;
    cropW = crop.nw * origBox.width;
    cropH = crop.nh * origBox.height;
  }

  return { cropX, cropY, cropW, cropH };
}

// Apply CropBox & MediaBox and download PDF
cropPdfBtn.addEventListener('click', async () => {
  if (!pdfBytes) return;

  hideAlert();
  cropPdfBtn.disabled = true;
  const originalHtml = cropPdfBtn.innerHTML;
  cropPdfBtn.innerHTML = '<span>Cropping PDF...</span>';

  try {
    const pdfDoc = await PDFLib.PDFDocument.load(pdfBytes);
    const pages = pdfDoc.getPages();
    const scope = getScope();

    pages.forEach((page, idx) => {
      const pageNum = idx + 1;
      if (scope === 'current' && pageNum !== currentPage) return;

      const activeCrop = scope === 'current' ? (pageCrops[pageNum] || globalCrop) : globalCrop;
      const origBox = page.getCropBox();
      const rot = page.getRotation().angle;

      const { cropX, cropY, cropW, cropH } = computePdfCropRect(origBox, rot, activeCrop);
      page.setCropBox(cropX, cropY, cropW, cropH);
      page.setMediaBox(cropX, cropY, cropW, cropH);
    });

    const croppedBytes = await pdfDoc.save();
    const rawName = outputFilenameInput.value.trim() || 'Live PDF-cropped';
    const cleanName = rawName.endsWith('.pdf') ? rawName : `${rawName}.pdf`;

    downloadBlob(croppedBytes, cleanName);
    showAlert(`Success! Downloaded "${cleanName}".`, 'success');
  } catch (err) {
    console.error(err);
    showAlert('Failed to crop PDF. Please ensure the file is not encrypted.');
  } finally {
    cropPdfBtn.disabled = false;
    cropPdfBtn.innerHTML = originalHtml;
    lucide.createIcons();
  }
});