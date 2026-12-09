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
const previewStatusBadge = document.getElementById('previewStatusBadge');

const posButtons = document.querySelectorAll('.pos-btn');
const formatSelect = document.getElementById('formatSelect');
const startFromPageInput = document.getElementById('startFromPageInput');
const endAtPageInput = document.getElementById('endAtPageInput');
const startNumberInput = document.getElementById('startNumberInput');
const fontFamilySelect = document.getElementById('fontFamilySelect');
const fontSizeInput = document.getElementById('fontSizeInput');
const marginSelect = document.getElementById('marginSelect');
const fontColorInput = document.getElementById('fontColorInput');
const colorSwatches = document.querySelectorAll('[data-color]');

const bgNoFillBtn = document.getElementById('bgNoFillBtn');
const bgColorFillBtn = document.getElementById('bgColorFillBtn');
const bgColorControls = document.getElementById('bgColorControls');
const bgColorInput = document.getElementById('bgColorInput');
const bgColorSwatches = document.querySelectorAll('[data-bg-color]');

const outputFilenameInput = document.getElementById('outputFilename');
const applyNumbersBtn = document.getElementById('applyNumbersBtn');

const pdfCanvas = document.getElementById('pdfCanvas');
const overlayCanvas = document.getElementById('previewOverlayCanvas');
const pdfCtx = pdfCanvas.getContext('2d');
const ctx = overlayCanvas.getContext('2d');

// State
let pdfBytes = null;
let pdfJsDoc = null;
let totalPages = 0;
let currentPage = 1;
let currentRenderScale = 1;
let selectedPosition = 'bottom-center';
let bgFillEnabled = false; // Default: No Fill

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

// Toggle Background Fill Mode
function setBgFillMode(enabled) {
  bgFillEnabled = enabled;
  if (enabled) {
    bgColorFillBtn.classList.remove('border', 'border-stone-200', 'text-stone-700', 'font-semibold');
    bgColorFillBtn.classList.add('border-2', 'border-coral', 'bg-coral-light', 'text-coral', 'font-bold');

    bgNoFillBtn.classList.remove('border-2', 'border-coral', 'bg-coral-light', 'text-coral', 'font-bold');
    bgNoFillBtn.classList.add('border', 'border-stone-200', 'text-stone-700', 'font-semibold');

    bgColorControls.classList.remove('hidden');
  } else {
    bgNoFillBtn.classList.remove('border', 'border-stone-200', 'text-stone-700', 'font-semibold');
    bgNoFillBtn.classList.add('border-2', 'border-coral', 'bg-coral-light', 'text-coral', 'font-bold');

    bgColorFillBtn.classList.remove('border-2', 'border-coral', 'bg-coral-light', 'text-coral', 'font-bold');
    bgColorFillBtn.classList.add('border', 'border-stone-200', 'text-stone-700', 'font-semibold');

    bgColorControls.classList.add('hidden');
  }
  renderPreviewOverlay();
}

bgNoFillBtn.addEventListener('click', () => setBgFillMode(false));
bgColorFillBtn.addEventListener('click', () => setBgFillMode(true));

bgColorInput.addEventListener('input', () => {
  if (!bgFillEnabled) setBgFillMode(true);
  else renderPreviewOverlay();
});

bgColorSwatches.forEach((swatch) => {
  swatch.addEventListener('click', () => {
    bgColorInput.value = swatch.dataset.bgColor;
    setBgFillMode(true);
  });
});

// Position button selection
posButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    selectedPosition = btn.dataset.pos;
    posButtons.forEach((b) => {
      b.classList.remove('border-2', 'border-coral', 'bg-coral-light', 'text-coral', 'font-bold');
      b.classList.add('border', 'border-stone-200', 'text-stone-700', 'font-semibold');
    });
    btn.classList.remove('border', 'border-stone-200', 'text-stone-700', 'font-semibold');
    btn.classList.add('border-2', 'border-coral', 'bg-coral-light', 'text-coral', 'font-bold');
    renderPreviewOverlay();
  });
});

// Text Color swatches
colorSwatches.forEach((swatch) => {
  swatch.addEventListener('click', () => {
    fontColorInput.value = swatch.dataset.color;
    renderPreviewOverlay();
  });
});

// Re-render preview whenever any setting changes
[
  formatSelect,
  startFromPageInput,
  endAtPageInput,
  startNumberInput,
  fontFamilySelect,
  fontSizeInput,
  marginSelect,
  fontColorInput
].forEach((el) => {
  el.addEventListener('input', renderPreviewOverlay);
  el.addEventListener('change', renderPreviewOverlay);
});

function getSettings() {
  const fromPage = Math.max(1, Math.min(totalPages, Number(startFromPageInput.value) || 1));
  const toPage = Math.max(fromPage, Math.min(totalPages, Number(endAtPageInput.value) || totalPages));
  const startNum = Math.max(1, Number(startNumberInput.value) || 1);
  const fontSize = Math.max(8, Math.min(48, Number(fontSizeInput.value) || 12));
  const margin = Number(marginSelect.value) || 36;

  return {
    position: selectedPosition,
    format: formatSelect.value,
    fromPage,
    toPage,
    startNum,
    fontFamily: fontFamilySelect.value,
    fontSize,
    margin,
    colorHex: fontColorInput.value,
    bgFill: bgFillEnabled,
    bgColorHex: bgColorInput.value
  };
}

function buildLabelForPage(pdfPageNum, settings) {
  if (pdfPageNum < settings.fromPage || pdfPageNum > settings.toPage) {
    return null;
  }

  const displayNum = settings.startNum + (pdfPageNum - settings.fromPage);
  const totalNumberedCount = settings.startNum + (settings.toPage - settings.fromPage);

  switch (settings.format) {
    case 'page-n':
      return `Page ${displayNum}`;
    case 'page-n-of-total':
      return `Page ${displayNum} of ${totalNumberedCount}`;
    case 'n-slash-total':
      return `${displayNum} / ${totalNumberedCount}`;
    case 'dash-n-dash':
      return `- ${displayNum} -`;
    case 'n':
    default:
      return `${displayNum}`;
  }
}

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

    startFromPageInput.value = 1;
    startFromPageInput.max = totalPages;
    endAtPageInput.value = totalPages;
    endAtPageInput.max = totalPages;
    startNumberInput.value = 1;

    const baseName = file.name.replace(/\.pdf$/i, '');
    outputFilenameInput.value = `${baseName}-numbered`;

    dropzone.classList.add('hidden');
    workspaceSection.classList.remove('hidden');

    await renderCurrentPage();
  } catch (err) {
    console.error(err);
    showAlert('Unable to load this PDF. Make sure it is not password-protected or corrupted.');
  }
}

async function renderCurrentPage() {
  const page = await pdfJsDoc.getPage(currentPage);
  const unscaled = page.getViewport({ scale: 1.0 });

  const maxW = Math.min(560, window.innerWidth - 64);
  currentRenderScale = Math.max(0.65, Math.min(1.25, maxW / unscaled.width));
  const viewport = page.getViewport({ scale: currentRenderScale });

  pdfCanvas.width = Math.floor(viewport.width);
  pdfCanvas.height = Math.floor(viewport.height);
  overlayCanvas.width = pdfCanvas.width;
  overlayCanvas.height = pdfCanvas.height;

  await page.render({ canvasContext: pdfCtx, viewport }).promise;

  pageIndicator.textContent = `Page ${currentPage} of ${totalPages}`;
  prevPageBtn.disabled = currentPage <= 1;
  nextPageBtn.disabled = currentPage >= totalPages;

  renderPreviewOverlay();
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

function getCssFont(fontFamilyKey, scaledPx) {
  switch (fontFamilyKey) {
    case 'HelveticaBold':
      return `bold ${scaledPx}px Helvetica, Arial, sans-serif`;
    case 'TimesRoman':
      return `${scaledPx}px "Times New Roman", Times, serif`;
    case 'TimesRomanBold':
      return `bold ${scaledPx}px "Times New Roman", Times, serif`;
    case 'Courier':
      return `${scaledPx}px "Courier New", Courier, monospace`;
    case 'Helvetica':
    default:
      return `${scaledPx}px Helvetica, Arial, sans-serif`;
  }
}

function renderPreviewOverlay() {
  const W = overlayCanvas.width;
  const H = overlayCanvas.height;
  ctx.clearRect(0, 0, W, H);

  const settings = getSettings();
  const label = buildLabelForPage(currentPage, settings);

  if (!label) {
    previewStatusBadge.textContent = 'Skipped (no number on this page)';
    return;
  }

  previewStatusBadge.textContent = `Preview: "${label}"`;

  const scaledFontPx = settings.fontSize * currentRenderScale;
  const scaledMarginPx = settings.margin * currentRenderScale;
  const padX = 6 * currentRenderScale;
  const padY = 3 * currentRenderScale;

  ctx.save();
  ctx.font = getCssFont(settings.fontFamily, scaledFontPx);

  const isTop = settings.position.startsWith('top');
  const y = isTop ? scaledMarginPx : H - scaledMarginPx;
  ctx.textBaseline = isTop ? 'top' : 'bottom';

  let x;
  if (settings.position.endsWith('left')) {
    ctx.textAlign = 'left';
    x = scaledMarginPx;
  } else if (settings.position.endsWith('right')) {
    ctx.textAlign = 'right';
    x = W - scaledMarginPx;
  } else {
    ctx.textAlign = 'center';
    x = W / 2;
  }

  // Only draw background fill if enabled (default is No Fill)
  if (settings.bgFill) {
    const metrics = ctx.measureText(label);
    const boxW = metrics.width + padX * 2;
    const boxH = scaledFontPx + padY * 2;
    let boxX = x - padX;
    if (ctx.textAlign === 'center') boxX = x - boxW / 2;
    if (ctx.textAlign === 'right') boxX = x - metrics.width - padX;
    const boxY = isTop ? y - padY : y - scaledFontPx - padY;

    ctx.fillStyle = settings.bgColorHex;
    ctx.fillRect(boxX, boxY, boxW, boxH);
  }

  ctx.fillStyle = settings.colorHex;
  ctx.fillText(label, x, y);
  ctx.restore();
}

function hexToPdfRgb(hex) {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.substring(0, 2), 16) / 255;
  const g = parseInt(clean.substring(2, 4), 16) / 255;
  const b = parseInt(clean.substring(4, 6), 16) / 255;
  return PDFLib.rgb(r, g, b);
}

// Compute PDF drawText & optional background rectangle placement accounting for rotated pages
function computePdfPlacement(box, pageRotationDeg, position, margin, textWidth, fontSize) {
  const rot = ((pageRotationDeg % 360) + 360) % 360;
  const isRotated = rot === 90 || rot === 270;
  const visualW = isRotated ? box.height : box.width;
  const visualH = isRotated ? box.width : box.height;

  let vx;
  if (position.endsWith('left')) {
    vx = margin;
  } else if (position.endsWith('right')) {
    vx = visualW - margin - textWidth;
  } else {
    vx = (visualW - textWidth) / 2;
  }

  const isTop = position.startsWith('top');
  const vyTop = isTop ? margin : visualH - margin - fontSize;
  const vyBaseline = isTop ? margin + fontSize * 0.82 : visualH - margin - fontSize * 0.18;

  const padX = 6;
  const padY = 3;
  const rx = vx - padX;
  const ry = vyTop - padY;
  const rw = textWidth + padX * 2;
  const rh = fontSize + padY * 2;

  if (rot === 90) {
    return {
      text: {
        x: box.x + vyBaseline,
        y: box.y + vx,
        rotate: PDFLib.degrees(90)
      },
      rect: {
        x: box.x + ry + rh,
        y: box.y + rx,
        width: rw,
        height: rh,
        rotate: PDFLib.degrees(90)
      }
    };
  }
  if (rot === 180) {
    return {
      text: {
        x: box.x + box.width - vx,
        y: box.y + vyBaseline,
        rotate: PDFLib.degrees(180)
      },
      rect: {
        x: box.x + box.width - rx,
        y: box.y + ry + rh,
        width: rw,
        height: rh,
        rotate: PDFLib.degrees(180)
      }
    };
  }
  if (rot === 270) {
    return {
      text: {
        x: box.x + box.width - vyBaseline,
        y: box.y + box.height - vx,
        rotate: PDFLib.degrees(270)
      },
      rect: {
        x: box.x + box.width - (ry + rh),
        y: box.y + box.height - rx,
        width: rw,
        height: rh,
        rotate: PDFLib.degrees(270)
      }
    };
  }

  // Standard 0° orientation
  return {
    text: {
      x: box.x + vx,
      y: box.y + box.height - vyBaseline,
      rotate: PDFLib.degrees(0)
    },
    rect: {
      x: box.x + rx,
      y: box.y + box.height - (ry + rh),
      width: rw,
      height: rh,
      rotate: PDFLib.degrees(0)
    }
  };
}

applyNumbersBtn.addEventListener('click', async () => {
  if (!pdfBytes) return;

  hideAlert();
  applyNumbersBtn.disabled = true;
  const originalHtml = applyNumbersBtn.innerHTML;
  applyNumbersBtn.innerHTML = '<span>Adding Page Numbers...</span>';

  try {
    const settings = getSettings();
    const pdfDoc = await PDFLib.PDFDocument.load(pdfBytes);

    const fontEnum = PDFLib.StandardFonts[settings.fontFamily] || PDFLib.StandardFonts.Helvetica;
    const embeddedFont = await pdfDoc.embedFont(fontEnum);
    const textColor = hexToPdfRgb(settings.colorHex);
    const bgColor = settings.bgFill ? hexToPdfRgb(settings.bgColorHex) : null;

    const pages = pdfDoc.getPages();
    let stampedCount = 0;

    pages.forEach((page, idx) => {
      const pageNum = idx + 1;
      const label = buildLabelForPage(pageNum, settings);
      if (!label) return;

      const box = page.getCropBox();
      const rot = page.getRotation().angle;
      const textWidth = embeddedFont.widthOfTextAtSize(label, settings.fontSize);

      const placement = computePdfPlacement(
        box,
        rot,
        settings.position,
        settings.margin,
        textWidth,
        settings.fontSize
      );

      if (settings.bgFill && bgColor) {
        page.drawRectangle({
          x: placement.rect.x,
          y: placement.rect.y,
          width: placement.rect.width,
          height: placement.rect.height,
          color: bgColor,
          rotate: placement.rect.rotate
        });
      }

      page.drawText(label, {
        x: placement.text.x,
        y: placement.text.y,
        size: settings.fontSize,
        font: embeddedFont,
        color: textColor,
        rotate: placement.text.rotate
      });

      stampedCount++;
    });

    const outBytes = await pdfDoc.save();
    const rawName = outputFilenameInput.value.trim() || 'Live PDF-numbered';
    const cleanName = rawName.endsWith('.pdf') ? rawName : `${rawName}.pdf`;

    downloadBlob(outBytes, cleanName);
    showAlert(`Success! Added page numbers to ${stampedCount} ${stampedCount === 1 ? 'page' : 'pages'} in "${cleanName}".`, 'success');
  } catch (err) {
    console.error(err);
    showAlert('Failed to add page numbers. Please ensure the PDF is not encrypted.');
  } finally {
    applyNumbersBtn.disabled = false;
    applyNumbersBtn.innerHTML = originalHtml;
    lucide.createIcons();
  }
});