import { downloadBlob, setupDropzone } from '../core/utils.js';

pdfjsLib.GlobalWorkerOptions.workerSrc =
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

// DOM Elements
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const workspaceSection = document.getElementById('workspaceSection');
const statusAlert = document.getElementById('statusAlert');
const changeFileBtn = document.getElementById('changeFileBtn');

const modeBtns = document.querySelectorAll('.sig-mode-btn');
const drawModePanel = document.getElementById('drawModePanel');
const typeModePanel = document.getElementById('typeModePanel');
const uploadModePanel = document.getElementById('uploadModePanel');

const inkSwatches = document.querySelectorAll('.ink-swatch');
const sigColorInput = document.getElementById('sigColorInput');

const sigPadCanvas = document.getElementById('sigPadCanvas');
const padCtx = sigPadCanvas.getContext('2d');
const clearPadBtn = document.getElementById('clearPadBtn');

const typedSigInput = document.getElementById('typedSigInput');
const sigFontBtns = document.querySelectorAll('.sig-font-btn');

const sigImageInput = document.getElementById('sigImageInput');
const chooseSigImageBtn = document.getElementById('chooseSigImageBtn');
const uploadedSigName = document.getElementById('uploadedSigName');

const pageScopeSelect = document.getElementById('pageScopeSelect');
const customPagesBox = document.getElementById('customPagesBox');
const customPagesInput = document.getElementById('customPagesInput');
const pageScopeSummary = document.getElementById('pageScopeSummary');
const placeSigBtnLabel = document.getElementById('placeSigBtnLabel');

const placeSigBtn = document.getElementById('placeSigBtn');
const copySelToScopeBtn = document.getElementById('copySelToScopeBtn');
const removeSigBtn = document.getElementById('removeSigBtn');
const sigOpacityInput = document.getElementById('sigOpacityInput');
const sigOpacityVal = document.getElementById('sigOpacityVal');

const outputFilenameInput = document.getElementById('outputFilename');
const saveSignedPdfBtn = document.getElementById('saveSignedPdfBtn');

const prevPageBtn = document.getElementById('prevPageBtn');
const nextPageBtn = document.getElementById('nextPageBtn');
const pageIndicator = document.getElementById('pageIndicator');

const pdfBgCanvas = document.getElementById('pdfBgCanvas');
const sigOverlayCanvas = document.getElementById('sigOverlayCanvas');
const bgCtx = pdfBgCanvas.getContext('2d');
const ctx = sigOverlayCanvas.getContext('2d');

// State
let pdfBytes = null;
let pdfJsDoc = null;
let totalPages = 0;
let currentPage = 1;
let renderScale = 1.25;

let sigMode = 'draw'; // 'draw' | 'type' | 'upload'
let sigFont = 'Dancing Script';
let hasDrawnInPad = false;
let isSigningPad = false;
let uploadedImgObj = null;

// { [pageNum]: Array<{ id, groupId?, kind, text?, font?, color?, x, y, width, height, opacity, imgElement, pngBytes }> }
let placedByPage = {};
let selectedSigId = null;

let isDraggingSig = false;
let isResizingSig = false;
let dragOffsetX = 0;
let dragOffsetY = 0;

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

function getPageSigs(page = currentPage) {
  if (!placedByPage[page]) placedByPage[page] = [];
  return placedByPage[page];
}

function getSelectedSig() {
  return getPageSigs().find((s) => s.id === selectedSigId) || null;
}

function deleteSignatureById(sigId, page = currentPage) {
  if (!sigId) return;
  placedByPage[page] = getPageSigs(page).filter((s) => s.id !== sigId);
  if (page === currentPage && selectedSigId === sigId) {
    selectedSigId = null;
  }
  updateSigControls();
  renderOverlay();
}

function updateSigControls() {
  const sel = getSelectedSig();
  removeSigBtn.disabled = !sel;
  copySelToScopeBtn.disabled = !sel;
  if (sel) {
    const pct = Math.round((sel.opacity ?? 1) * 100);
    sigOpacityInput.value = pct;
    sigOpacityVal.textContent = `${pct}%`;
  }
}

// Render a typed signature image & PNG bytes for given text, font, and color
async function renderTypedSignatureAsset(text, fontName, color) {
  if (document.fonts && document.fonts.ready) await document.fonts.ready;

  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = 680;
  tempCanvas.height = 190;
  const tCtx = tempCanvas.getContext('2d');
  tCtx.font = `700 74px "${fontName}", cursive`;
  tCtx.fillStyle = color;
  tCtx.textAlign = 'center';
  tCtx.textBaseline = 'middle';
  tCtx.fillText(text, tempCanvas.width / 2, tempCanvas.height / 2);

  const blob = await new Promise((resolve) => tempCanvas.toBlob(resolve, 'image/png'));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const img = new Image();
  img.src = URL.createObjectURL(blob);
  await img.decode();

  return {
    imgElement: img,
    pngBytes: bytes,
    aspect: tempCanvas.width / tempCanvas.height
  };
}

// Instantly update placed typed signatures on the PDF when font, text, or color changes
async function refreshPlacedTypedSignatures() {
  const text = typedSigInput.value.trim() || 'Signature';
  const color = sigColorInput.value;

  const targetList = [];
  for (const pageNum of Object.keys(placedByPage)) {
    for (const sig of placedByPage[pageNum] || []) {
      if (sig.kind === 'typed') {
        targetList.push(sig);
      }
    }
  }
  if (!targetList.length) return;

  const sel = getSelectedSig();
  const selIsTyped = sel && sel.kind === 'typed';

  for (const sig of targetList) {
    const nextFont = sig.id === selectedSigId || (!selIsTyped && sig.groupId && sel?.groupId === sig.groupId)
      ? sigFont
      : sig.font || sigFont;
    const nextColor = sig.id === selectedSigId ? color : sig.color || color;
    const nextText = sig.id === selectedSigId ? text : sig.text || text;

    const asset = await renderTypedSignatureAsset(nextText, nextFont, nextColor);
    sig.text = nextText;
    sig.font = nextFont;
    sig.color = nextColor;
    sig.imgElement = asset.imgElement;
    sig.pngBytes = asset.pngBytes;
  }

  renderOverlay();
}

// Parse Target Page Selection ("current", "all", or "custom" like "1-3, 5")
function parseCustomPageList(rawText, maxPage) {
  const pagesSet = new Set();
  const parts = String(rawText || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of parts) {
    if (part.includes('-')) {
      const bounds = part.split('-').map((n) => Number(n.trim()));
      if (bounds.length !== 2 || !Number.isInteger(bounds[0]) || !Number.isInteger(bounds[1])) {
        return { error: `Invalid range "${part}". Use numbers like 1-3.` };
      }
      const start = Math.min(bounds[0], bounds[1]);
      const end = Math.max(bounds[0], bounds[1]);
      if (start < 1 || end > maxPage) {
        return { error: `Page range "${part}" is outside 1–${maxPage}.` };
      }
      for (let p = start; p <= end; p++) {
        pagesSet.add(p);
      }
    } else {
      const pageNum = Number(part);
      if (!Number.isInteger(pageNum)) {
        return { error: `Invalid page number "${part}".` };
      }
      if (pageNum < 1 || pageNum > maxPage) {
        return { error: `Page ${pageNum} is outside 1–${maxPage}.` };
      }
      pagesSet.add(pageNum);
    }
  }

  return { pages: Array.from(pagesSet).sort((a, b) => a - b) };
}

function resolveTargetPages(strict = false) {
  const scope = pageScopeSelect.value;
  if (!totalPages) return { pages: [currentPage] };

  if (scope === 'current') {
    return { pages: [currentPage] };
  }

  if (scope === 'all') {
    const all = [];
    for (let p = 1; p <= totalPages; p++) all.push(p);
    return { pages: all };
  }

  const parsed = parseCustomPageList(customPagesInput.value, totalPages);
  if (parsed.error) {
    return strict ? { error: parsed.error } : { pages: [currentPage] };
  }
  if (!parsed.pages.length) {
    return strict
      ? { error: `Enter at least one page number or range between 1 and ${totalPages}.` }
      : { pages: [currentPage] };
  }
  return { pages: parsed.pages };
}

function updatePageScopeUI() {
  const isCustom = pageScopeSelect.value === 'custom';
  customPagesBox.classList.toggle('hidden', !isCustom);

  if (pageScopeSelect.value === 'current') {
    pageScopeSummary.textContent = `Page ${currentPage} only`;
    placeSigBtnLabel.textContent = `Add Signature to Page ${currentPage}`;
  } else if (pageScopeSelect.value === 'all') {
    pageScopeSummary.textContent = totalPages ? `All ${totalPages} pages` : 'All pages';
    placeSigBtnLabel.textContent = totalPages ? `Add Signature to All ${totalPages} Pages` : 'Add Signature to All Pages';
  } else {
    const res = resolveTargetPages(false);
    const listText = res.pages.length ? `Pages: ${res.pages.join(', ')}` : 'Custom pages';
    pageScopeSummary.textContent = listText;
    placeSigBtnLabel.textContent = `Add Signature to ${res.pages.length || 1} Page(s)`;
  }
}

pageScopeSelect.addEventListener('change', () => {
  updatePageScopeUI();
  if (pageScopeSelect.value === 'custom') {
    customPagesInput.focus();
  }
});

customPagesInput.addEventListener('input', updatePageScopeUI);

// Mode Switching
modeBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    sigMode = btn.dataset.sigMode;
    modeBtns.forEach((b) => {
      if (b === btn) {
        b.className = 'sig-mode-btn py-2 rounded-lg bg-white text-stone-900 shadow-sm transition';
      } else {
        b.className = 'sig-mode-btn py-2 rounded-lg text-stone-600 hover:text-stone-900 transition';
      }
    });
    drawModePanel.classList.toggle('hidden', sigMode !== 'draw');
    typeModePanel.classList.toggle('hidden', sigMode !== 'type');
    uploadModePanel.classList.toggle('hidden', sigMode !== 'upload');
  });
});

// Color Swatches
function selectInkColor(color) {
  sigColorInput.value = color;
  inkSwatches.forEach((sw) => {
    const match = sw.dataset.ink.toLowerCase() === color.toLowerCase();
    sw.classList.toggle('ring-2', match);
    sw.classList.toggle('ring-offset-2', match);
    sw.classList.toggle('ring-coral', match);
  });
  refreshPlacedTypedSignatures();
}

inkSwatches.forEach((sw) => {
  sw.addEventListener('click', () => selectInkColor(sw.dataset.ink));
});
sigColorInput.addEventListener('input', () => selectInkColor(sigColorInput.value));

// 8 Signature Font Buttons + Live Typed Text Update
function setSignatureFont(fontName) {
  sigFont = fontName;
  sigFontBtns.forEach((b) => {
    if (b.dataset.sigFont === fontName) {
      b.className = b.className.replace(
        'border border-stone-200 text-stone-700',
        'border-2 border-coral bg-coral-light text-coral font-bold'
      );
    } else {
      b.className = b.className.replace(
        'border-2 border-coral bg-coral-light text-coral font-bold',
        'border border-stone-200 text-stone-700'
      );
    }
  });
  refreshPlacedTypedSignatures();
}

sigFontBtns.forEach((btn) => {
  btn.addEventListener('click', () => setSignatureFont(btn.dataset.sigFont));
});

typedSigInput.addEventListener('input', () => {
  refreshPlacedTypedSignatures();
});

// Drawing Pad Logic
function getPadCoords(e) {
  const rect = sigPadCanvas.getBoundingClientRect();
  const clientX = e.touches ? e.touches[0].clientX : e.clientX;
  const clientY = e.touches ? e.touches[0].clientY : e.clientY;
  const scaleX = sigPadCanvas.width / rect.width;
  const scaleY = sigPadCanvas.height / rect.height;
  return {
    x: (clientX - rect.left) * scaleX,
    y: (clientY - rect.top) * scaleY
  };
}

function startPadDraw(e) {
  if (e.cancelable) e.preventDefault();
  isSigningPad = true;
  hasDrawnInPad = true;
  const { x, y } = getPadCoords(e);
  padCtx.strokeStyle = sigColorInput.value;
  padCtx.lineWidth = 3.2;
  padCtx.lineCap = 'round';
  padCtx.lineJoin = 'round';
  padCtx.beginPath();
  padCtx.moveTo(x, y);
}

function movePadDraw(e) {
  if (!isSigningPad) return;
  if (e.cancelable) e.preventDefault();
  const { x, y } = getPadCoords(e);
  padCtx.lineTo(x, y);
  padCtx.stroke();
}

function endPadDraw() {
  isSigningPad = false;
}

sigPadCanvas.addEventListener('mousedown', startPadDraw);
window.addEventListener('mousemove', movePadDraw);
window.addEventListener('mouseup', endPadDraw);

sigPadCanvas.addEventListener('touchstart', startPadDraw, { passive: false });
window.addEventListener('touchmove', movePadDraw, { passive: false });
window.addEventListener('touchend', endPadDraw);

clearPadBtn.addEventListener('click', () => {
  padCtx.clearRect(0, 0, sigPadCanvas.width, sigPadCanvas.height);
  hasDrawnInPad = false;
});

// Upload Signature Image
chooseSigImageBtn.addEventListener('click', () => sigImageInput.click());

sigImageInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      uploadedImgObj = img;
      uploadedSigName.textContent = `Selected: ${file.name}`;
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
  sigImageInput.value = '';
});

// Build Transparent PNG From Current Signature Mode
async function buildSignaturePng() {
  if (sigMode === 'draw') {
    if (!hasDrawnInPad) {
      showAlert('Please draw your signature inside the box first.');
      return null;
    }
    const blob = await new Promise((resolve) => sigPadCanvas.toBlob(resolve, 'image/png'));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const img = new Image();
    img.src = URL.createObjectURL(blob);
    await img.decode();
    return {
      kind: 'drawn',
      imgElement: img,
      pngBytes: bytes,
      aspect: sigPadCanvas.width / sigPadCanvas.height
    };
  }

  if (sigMode === 'type') {
    const text = typedSigInput.value.trim();
    if (!text) {
      showAlert('Please type a signature name first.');
      return null;
    }
    const asset = await renderTypedSignatureAsset(text, sigFont, sigColorInput.value);
    return {
      kind: 'typed',
      text,
      font: sigFont,
      color: sigColorInput.value,
      ...asset
    };
  }

  if (sigMode === 'upload') {
    if (!uploadedImgObj) {
      showAlert('Please upload a signature image first.');
      return null;
    }
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = uploadedImgObj.naturalWidth || uploadedImgObj.width;
    tempCanvas.height = uploadedImgObj.naturalHeight || uploadedImgObj.height;
    tempCanvas.getContext('2d').drawImage(uploadedImgObj, 0, 0);

    const blob = await new Promise((resolve) => tempCanvas.toBlob(resolve, 'image/png'));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return {
      kind: 'uploaded',
      imgElement: uploadedImgObj,
      pngBytes: bytes,
      aspect: tempCanvas.width / tempCanvas.height
    };
  }

  return null;
}

// Add Signature onto Selected Target Pages
placeSigBtn.addEventListener('click', async () => {
  if (!pdfJsDoc) return;
  hideAlert();

  const targetRes = resolveTargetPages(true);
  if (targetRes.error) {
    showAlert(targetRes.error);
    return;
  }

  const built = await buildSignaturePng();
  if (!built) return;

  const basePageW = pdfBgCanvas.width / renderScale;
  const basePageH = pdfBgCanvas.height / renderScale;
  const w = Math.min(180, basePageW * 0.32);
  const h = w / (built.aspect || 2.8);
  const defaultX = (basePageW - w) / 2;
  const defaultY = basePageH - h - 70;
  const opacity = Number(sigOpacityInput.value) / 100;
  const groupId = crypto.randomUUID();

  let currentPageSigId = null;

  for (const pNum of targetRes.pages) {
    const newSig = {
      id: crypto.randomUUID(),
      groupId,
      kind: built.kind,
      text: built.text,
      font: built.font,
      color: built.color,
      x: defaultX,
      y: defaultY,
      width: w,
      height: h,
      opacity,
      imgElement: built.imgElement,
      pngBytes: built.pngBytes
    };
    getPageSigs(pNum).push(newSig);
    if (pNum === currentPage) {
      currentPageSigId = newSig.id;
    }
  }

  selectedSigId = currentPageSigId;
  updateSigControls();
  renderOverlay();

  if (targetRes.pages.length > 1) {
    showAlert(`Signature added to pages: ${targetRes.pages.join(', ')}.`, 'success');
  }
});

// Copy Selected Signature (Position, Size & Opacity) to Target Pages
copySelToScopeBtn.addEventListener('click', () => {
  const sel = getSelectedSig();
  if (!sel) return;
  hideAlert();

  const targetRes = resolveTargetPages(true);
  if (targetRes.error) {
    showAlert(targetRes.error);
    return;
  }

  let addedCount = 0;
  for (const pNum of targetRes.pages) {
    if (pNum === currentPage) continue;
    getPageSigs(pNum).push({
      id: crypto.randomUUID(),
      groupId: sel.groupId,
      kind: sel.kind,
      text: sel.text,
      font: sel.font,
      color: sel.color,
      x: sel.x,
      y: sel.y,
      width: sel.width,
      height: sel.height,
      opacity: sel.opacity,
      imgElement: sel.imgElement,
      pngBytes: sel.pngBytes
    });
    addedCount++;
  }

  if (addedCount > 0) {
    showAlert(`Copied signature position & size to ${addedCount} other page(s).`, 'success');
  } else {
    showAlert('Select "All Pages" or "Specific Pages / Range" to copy to other pages.');
  }
});

removeSigBtn.addEventListener('click', () => {
  if (!selectedSigId) return;
  deleteSignatureById(selectedSigId, currentPage);
});

sigOpacityInput.addEventListener('input', () => {
  const pct = Number(sigOpacityInput.value);
  sigOpacityVal.textContent = `${pct}%`;
  const sel = getSelectedSig();
  if (sel) {
    sel.opacity = pct / 100;
    renderOverlay();
  }
});

// PDF Load & Page Render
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
    placedByPage = {};
    selectedSigId = null;

    const baseName = file.name.replace(/\.pdf$/i, '');
    outputFilenameInput.value = `${baseName}-signed`;

    dropzone.classList.add('hidden');
    workspaceSection.classList.remove('hidden');

    updateSigControls();
    updatePageScopeUI();
    await renderCurrentPage();
  } catch (err) {
    console.error(err);
    showAlert('Unable to load this PDF. Make sure it is not password-protected.');
  }
}

async function renderCurrentPage() {
  const page = await pdfJsDoc.getPage(currentPage);
  const unscaled = page.getViewport({ scale: 1.0 });
  const maxStageW = Math.min(720, window.innerWidth - 64);
  renderScale = Math.max(0.75, Math.min(1.4, maxStageW / unscaled.width));

  const viewport = page.getViewport({ scale: renderScale });
  pdfBgCanvas.width = Math.floor(viewport.width);
  pdfBgCanvas.height = Math.floor(viewport.height);
  sigOverlayCanvas.width = pdfBgCanvas.width;
  sigOverlayCanvas.height = pdfBgCanvas.height;

  await page.render({ canvasContext: bgCtx, viewport }).promise;

  pageIndicator.textContent = `Page ${currentPage} of ${totalPages}`;
  prevPageBtn.disabled = currentPage <= 1;
  nextPageBtn.disabled = currentPage >= totalPages;

  updatePageScopeUI();
  renderOverlay();
}

prevPageBtn.addEventListener('click', async () => {
  if (currentPage > 1) {
    currentPage--;
    selectedSigId = null;
    updateSigControls();
    await renderCurrentPage();
  }
});

nextPageBtn.addEventListener('click', async () => {
  if (currentPage < totalPages) {
    currentPage++;
    selectedSigId = null;
    updateSigControls();
    await renderCurrentPage();
  }
});

// Canvas Drag, Delete Badge & Resize on PDF Page
function getOverlayCoords(e) {
  const rect = sigOverlayCanvas.getBoundingClientRect();
  const clientX = e.touches ? e.touches[0].clientX : e.clientX;
  const clientY = e.touches ? e.touches[0].clientY : e.clientY;
  return {
    x: (clientX - rect.left) / renderScale,
    y: (clientY - rect.top) / renderScale
  };
}

function getDeleteButtonCenter(sig) {
  return {
    x: sig.x + sig.width + 11 / renderScale,
    y: sig.y - 3 / renderScale
  };
}

function isOnDeleteButton(px, py, sig) {
  const btn = getDeleteButtonCenter(sig);
  return Math.hypot(px - btn.x, py - btn.y) <= 12 / renderScale;
}

function isOnResizeHandle(px, py, sig) {
  return (
    Math.abs(px - (sig.x + sig.width)) <= 10 / renderScale &&
    Math.abs(py - (sig.y + sig.height)) <= 10 / renderScale
  );
}

function isInsideSig(px, py, sig) {
  return px >= sig.x && px <= sig.x + sig.width && py >= sig.y && py <= sig.y + sig.height;
}

function onOverlayDown(e) {
  if (!pdfJsDoc) return;
  const { x, y } = getOverlayCoords(e);
  const sigs = getPageSigs();

  const sel = getSelectedSig();
  if (sel && isOnDeleteButton(x, y, sel)) {
    deleteSignatureById(sel.id, currentPage);
    return;
  }

  if (sel && isOnResizeHandle(x, y, sel)) {
    isResizingSig = true;
    return;
  }

  let hit = null;
  for (let i = sigs.length - 1; i >= 0; i--) {
    if (isInsideSig(x, y, sigs[i])) {
      hit = sigs[i];
      break;
    }
  }

  if (hit) {
    selectedSigId = hit.id;
    isDraggingSig = true;
    dragOffsetX = x - hit.x;
    dragOffsetY = y - hit.y;
    if (hit.kind === 'typed') {
      if (hit.text) typedSigInput.value = hit.text;
      if (hit.font) {
        sigFont = hit.font;
        sigFontBtns.forEach((b) => {
          if (b.dataset.sigFont === sigFont) {
            b.className = b.className.replace(
              'border border-stone-200 text-stone-700',
              'border-2 border-coral bg-coral-light text-coral font-bold'
            );
          } else {
            b.className = b.className.replace(
              'border-2 border-coral bg-coral-light text-coral font-bold',
              'border border-stone-200 text-stone-700'
            );
          }
        });
      }
    }
  } else {
    selectedSigId = null;
  }

  updateSigControls();
  renderOverlay();
}

function onOverlayMove(e) {
  if (!pdfJsDoc) return;

  if (!isDraggingSig && !isResizingSig) {
    const { x, y } = getOverlayCoords(e);
    const sel = getSelectedSig();
    if (sel && isOnDeleteButton(x, y, sel)) {
      sigOverlayCanvas.style.cursor = 'pointer';
    } else if (sel && isOnResizeHandle(x, y, sel)) {
      sigOverlayCanvas.style.cursor = 'nwse-resize';
    } else {
      sigOverlayCanvas.style.cursor = 'move';
    }
    return;
  }

  if (e.cancelable) e.preventDefault();

  const sel = getSelectedSig();
  if (!sel) return;
  const { x, y } = getOverlayCoords(e);

  if (isDraggingSig) {
    sel.x = x - dragOffsetX;
    sel.y = y - dragOffsetY;
  } else if (isResizingSig) {
    const newW = Math.max(40, x - sel.x);
    const aspect = sel.width / Math.max(1, sel.height);
    sel.width = newW;
    sel.height = Math.max(16, newW / aspect);
  }
  renderOverlay();
}

function onOverlayUp() {
  isDraggingSig = false;
  isResizingSig = false;
}

sigOverlayCanvas.addEventListener('mousedown', onOverlayDown);
window.addEventListener('mousemove', onOverlayMove);
window.addEventListener('mouseup', onOverlayUp);

sigOverlayCanvas.addEventListener('touchstart', onOverlayDown, { passive: false });
window.addEventListener('touchmove', onOverlayMove, { passive: false });
window.addEventListener('touchend', onOverlayUp);

function renderOverlay() {
  ctx.clearRect(0, 0, sigOverlayCanvas.width, sigOverlayCanvas.height);
  const sigs = getPageSigs();

  sigs.forEach((sig) => {
    ctx.save();
    ctx.globalAlpha = sig.opacity ?? 1;
    ctx.drawImage(
      sig.imgElement,
      sig.x * renderScale,
      sig.y * renderScale,
      sig.width * renderScale,
      sig.height * renderScale
    );

    if (sig.id === selectedSigId) {
      const bx = sig.x * renderScale;
      const by = sig.y * renderScale;
      const bw = sig.width * renderScale;
      const bh = sig.height * renderScale;

      ctx.strokeStyle = '#FF6B4A';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(bx - 3, by - 3, bw + 6, bh + 6);
      ctx.setLineDash([]);

      // Delete (×) button right beside the selection border
      const delCx = bx + bw + 11;
      const delCy = by - 3;
      ctx.beginPath();
      ctx.arc(delCx, delCy, 10, 0, Math.PI * 2);
      ctx.fillStyle = '#EF4444';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(delCx - 4, delCy - 4);
      ctx.lineTo(delCx + 4, delCy + 4);
      ctx.moveTo(delCx + 4, delCy - 4);
      ctx.lineTo(delCx - 4, delCy + 4);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();

      // Bottom-right resize handle
      ctx.fillStyle = '#FF6B4A';
      ctx.fillRect(bx + bw - 4, by + bh - 4, 10, 10);
    }
    ctx.restore();
  });
}

// Embed Signatures into PDF & Download
saveSignedPdfBtn.addEventListener('click', async () => {
  if (!pdfBytes) return;
  hideAlert();

  const hasAnySig = Object.values(placedByPage).some((arr) => arr && arr.length > 0);
  if (!hasAnySig) {
    showAlert('Please add at least one signature onto a PDF page first.');
    return;
  }

  saveSignedPdfBtn.disabled = true;
  const origHtml = saveSignedPdfBtn.innerHTML;
  saveSignedPdfBtn.innerHTML = '<span>Saving Signed PDF...</span>';

  try {
    const pdfDoc = await PDFLib.PDFDocument.load(pdfBytes);
    const pages = pdfDoc.getPages();

    for (let i = 0; i < pages.length; i++) {
      const pageNum = i + 1;
      const sigs = placedByPage[pageNum] || [];
      if (!sigs.length) continue;

      const pdfPage = pages[i];
      const { width: pdfW, height: pdfH } = pdfPage.getSize();
      const stageW = pdfBgCanvas.width / renderScale;
      const stageH = pdfBgCanvas.height / renderScale;

      for (const sig of sigs) {
        const embeddedPng = await pdfDoc.embedPng(sig.pngBytes);
        const drawW = (sig.width / stageW) * pdfW;
        const drawH = (sig.height / stageH) * pdfH;
        const drawX = (sig.x / stageW) * pdfW;
        const drawY = pdfH - ((sig.y + sig.height) / stageH) * pdfH;

        pdfPage.drawImage(embeddedPng, {
          x: drawX,
          y: drawY,
          width: drawW,
          height: drawH,
          opacity: sig.opacity ?? 1
        });
      }
    }

    const signedBytes = await pdfDoc.save();
    const rawName = outputFilenameInput.value.trim() || 'Live PDF-signed';
    const cleanName = rawName.endsWith('.pdf') ? rawName : `${rawName}.pdf`;

    downloadBlob(signedBytes, cleanName);
    showAlert(`Success! Downloaded "${cleanName}".`, 'success');
  } catch (err) {
    console.error(err);
    showAlert('Failed to save signed PDF. Please try again.');
  } finally {
    saveSignedPdfBtn.disabled = false;
    saveSignedPdfBtn.innerHTML = origHtml;
    lucide.createIcons();
  }
});