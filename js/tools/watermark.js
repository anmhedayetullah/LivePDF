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
const previewBadge = document.getElementById('previewBadge');

const modeTextBtn = document.getElementById('modeTextBtn');
const modeImageBtn = document.getElementById('modeImageBtn');
const textControlsGroup = document.getElementById('textControlsGroup');
const imageControlsGroup = document.getElementById('imageControlsGroup');

const wmTextInput = document.getElementById('wmTextInput');
const fontFamilySelect = document.getElementById('fontFamilySelect');
const fontSizeInput = document.getElementById('fontSizeInput');
const wmColorInput = document.getElementById('wmColorInput');
const wmColorSwatches = document.querySelectorAll('[data-wm-color]');

const wmImageInput = document.getElementById('wmImageInput');
const wmImageFileName = document.getElementById('wmImageFileName');
const imgScaleInput = document.getElementById('imgScaleInput');
const imgScaleLabel = document.getElementById('imgScaleLabel');
const imgSize35Btn = document.getElementById('imgSize35Btn');
const imgFitWidthBtn = document.getElementById('imgFitWidthBtn');
const imgFullPageBtn = document.getElementById('imgFullPageBtn');

const layerBehindBtn = document.getElementById('layerBehindBtn');
const layerTopBtn = document.getElementById('layerTopBtn');

const tileModeCheckbox = document.getElementById('tileModeCheckbox');
const positionGridWrapper = document.getElementById('positionGridWrapper');
const posButtons = document.querySelectorAll('.pos-btn');

const opacityInput = document.getElementById('opacityInput');
const opacityLabel = document.getElementById('opacityLabel');
const rotationInput = document.getElementById('rotationInput');
const rotationLabel = document.getElementById('rotationLabel');

const fromPageInput = document.getElementById('fromPageInput');
const toPageInput = document.getElementById('toPageInput');
const outputFilenameInput = document.getElementById('outputFilename');
const applyWatermarkBtn = document.getElementById('applyWatermarkBtn');

const pdfCanvas = document.getElementById('pdfCanvas');
const overlayCanvas = document.getElementById('previewOverlayCanvas');
const handlesCanvas = document.getElementById('handlesOverlayCanvas');
const pdfCtx = pdfCanvas.getContext('2d');
const ctx = overlayCanvas.getContext('2d');
const hCtx = handlesCanvas.getContext('2d');

// State
let pdfBytes = null;
let pdfJsDoc = null;
let totalPages = 0;
let currentPage = 1;
let currentRenderScale = 1;
let cssStageWidth = 500;
let cssStageHeight = 700;
let stageDpr = 2;

let wmMode = 'text'; // 'text' | 'image'
let behindText = true;
let isFullPage = false;

// Normalized watermark center (0..1)
let wmNormX = 0.5;
let wmNormY = 0.5;

let loadedWmImage = null;
let loadedWmPngBytes = null;

// Interactive Move & Unified Corner Transform (Rotate + Resize) state
let interactionMode = null; // 'move' | 'transform'
let dragStartMouse = { x: 0, y: 0 };
let dragStartNorm = { x: 0.5, y: 0.5 };
let transformStartDist = 50;
let transformStartAngle = 0;
let transformStartRotDeg = 0;
let transformStartImgPct = 35;
let transformStartFontPt = 48;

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

// Mode Switching (Text vs Image)
function setWatermarkMode(mode) {
  wmMode = mode;
  if (mode === 'text') {
    isFullPage = false;
    modeTextBtn.classList.add('bg-white', 'text-coral', 'font-bold', 'shadow-sm');
    modeTextBtn.classList.remove('text-stone-600', 'font-semibold');
    modeImageBtn.classList.remove('bg-white', 'text-coral', 'font-bold', 'shadow-sm');
    modeImageBtn.classList.add('text-stone-600', 'font-semibold');

    textControlsGroup.classList.remove('hidden');
    imageControlsGroup.classList.add('hidden');
  } else {
    modeImageBtn.classList.add('bg-white', 'text-coral', 'font-bold', 'shadow-sm');
    modeImageBtn.classList.remove('text-stone-600', 'font-semibold');
    modeTextBtn.classList.remove('bg-white', 'text-coral', 'font-bold', 'shadow-sm');
    modeTextBtn.classList.add('text-stone-600', 'font-semibold');

    imageControlsGroup.classList.remove('hidden');
    textControlsGroup.classList.add('hidden');
  }
  updateFullPageButtonHighlight();
  renderPreviewOverlay();
}

modeTextBtn.addEventListener('click', () => setWatermarkMode('text'));
modeImageBtn.addEventListener('click', () => setWatermarkMode('image'));

// Layer Mode (Behind PDF Text vs Blend Over Scans)
function setBehindTextMode(behind) {
  behindText = behind;
  if (behind) {
    layerBehindBtn.classList.remove('border', 'border-stone-200', 'text-stone-600', 'font-semibold');
    layerBehindBtn.classList.add('border-2', 'border-coral', 'bg-coral-light', 'text-coral', 'font-bold');

    layerTopBtn.classList.remove('border-2', 'border-coral', 'bg-coral-light', 'text-coral', 'font-bold');
    layerTopBtn.classList.add('border', 'border-stone-200', 'text-stone-600', 'font-semibold');
  } else {
    layerTopBtn.classList.remove('border', 'border-stone-200', 'text-stone-600', 'font-semibold');
    layerTopBtn.classList.add('border-2', 'border-coral', 'bg-coral-light', 'text-coral', 'font-bold');

    layerBehindBtn.classList.remove('border-2', 'border-coral', 'bg-coral-light', 'text-coral', 'font-bold');
    layerBehindBtn.classList.add('border', 'border-stone-200', 'text-stone-600', 'font-semibold');
  }
  overlayCanvas.style.mixBlendMode = 'multiply';
}

layerBehindBtn.addEventListener('click', () => setBehindTextMode(true));
layerTopBtn.addEventListener('click', () => setBehindTextMode(false));

function updateFullPageButtonHighlight() {
  if (isFullPage) {
    imgFullPageBtn.classList.remove('bg-stone-100', 'text-stone-700');
    imgFullPageBtn.classList.add('bg-coral', 'text-white');
  } else {
    imgFullPageBtn.classList.remove('bg-coral', 'text-white');
    imgFullPageBtn.classList.add('bg-stone-100', 'text-stone-700');
  }
}

// Color Swatches
wmColorSwatches.forEach((swatch) => {
  swatch.addEventListener('click', () => {
    wmColorInput.value = swatch.dataset.wmColor;
    renderPreviewOverlay();
  });
});

// Quick Snap Position Grid
function clearPosButtonsHighlight() {
  posButtons.forEach((b) => {
    b.classList.remove('border-2', 'border-coral', 'bg-coral-light', 'text-coral', 'font-bold');
    b.classList.add('border', 'border-stone-200', 'text-stone-600', 'font-semibold');
  });
}

posButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    isFullPage = false;
    updateFullPageButtonHighlight();
    clearPosButtonsHighlight();
    btn.classList.remove('border', 'border-stone-200', 'text-stone-600', 'font-semibold');
    btn.classList.add('border-2', 'border-coral', 'bg-coral-light', 'text-coral', 'font-bold');

    const pos = btn.dataset.pos;
    if (pos.endsWith('left')) wmNormX = 0.2;
    else if (pos.endsWith('right')) wmNormX = 0.8;
    else wmNormX = 0.5;

    if (pos.startsWith('top')) wmNormY = 0.15;
    else if (pos.startsWith('bottom')) wmNormY = 0.85;
    else wmNormY = 0.5;

    renderPreviewOverlay();
  });
});

// Tile Mode Toggle
tileModeCheckbox.addEventListener('change', () => {
  if (tileModeCheckbox.checked) {
    isFullPage = false;
    updateFullPageButtonHighlight();
    positionGridWrapper.classList.add('opacity-40', 'pointer-events-none');
    handlesCanvas.style.pointerEvents = 'none';
  } else {
    positionGridWrapper.classList.remove('opacity-40', 'pointer-events-none');
    handlesCanvas.style.pointerEvents = 'auto';
  }
  renderPreviewOverlay();
});

// Image Size Slider & Quick Presets (35%, 100% Width, Full Page)
imgScaleInput.addEventListener('input', () => {
  isFullPage = false;
  updateFullPageButtonHighlight();
  imgScaleLabel.textContent = `${imgScaleInput.value}%`;
  renderPreviewOverlay();
});

imgSize35Btn.addEventListener('click', () => {
  isFullPage = false;
  updateFullPageButtonHighlight();
  imgScaleInput.value = 35;
  imgScaleLabel.textContent = '35%';
  renderPreviewOverlay();
});

imgFitWidthBtn.addEventListener('click', () => {
  isFullPage = false;
  updateFullPageButtonHighlight();
  wmNormX = 0.5;
  wmNormY = 0.5;
  imgScaleInput.value = 100;
  imgScaleLabel.textContent = '100%';
  renderPreviewOverlay();
});

imgFullPageBtn.addEventListener('click', () => {
  isFullPage = true;
  tileModeCheckbox.checked = false;
  positionGridWrapper.classList.remove('opacity-40', 'pointer-events-none');
  handlesCanvas.style.pointerEvents = 'auto';
  wmNormX = 0.5;
  wmNormY = 0.5;
  rotationInput.value = 0;
  rotationLabel.textContent = '0°';
  imgScaleInput.value = 100;
  imgScaleLabel.textContent = 'Full Page';
  updateFullPageButtonHighlight();
  renderPreviewOverlay();
});

// Opacity & Rotation Sliders
opacityInput.addEventListener('input', () => {
  opacityLabel.textContent = `${opacityInput.value}%`;
  renderPreviewOverlay();
});

rotationInput.addEventListener('input', () => {
  rotationLabel.textContent = `${rotationInput.value}°`;
  renderPreviewOverlay();
});

[wmTextInput, fontFamilySelect, fontSizeInput, wmColorInput, fromPageInput, toPageInput].forEach(
  (el) => {
    el.addEventListener('input', renderPreviewOverlay);
    el.addEventListener('change', renderPreviewOverlay);
  }
);

// Load Watermark Image & convert to clean PNG bytes for pdf-lib
wmImageInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  hideAlert();

  try {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.src = objectUrl;
    await img.decode();

    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = img.naturalWidth;
    tempCanvas.height = img.naturalHeight;
    const tCtx = tempCanvas.getContext('2d');
    tCtx.drawImage(img, 0, 0);

    const pngBlob = await new Promise((resolve) => tempCanvas.toBlob(resolve, 'image/png'));
    loadedWmPngBytes = new Uint8Array(await pngBlob.arrayBuffer());
    loadedWmImage = img;
    wmImageFileName.textContent = file.name;

    rotationInput.value = 0;
    rotationLabel.textContent = '0°';

    renderPreviewOverlay();
  } catch (err) {
    console.error(err);
    showAlert('Could not load the selected watermark image.');
  }
});

function getSettings() {
  const fromPage = Math.max(1, Math.min(totalPages, Number(fromPageInput.value) || 1));
  const toPage = Math.max(fromPage, Math.min(totalPages, Number(toPageInput.value) || totalPages));

  return {
    mode: wmMode,
    behindText,
    isFullPage,
    text: wmTextInput.value || 'FREE.PDF',
    fontFamily: fontFamilySelect.value,
    fontSize: Math.max(10, Math.min(220, Number(fontSizeInput.value) || 48)),
    colorHex: wmColorInput.value,
    imgScalePct: Number(imgScaleInput.value) || 35,
    tiled: tileModeCheckbox.checked,
    normX: wmNormX,
    normY: wmNormY,
    opacity: (Number(opacityInput.value) || 25) / 100,
    rotationDeg: Number(rotationInput.value) || 0,
    fromPage,
    toPage
  };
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

    fromPageInput.value = 1;
    fromPageInput.max = totalPages;
    toPageInput.value = totalPages;
    toPageInput.max = totalPages;

    const baseName = file.name.replace(/\.pdf$/i, '');
    outputFilenameInput.value = `${baseName}-watermarked`;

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
  const cssViewport = page.getViewport({ scale: currentRenderScale });

  cssStageWidth = Math.floor(cssViewport.width);
  cssStageHeight = Math.floor(cssViewport.height);

  stageDpr = Math.min(Math.max(window.devicePixelRatio || 1, 2), 3);
  const hiDpiViewport = page.getViewport({ scale: currentRenderScale * stageDpr });

  [pdfCanvas, overlayCanvas, handlesCanvas].forEach((canvas) => {
    canvas.width = Math.floor(hiDpiViewport.width);
    canvas.height = Math.floor(hiDpiViewport.height);
    canvas.style.width = `${cssStageWidth}px`;
    canvas.style.height = `${cssStageHeight}px`;
  });

  await page.render({ canvasContext: pdfCtx, viewport: hiDpiViewport }).promise;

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
    case 'CourierBold':
      return `bold ${scaledPx}px "Courier New", Courier, monospace`;
    case 'Helvetica':
    default:
      return `${scaledPx}px Helvetica, Arial, sans-serif`;
  }
}

// Compute current watermark geometry in logical CSS pixels (cx, cy, drawW, drawH, rad)
function getPreviewWatermarkGeometry() {
  const W = cssStageWidth;
  const H = cssStageHeight;
  const settings = getSettings();
  const rad = (settings.rotationDeg * Math.PI) / 180;

  if (settings.mode === 'text') {
    const scaledPx = settings.fontSize * currentRenderScale;
    ctx.save();
    ctx.font = getCssFont(settings.fontFamily, scaledPx);
    const drawW = Math.max(24, ctx.measureText(settings.text).width);
    const drawH = Math.max(16, scaledPx * 0.85);
    ctx.restore();

    return {
      cx: settings.normX * W,
      cy: settings.normY * H,
      drawW,
      drawH,
      rad
    };
  }

  if (settings.mode === 'image' && loadedWmImage) {
    if (settings.isFullPage) {
      return {
        cx: W / 2,
        cy: H / 2,
        drawW: W,
        drawH: H,
        rad
      };
    }
    const drawW = W * (settings.imgScalePct / 100);
    const aspect = loadedWmImage.naturalHeight / loadedWmImage.naturalWidth;
    const drawH = drawW * aspect;
    return {
      cx: settings.normX * W,
      cy: settings.normY * H,
      drawW,
      drawH,
      rad
    };
  }

  return null;
}

function computeTiledAnchors(W, H, wmW, wmH) {
  const anchors = [];
  const stepX = Math.max(wmW * 1.45, W / 2.6);
  const stepY = Math.max(wmH * 2.4, H / 4.2);
  for (let y = stepY * 0.55; y < H; y += stepY) {
    for (let x = stepX * 0.45; x < W; x += stepX) {
      anchors.push({ cx: x, cy: y });
    }
  }
  return anchors.length ? anchors : [{ cx: W / 2, cy: H / 2 }];
}

function renderPreviewOverlay() {
  const W = cssStageWidth;
  const H = cssStageHeight;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
  ctx.scale(stageDpr, stageDpr);

  hCtx.save();
  hCtx.setTransform(1, 0, 0, 1, 0, 0);
  hCtx.clearRect(0, 0, handlesCanvas.width, handlesCanvas.height);
  hCtx.scale(stageDpr, stageDpr);

  const settings = getSettings();
  if (currentPage < settings.fromPage || currentPage > settings.toPage) {
    previewBadge.textContent = 'Skipped on this page';
    ctx.restore();
    hCtx.restore();
    return;
  }

  if (settings.mode === 'image' && !loadedWmImage) {
    previewBadge.textContent = 'Select a logo image to preview';
    ctx.restore();
    hCtx.restore();
    return;
  }

  previewBadge.textContent = settings.tiled
    ? 'Tiled Watermark Preview'
    : 'Drag to move • Drag corners to resize & rotate';

  ctx.globalAlpha = settings.opacity;
  const rad = (settings.rotationDeg * Math.PI) / 180;

  if (settings.mode === 'text') {
    const scaledPx = settings.fontSize * currentRenderScale;
    ctx.font = getCssFont(settings.fontFamily, scaledPx);
    ctx.fillStyle = settings.colorHex;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const textW = ctx.measureText(settings.text).width;
    const textH = scaledPx * 0.72;
    const anchors = settings.tiled
      ? computeTiledAnchors(W, H, textW, textH)
      : [{ cx: settings.normX * W, cy: settings.normY * H }];

    for (const { cx, cy } of anchors) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rad);
      ctx.fillText(settings.text, 0, 0);
      ctx.restore();
    }
  } else if (settings.mode === 'image' && loadedWmImage) {
    if (settings.isFullPage) {
      ctx.save();
      ctx.translate(W / 2, H / 2);
      ctx.rotate(rad);
      ctx.drawImage(loadedWmImage, -W / 2, -H / 2, W, H);
      ctx.restore();
    } else {
      const drawW = W * (settings.imgScalePct / 100);
      const aspect = loadedWmImage.naturalHeight / loadedWmImage.naturalWidth;
      const drawH = drawW * aspect;
      const anchors = settings.tiled
        ? computeTiledAnchors(W, H, drawW, drawH)
        : [{ cx: settings.normX * W, cy: settings.normY * H }];

      for (const { cx, cy } of anchors) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rad);
        ctx.drawImage(loadedWmImage, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
      }
    }
  }

  ctx.restore();

  if (!settings.tiled) {
    drawInteractiveHandles();
  }

  hCtx.restore();
}

// Draw clean dashed box with 4 corner circles
function drawInteractiveHandles() {
  const geom = getPreviewWatermarkGeometry();
  if (!geom) return;

  const { cx, cy, drawW, drawH, rad } = geom;
  const pad = 6;
  const halfW = drawW / 2 + pad;
  const halfH = drawH / 2 + pad;

  hCtx.save();
  hCtx.translate(cx, cy);
  hCtx.rotate(rad);

  hCtx.strokeStyle = 'rgba(255, 107, 74, 0.9)';
  hCtx.lineWidth = 1.5;
  hCtx.setLineDash([5, 4]);
  hCtx.strokeRect(-halfW, -halfH, halfW * 2, halfH * 2);
  hCtx.setLineDash([]);

  const corners = [
    [-halfW, -halfH],
    [halfW, -halfH],
    [halfW, halfH],
    [-halfW, halfH]
  ];

  for (const [hx, hy] of corners) {
    hCtx.beginPath();
    hCtx.arc(hx, hy, 6, 0, Math.PI * 2);
    hCtx.fillStyle = '#FFFFFF';
    hCtx.fill();
    hCtx.lineWidth = 2.4;
    hCtx.strokeStyle = '#FF6B4A';
    hCtx.stroke();
  }

  hCtx.restore();
}

// Pointer Hit-Testing in Logical CSS Pixels
function getCanvasMousePos(e) {
  const rect = handlesCanvas.getBoundingClientRect();
  const clientX = e.touches ? e.touches[0].clientX : e.clientX;
  const clientY = e.touches ? e.touches[0].clientY : e.clientY;
  return {
    x: clientX - rect.left,
    y: clientY - rect.top
  };
}

function hitTestWatermark(mx, my) {
  if (tileModeCheckbox.checked) return null;
  const geom = getPreviewWatermarkGeometry();
  if (!geom) return null;

  const { cx, cy, drawW, drawH, rad } = geom;
  const dx = mx - cx;
  const dy = my - cy;

  const lx = dx * Math.cos(-rad) - dy * Math.sin(-rad);
  const ly = dx * Math.sin(-rad) + dy * Math.cos(-rad);

  const pad = 6;
  const halfW = drawW / 2 + pad;
  const halfH = drawH / 2 + pad;

  const corners = [
    { id: 'nw', x: -halfW, y: -halfH },
    { id: 'ne', x: halfW, y: -halfH },
    { id: 'se', x: halfW, y: halfH },
    { id: 'sw', x: -halfW, y: halfH }
  ];

  for (const c of corners) {
    if (Math.hypot(lx - c.x, ly - c.y) <= 13) {
      return { type: 'transform', corner: c.id };
    }
  }

  if (Math.abs(lx) <= halfW && Math.abs(ly) <= halfH) {
    return { type: 'move' };
  }

  return null;
}

function handlePointerDown(e) {
  const pos = getCanvasMousePos(e);
  const hit = hitTestWatermark(pos.x, pos.y);
  if (!hit) return;

  if (e.cancelable) e.preventDefault();
  interactionMode = hit.type;
  dragStartMouse = pos;
  dragStartNorm = { x: wmNormX, y: wmNormY };

  if (interactionMode === 'transform') {
    const cx = wmNormX * cssStageWidth;
    const cy = wmNormY * cssStageHeight;
    transformStartDist = Math.max(12, Math.hypot(pos.x - cx, pos.y - cy));
    transformStartAngle = Math.atan2(pos.y - cy, pos.x - cx);
    transformStartRotDeg = Number(rotationInput.value) || 0;
    transformStartImgPct = Number(imgScaleInput.value) || 35;
    transformStartFontPt = Number(fontSizeInput.value) || 48;
    handlesCanvas.style.cursor = 'grabbing';
  }

  clearPosButtonsHighlight();
}

function handlePointerMove(e) {
  const pos = getCanvasMousePos(e);
  const W = cssStageWidth;
  const H = cssStageHeight;

  if (!interactionMode) {
    const hit = hitTestWatermark(pos.x, pos.y);
    if (!hit) {
      handlesCanvas.style.cursor = 'default';
    } else if (hit.type === 'transform') {
      handlesCanvas.style.cursor = 'grab';
    } else {
      handlesCanvas.style.cursor = 'move';
    }
    return;
  }

  if (e.cancelable) e.preventDefault();

  if (interactionMode === 'move') {
    isFullPage = false;
    updateFullPageButtonHighlight();
    const dxNorm = (pos.x - dragStartMouse.x) / W;
    const dyNorm = (pos.y - dragStartMouse.y) / H;
    wmNormX = Math.max(0.02, Math.min(0.98, dragStartNorm.x + dxNorm));
    wmNormY = Math.max(0.02, Math.min(0.98, dragStartNorm.y + dyNorm));
    renderPreviewOverlay();
    return;
  }

  if (interactionMode === 'transform') {
    isFullPage = false;
    updateFullPageButtonHighlight();

    const cx = wmNormX * W;
    const cy = wmNormY * H;

    const currDist = Math.hypot(pos.x - cx, pos.y - cy);
    const scaleRatio = currDist / transformStartDist;

    if (wmMode === 'image' && loadedWmImage) {
      const newPct = Math.round(Math.max(5, Math.min(150, transformStartImgPct * scaleRatio)));
      imgScaleInput.value = newPct;
      imgScaleLabel.textContent = `${newPct}%`;
    } else if (wmMode === 'text') {
      const newPt = Math.round(Math.max(10, Math.min(220, transformStartFontPt * scaleRatio)));
      fontSizeInput.value = newPt;
    }

    const currAngle = Math.atan2(pos.y - cy, pos.x - cx);
    const deltaDeg = ((currAngle - transformStartAngle) * 180) / Math.PI;
    let newDeg = Math.round(transformStartRotDeg + deltaDeg);
    if (e.shiftKey) {
      newDeg = Math.round(newDeg / 15) * 15;
    }
    while (newDeg > 180) newDeg -= 360;
    while (newDeg < -180) newDeg += 360;

    rotationInput.value = newDeg;
    rotationLabel.textContent = `${newDeg}°`;

    renderPreviewOverlay();
  }
}

function handlePointerUp() {
  interactionMode = null;
}

handlesCanvas.addEventListener('mousedown', handlePointerDown);
handlesCanvas.addEventListener('touchstart', handlePointerDown, { passive: false });
window.addEventListener('mousemove', handlePointerMove);
window.addEventListener('touchmove', handlePointerMove, { passive: false });
window.addEventListener('mouseup', handlePointerUp);
window.addEventListener('touchend', handlePointerUp);

function hexToPdfRgb(hex) {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.substring(0, 2), 16) / 255;
  const g = parseInt(clean.substring(2, 4), 16) / 255;
  const b = parseInt(clean.substring(4, 6), 16) / 255;
  return PDFLib.rgb(r, g, b);
}

// Convert visual center (vcx, vcy) and box size (w, h) into rotated pdf-lib bottom-left anchor
function computePdfRotatedAnchor(box, pageRotationDeg, vcx, vcy, w, h, userRotationDeg) {
  const pageRot = ((pageRotationDeg % 360) + 360) % 360;

  let pdfCx, pdfCy;
  if (pageRot === 90) {
    pdfCx = box.x + vcy;
    pdfCy = box.y + vcx;
  } else if (pageRot === 180) {
    pdfCx = box.x + (box.width - vcx);
    pdfCy = box.y + vcy;
  } else if (pageRot === 270) {
    pdfCx = box.x + (box.height - vcy);
    pdfCy = box.y + (box.width - vcx);
  } else {
    pdfCx = box.x + vcx;
    pdfCy = box.y + (box.height - vcy);
  }

  const totalThetaDeg = -userRotationDeg + pageRot;
  const thetaRad = (totalThetaDeg * Math.PI) / 180;

  const dx = (-w / 2) * Math.cos(thetaRad) - (-h / 2) * Math.sin(thetaRad);
  const dy = (-w / 2) * Math.sin(thetaRad) + (-h / 2) * Math.cos(thetaRad);

  return {
    x: pdfCx + dx,
    y: pdfCy + dy,
    rotate: PDFLib.degrees(totalThetaDeg)
  };
}

// Wrap existing page streams in q...Q so watermark stream can be safely moved to index 0
function wrapExistingPageStreams(pdfDoc, page) {
  const contentsKey = PDFLib.PDFName.of('Contents');
  const rawContents = page.node.get(contentsKey);

  let contentsArray;
  if (!rawContents) {
    contentsArray = pdfDoc.context.obj([]);
    page.node.set(contentsKey, contentsArray);
  } else if (rawContents instanceof PDFLib.PDFArray) {
    contentsArray = rawContents;
  } else {
    contentsArray = pdfDoc.context.obj([rawContents]);
    page.node.set(contentsKey, contentsArray);
  }

  const hadExistingContent = contentsArray.size() > 0;
  if (hadExistingContent) {
    const qStart = pdfDoc.context.register(pdfDoc.context.flateStream('q\n'));
    const qEnd = pdfDoc.context.register(pdfDoc.context.flateStream('\nQ\n'));
    contentsArray.insert(0, qStart);
    contentsArray.push(qEnd);
  }

  return {
    contentsArray,
    hadExistingContent,
    countBeforeDraw: contentsArray.size()
  };
}

applyWatermarkBtn.addEventListener('click', async () => {
  if (!pdfBytes) return;

  const settings = getSettings();
  if (settings.mode === 'text' && !settings.text.trim()) {
    showAlert('Please enter watermark text before downloading.');
    return;
  }
  if (settings.mode === 'image' && !loadedWmPngBytes) {
    showAlert('Please select an image or logo file first.');
    return;
  }

  hideAlert();
  applyWatermarkBtn.disabled = true;
  const originalHtml = applyWatermarkBtn.innerHTML;
  applyWatermarkBtn.innerHTML = '<span>Applying Watermark...</span>';

  try {
    const pdfDoc = await PDFLib.PDFDocument.load(pdfBytes);
    const pages = pdfDoc.getPages();

    let embeddedFont = null;
    let embeddedImage = null;
    const textColor = hexToPdfRgb(settings.colorHex);
    const blendMode =
      !settings.behindText && PDFLib.BlendMode ? PDFLib.BlendMode.Multiply : undefined;

    if (settings.mode === 'text') {
      const fontEnum =
        PDFLib.StandardFonts[settings.fontFamily] || PDFLib.StandardFonts.HelveticaBold;
      embeddedFont = await pdfDoc.embedFont(fontEnum);
    } else {
      embeddedImage = await pdfDoc.embedPng(loadedWmPngBytes);
    }

    let stampedPages = 0;

    pages.forEach((page, idx) => {
      const pageNum = idx + 1;
      if (pageNum < settings.fromPage || pageNum > settings.toPage) return;

      const streamState = wrapExistingPageStreams(pdfDoc, page);

      const box = page.getCropBox();
      const pageRot = ((page.getRotation().angle % 360) + 360) % 360;
      const isRotated90or270 = pageRot === 90 || pageRot === 270;
      const visualW = isRotated90or270 ? box.height : box.width;
      const visualH = isRotated90or270 ? box.width : box.height;

      if (settings.mode === 'text') {
        const textW = embeddedFont.widthOfTextAtSize(settings.text, settings.fontSize);
        const textH = settings.fontSize * 0.72;
        const anchors = settings.tiled
          ? computeTiledAnchors(visualW, visualH, textW, textH)
          : [{ cx: settings.normX * visualW, cy: settings.normY * visualH }];

        for (const { cx, cy } of anchors) {
          const placement = computePdfRotatedAnchor(
            box,
            pageRot,
            cx,
            cy,
            textW,
            textH,
            settings.rotationDeg
          );

          page.drawText(settings.text, {
            x: placement.x,
            y: placement.y,
            size: settings.fontSize,
            font: embeddedFont,
            color: textColor,
            opacity: settings.opacity,
            rotate: placement.rotate,
            blendMode
          });
        }
      } else {
        if (settings.isFullPage) {
          const placement = computePdfRotatedAnchor(
            box,
            pageRot,
            visualW / 2,
            visualH / 2,
            visualW,
            visualH,
            settings.rotationDeg
          );

          page.drawImage(embeddedImage, {
            x: placement.x,
            y: placement.y,
            width: visualW,
            height: visualH,
            opacity: settings.opacity,
            rotate: placement.rotate,
            blendMode
          });
        } else {
          const drawW = visualW * (settings.imgScalePct / 100);
          const aspect = embeddedImage.height / embeddedImage.width;
          const drawH = drawW * aspect;
          const anchors = settings.tiled
            ? computeTiledAnchors(visualW, visualH, drawW, drawH)
            : [{ cx: settings.normX * visualW, cy: settings.normY * visualH }];

          for (const { cx, cy } of anchors) {
            const placement = computePdfRotatedAnchor(
              box,
              pageRot,
              cx,
              cy,
              drawW,
              drawH,
              settings.rotationDeg
            );

            page.drawImage(embeddedImage, {
              x: placement.x,
              y: placement.y,
              width: drawW,
              height: drawH,
              opacity: settings.opacity,
              rotate: placement.rotate,
              blendMode
            });
          }
        }
      }

      // Move the actual stream created by pdf-lib (at the tail) to index 0 when behindText is active
      if (settings.behindText && streamState.hadExistingContent) {
        const afterCount = streamState.contentsArray.size();
        if (afterCount > streamState.countBeforeDraw) {
          const lastIdx = afterCount - 1;
          const actualWmStreamRef = streamState.contentsArray.get(lastIdx);
          streamState.contentsArray.remove(lastIdx);
          streamState.contentsArray.insert(0, actualWmStreamRef);
        }
      }

      stampedPages++;
    });

    const outBytes = await pdfDoc.save();
    const rawName = outputFilenameInput.value.trim() || 'Live PDF-watermarked';
    const cleanName = rawName.endsWith('.pdf') ? rawName : `${rawName}.pdf`;

    downloadBlob(outBytes, cleanName);
    showAlert(
      `Success! Watermarked ${stampedPages} ${stampedPages === 1 ? 'page' : 'pages'} in "${cleanName}".`,
      'success'
    );
  } catch (err) {
    console.error(err);
    showAlert('Failed to apply watermark. Please ensure the PDF is not password-protected.');
  } finally {
    applyWatermarkBtn.disabled = false;
    applyWatermarkBtn.innerHTML = originalHtml;
    lucide.createIcons();
  }
});