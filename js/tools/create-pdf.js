import { downloadBlob } from '../core/utils.js';

// Mode Switcher Elements
const modeTextBtn = document.getElementById('modeTextBtn');
const modeScanBtn = document.getElementById('modeScanBtn');
const textModePanel = document.getElementById('textModePanel');
const scanModePanel = document.getElementById('scanModePanel');
const textFontSizeBox = document.getElementById('textFontSizeBox');

// Text Mode Elements
const statusAlert = document.getElementById('statusAlert');
const docStatsLabel = document.getElementById('docStatsLabel');
const docTitleInput = document.getElementById('docTitleInput');
let docBodyTextarea = document.getElementById('docBodyTextarea');
const insertBulletBtn = document.getElementById('insertBulletBtn');
const clearEditorBtn = document.getElementById('clearEditorBtn');

// Camera Document Scan Elements
const scanCountLabel = document.getElementById('scanCountLabel');
const openCameraBtn = document.getElementById('openCameraBtn');
const addScanImagesBtn = document.getElementById('addScanImagesBtn');
const clearScanImagesBtn = document.getElementById('clearScanImagesBtn');
const nativeCameraInput = document.getElementById('nativeCameraInput');
const scanFileInput = document.getElementById('scanFileInput');
const scanPagesGrid = document.getElementById('scanPagesGrid');
const scanFilterBtns = document.querySelectorAll('.scan-filter-btn');

// Upload Choice Menu Elements
const uploadChoiceTriggerBtn = document.getElementById('uploadChoiceTriggerBtn');
const uploadSourceMenu = document.getElementById('uploadSourceMenu');
const choiceTakePicBtn = document.getElementById('choiceTakePicBtn');
const choiceFromStorageBtn = document.getElementById('choiceFromStorageBtn');

// Live Camera Elements
const cameraViewBox = document.getElementById('cameraViewBox');
const cameraVideoEl = document.getElementById('cameraVideoEl');
const switchCameraBtn = document.getElementById('switchCameraBtn');
const closeCameraBtn = document.getElementById('closeCameraBtn');
const snapPhotoBtn = document.getElementById('snapPhotoBtn');

// Free-Edit Crop Overlay Elements
const cropEditorBox = document.getElementById('cropEditorBox');
const cropEditorTitle = document.getElementById('cropEditorTitle');
const squareCropBtn = document.getElementById('squareCropBtn');
const resetCropQuadBtn = document.getElementById('resetCropQuadBtn');
const closeCropEditorBtn = document.getElementById('closeCropEditorBtn');
const cropAndNextCameraBtn = document.getElementById('cropAndNextCameraBtn');
const cropStage = document.getElementById('cropStage');
const cropStageImg = document.getElementById('cropStageImg');
const cropSvgOverlay = document.getElementById('cropSvgOverlay');
const cropHandlesLayer = document.getElementById('cropHandlesLayer');

// Shared PDF Setup Elements
const pageSizeSelect = document.getElementById('pageSizeSelect');
const orientationBox = document.getElementById('orientationBox');
const orientPortraitBtn = document.getElementById('orientPortraitBtn');
const orientLandscapeBtn = document.getElementById('orientLandscapeBtn');
const marginSelect = document.getElementById('marginSelect');
const fontSizeInput = document.getElementById('fontSizeInput');
const fontSizeVal = document.getElementById('fontSizeVal');
const pageNumbersCheck = document.getElementById('pageNumbersCheck');

const outputFilenameInput = document.getElementById('outputFilename');
const createPdfBtn = document.getElementById('createPdfBtn');

// State
let activeMode = 'text'; // 'text' | 'scan'
let orientation = 'portrait'; // 'portrait' | 'landscape'
let scanFilter = 'magic'; // 'magic' | 'contrast' | 'none'
let cameraStream = null;
let cameraFacing = 'environment'; // 'environment' (rear) | 'user' (front)
let scanPages = [];
let editingScanId = null;
let activeDragHandle = null;
let dragStartNorm = null;
let dragStartQuad = null;
let isBusy = false;

// Fixed Document Title font size (pt / px) so slider never alters title
const FIXED_TITLE_FONT_SIZE = 20;

// Saved selection range inside contenteditable body editor
let savedBodyRange = null;

function ensureDefaultA4PageSize() {
  if (!pageSizeSelect) return;
  const hasA4 = Array.from(pageSizeSelect.options || []).some((opt) => opt.value === 'A4');
  if (hasA4 && (!pageSizeSelect.value || pageSizeSelect.value === 'FIT')) {
    pageSizeSelect.value = 'A4';
  }
}

function clampFontSize(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return 12;
  const min = Number(fontSizeInput?.min) || 8;
  const max = Number(fontSizeInput?.max) || 36;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function getBaseFontSize() {
  return clampFontSize(fontSizeInput?.value || 12);
}

// Keep Document Title size fixed regardless of font size slider
if (docTitleInput) {
  docTitleInput.style.fontSize = `${FIXED_TITLE_FONT_SIZE}px`;
}

// Upgrade #docBodyTextarea to an inline Word-like contenteditable box in-place
function upgradeBodyEditorToWordLike() {
  if (!docBodyTextarea) return;
  if (docBodyTextarea.getAttribute('contenteditable') === 'true') {
    docBodyTextarea.style.paddingTop = '34px';
    docBodyTextarea.style.paddingBottom = '34px';
    return;
  }

  const initialText = docBodyTextarea.value || '';
  const editor = document.createElement('div');
  editor.id = docBodyTextarea.id;
  editor.className = `${docBodyTextarea.className} whitespace-pre-wrap break-words overflow-y-auto focus:outline-none`;
  if (!editor.style.minHeight) {
    editor.style.minHeight = '180px';
  }
  editor.style.paddingTop = '34px';
  editor.style.paddingBottom = '34px';
  editor.setAttribute('contenteditable', 'true');
  editor.setAttribute('role', 'textbox');
  editor.setAttribute('aria-multiline', 'true');
  editor.dataset.placeholder = docBodyTextarea.getAttribute('placeholder') || 'Write your body text here...';

  const base = getBaseFontSize();
  if (initialText) {
    editor.textContent = initialText;
    editor.style.fontSize = `${base}px`;
  } else {
    editor.innerHTML = `<span data-body-run="true" style="font-size:${base}px;"><br></span>`;
  }

  docBodyTextarea.replaceWith(editor);
  docBodyTextarea = editor;
}

upgradeBodyEditorToWordLike();

function isNodeInsideBodyEditor(node) {
  if (!node || !docBodyTextarea) return false;
  return docBodyTextarea === node || docBodyTextarea.contains(node);
}

function saveCurrentBodySelection() {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (isNodeInsideBodyEditor(range.startContainer) && isNodeInsideBodyEditor(range.endContainer)) {
    savedBodyRange = range.cloneRange();
  }
}

function getActiveBodySelectionRange() {
  const sel = window.getSelection();
  if (sel && sel.rangeCount > 0) {
    const r = sel.getRangeAt(0);
    if (isNodeInsideBodyEditor(r.startContainer) && isNodeInsideBodyEditor(r.endContainer)) {
      savedBodyRange = r.cloneRange();
      return r;
    }
  }
  if (
    savedBodyRange &&
    isNodeInsideBodyEditor(savedBodyRange.startContainer) &&
    isNodeInsideBodyEditor(savedBodyRange.endContainer)
  ) {
    return savedBodyRange;
  }
  return null;
}

function wrapRangeWithFontSize(range, pxSize) {
  if (!range || range.collapsed || !docBodyTextarea) return false;

  const span = document.createElement('span');
  span.dataset.fontSizePt = String(pxSize);
  span.style.fontSize = `${pxSize}px`;

  try {
    range.surroundContents(span);
  } catch {
    const extracted = range.extractContents();
    extracted.querySelectorAll?.('[data-font-size-pt], span, font').forEach((el) => {
      if (el.style) el.style.fontSize = '';
      el.removeAttribute?.('data-font-size-pt');
      el.removeAttribute?.('size');
    });
    span.appendChild(extracted);
    range.insertNode(span);
  }

  normalizeBodySpans();

  const sel = window.getSelection();
  if (sel) {
    const newRange = document.createRange();
    newRange.selectNodeContents(span);
    sel.removeAllRanges();
    sel.addRange(newRange);
    savedBodyRange = newRange.cloneRange();
  }

  return true;
}

function normalizeBodySpans() {
  if (!docBodyTextarea) return;
  const spans = Array.from(docBodyTextarea.querySelectorAll('span[data-font-size-pt]'));
  for (const sp of spans) {
    const prev = sp.previousSibling;
    if (
      prev &&
      prev.nodeType === Node.ELEMENT_NODE &&
      prev.tagName === 'SPAN' &&
      prev.dataset.fontSizePt === sp.dataset.fontSizePt
    ) {
      while (sp.firstChild) {
        prev.appendChild(sp.firstChild);
      }
      sp.remove();
    }
  }
}

function applyFontSizeToWholeBody(pxSize) {
  if (!docBodyTextarea) return;
  const textContent = docBodyTextarea.innerText || docBodyTextarea.textContent || '';
  if (!textContent.trim()) {
    docBodyTextarea.style.fontSize = `${pxSize}px`;
    return;
  }

  const allRange = document.createRange();
  allRange.selectNodeContents(docBodyTextarea);
  const extracted = allRange.extractContents();
  extracted.querySelectorAll?.('[data-font-size-pt], span, font').forEach((el) => {
    if (el.style) el.style.fontSize = '';
    el.removeAttribute?.('data-font-size-pt');
    el.removeAttribute?.('size');
  });

  const wrapper = document.createElement('span');
  wrapper.dataset.fontSizePt = String(pxSize);
  wrapper.style.fontSize = `${pxSize}px`;
  wrapper.appendChild(extracted);

  docBodyTextarea.innerHTML = '';
  docBodyTextarea.appendChild(wrapper);
}

function extractBodyCharItems() {
  const base = getBaseFontSize();
  const items = [];
  if (!docBodyTextarea) return items;

  function walk(node, inheritedSize) {
    if (node.nodeType === Node.TEXT_NODE) {
      const txt = node.nodeValue || '';
      for (let i = 0; i < txt.length; i++) {
        items.push({ ch: txt[i], size: inheritedSize });
      }
      return;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const tag = node.tagName;
    if (tag === 'BR') {
      items.push({ ch: '\n', size: inheritedSize });
      return;
    }

    let nextSize = inheritedSize;
    if (node.dataset && node.dataset.fontSizePt) {
      nextSize = clampFontSize(node.dataset.fontSizePt);
    } else if (node.style && node.style.fontSize) {
      const parsed = parseFloat(node.style.fontSize);
      if (Number.isFinite(parsed) && parsed > 0) {
        nextSize = clampFontSize(parsed);
      }
    }

    const isBlock =
      tag === 'DIV' ||
      tag === 'P' ||
      tag === 'LI' ||
      tag === 'BLOCKQUOTE' ||
      /^H[1-6]$/.test(tag);

    if (isBlock && items.length > 0 && items[items.length - 1].ch !== '\n') {
      items.push({ ch: '\n', size: nextSize });
    }

    for (const child of Array.from(node.childNodes)) {
      walk(child, nextSize);
    }

    if (isBlock && items.length > 0 && items[items.length - 1].ch !== '\n') {
      items.push({ ch: '\n', size: nextSize });
    }
  }

  for (const child of Array.from(docBodyTextarea.childNodes)) {
    walk(child, base);
  }

  return items;
}

function getBodyPlainText(charItems = null) {
  const list = charItems || extractBodyCharItems();
  return list.map((it) => it.ch).join('');
}

function refreshIcons() {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

refreshIcons();

function makeId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function cloneQuad(q) {
  return q.map((p) => ({ x: p.x, y: p.y }));
}

function defaultInsetQuad() {
  return [
    { x: 0.08, y: 0.08 },
    { x: 0.92, y: 0.08 },
    { x: 0.92, y: 0.92 },
    { x: 0.08, y: 0.92 }
  ];
}

function fullImageQuad() {
  return [
    { x: 0.0, y: 0.0 },
    { x: 1.0, y: 0.0 },
    { x: 1.0, y: 1.0 },
    { x: 0.0, y: 1.0 }
  ];
}

function showAlert(message, type = 'error') {
  statusAlert.classList.remove(
    'hidden',
    'bg-red-950/80',
    'text-red-200',
    'border-red-500/40',
    'bg-emerald-950/80',
    'text-emerald-200',
    'border-emerald-500/40'
  );
  statusAlert.classList.add('border');
  if (type === 'error') {
    statusAlert.classList.add('bg-red-950/80', 'text-red-200', 'border-red-500/40');
  } else {
    statusAlert.classList.add('bg-emerald-950/80', 'text-emerald-200', 'border-emerald-500/40');
  }
  statusAlert.textContent = message;
}

function hideAlert() {
  statusAlert.classList.add('hidden');
}

function escapeHtml(str) {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function triggerPhoneCamera() {
  hideAlert();
  if (activeMode !== 'scan') setMode('scan');
  stopCameraStream();

  if (nativeCameraInput) {
    nativeCameraInput.value = '';
    nativeCameraInput.click();
  } else {
    startCameraStream(cameraFacing);
  }
}

// Upload Choice Menu (Camera vs Storage)
uploadChoiceTriggerBtn?.addEventListener('click', (e) => {
  e.preventDefault();
  e.stopPropagation();
  uploadSourceMenu?.classList.toggle('hidden');
});

choiceTakePicBtn?.addEventListener('click', (e) => {
  e.preventDefault();
  e.stopPropagation();
  uploadSourceMenu?.classList.add('hidden');
  if (!isBusy) triggerPhoneCamera();
});

choiceFromStorageBtn?.addEventListener('click', (e) => {
  e.preventDefault();
  e.stopPropagation();
  uploadSourceMenu?.classList.add('hidden');
  if (!isBusy) {
    stopCameraStream();
    scanFileInput.value = '';
    scanFileInput.click();
  }
});

document.addEventListener('click', (e) => {
  if (uploadSourceMenu && !uploadSourceMenu.classList.contains('hidden')) {
    const inside = uploadSourceMenu.contains(e.target) || uploadChoiceTriggerBtn?.contains(e.target);
    if (!inside) uploadSourceMenu.classList.add('hidden');
  }
});

// Live Camera Stream Controls (Fallback if native camera input isn't used)
function stopCameraStream() {
  if (cameraStream) {
    cameraStream.getTracks().forEach((t) => t.stop());
    cameraStream = null;
  }
  if (cameraVideoEl) cameraVideoEl.srcObject = null;
  cameraViewBox?.classList.add('hidden');
}

async function startCameraStream(facing = cameraFacing) {
  hideAlert();
  if (activeMode !== 'scan') setMode('scan');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showAlert('Camera API is not supported in this browser. Choose "Upload from Storage" instead.');
    return;
  }

  stopCameraStream();
  cameraFacing = facing;

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: facing } },
      audio: false
    });
    cameraStream = stream;
    cameraVideoEl.srcObject = stream;
    cameraViewBox.classList.remove('hidden');
    cropEditorBox.classList.add('hidden');
    editingScanId = null;
    await cameraVideoEl.play().catch(() => {});
    refreshIcons();
  } catch (err) {
    console.error(err);
    showAlert('Could not access camera. Please allow camera permission or upload from storage.');
  }
}

openCameraBtn?.addEventListener('click', (e) => {
  e.preventDefault();
  if (!isBusy) triggerPhoneCamera();
});

nativeCameraInput?.addEventListener('change', (e) => {
  const files = e.target.files ? Array.from(e.target.files) : [];
  e.target.value = '';
  if (files.length) handleScanFiles(files);
});

switchCameraBtn?.addEventListener('click', (e) => {
  e.preventDefault();
  if (!isBusy) startCameraStream(cameraFacing === 'environment' ? 'user' : 'environment');
});

closeCameraBtn?.addEventListener('click', (e) => {
  e.preventDefault();
  stopCameraStream();
});

snapPhotoBtn?.addEventListener('click', async (e) => {
  e.preventDefault();
  if (!cameraStream || isBusy) return;

  const vw = cameraVideoEl.videoWidth || 1280;
  const vh = cameraVideoEl.videoHeight || 720;
  if (!vw || !vh) {
    showAlert('Camera frame is still loading. Try again in a moment.');
    return;
  }

  const canvas = document.createElement('canvas');
  canvas.width = vw;
  canvas.height = vh;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(cameraVideoEl, 0, 0, vw, vh);

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.94));
  if (!blob) return;

  const pageNum = scanPages.length + 1;
  const url = URL.createObjectURL(blob);
  const entry = {
    id: makeId(),
    name: `Camera_Page_${pageNum}.jpg`,
    url,
    width: vw,
    height: vh,
    rotation: 0,
    quad: defaultInsetQuad()
  };

  if (activeMode !== 'scan') setMode('scan');
  scanPages.push(entry);
  stopCameraStream();
  renderScanGrid();
  await openCropEditor(entry.id);
});

// Mode Toggle
function setMode(mode) {
  activeMode = mode;
  hideAlert();
  if (mode === 'text') {
    stopCameraStream();
    uploadSourceMenu?.classList.add('hidden');
    modeTextBtn.className = 'px-3.5 sm:px-4 py-2 rounded-full bg-pdfred text-textmain text-xs sm:text-sm font-semibold transition flex items-center gap-1.5 sm:gap-2';
    modeScanBtn.className = 'px-3.5 sm:px-4 py-2 rounded-full text-zinc-300 hover:text-textmain hover:bg-white/10 text-xs sm:text-sm font-semibold transition flex items-center gap-1.5 sm:gap-2';
    textModePanel.classList.remove('hidden');
    scanModePanel.classList.add('hidden');
    textFontSizeBox.classList.remove('hidden');
    ensureDefaultA4PageSize();
    if (marginSelect.value === '0') marginSelect.value = '54';
  } else {
    modeScanBtn.className = 'px-3.5 sm:px-4 py-2 rounded-full bg-pdfred text-textmain text-xs sm:text-sm font-semibold transition flex items-center gap-1.5 sm:gap-2';
    modeTextBtn.className = 'px-3.5 sm:px-4 py-2 rounded-full text-zinc-300 hover:text-textmain hover:bg-white/10 text-xs sm:text-sm font-semibold transition flex items-center gap-1.5 sm:gap-2';
    scanModePanel.classList.remove('hidden');
    textModePanel.classList.add('hidden');
    textFontSizeBox.classList.add('hidden');
    // Keep A4 default selected in Scan mode as well
    ensureDefaultA4PageSize();
    if (editingScanId) {
      requestAnimationFrame(() => renderCropOverlay());
    }
  }
  syncPageSizeUi();
  refreshIcons();
}

modeTextBtn.addEventListener('click', () => setMode('text'));
modeScanBtn.addEventListener('click', () => setMode('scan'));

function syncPageSizeUi() {
  orientationBox.classList.toggle('hidden', pageSizeSelect.value === 'FIT');
}

pageSizeSelect.addEventListener('change', syncPageSizeUi);

// Text Mode Controls
function updateStats() {
  const bodyStr = getBodyPlainText();
  const combined = `${docTitleInput?.value || ''} ${bodyStr}`.trim();
  const words = combined ? combined.split(/\s+/).length : 0;
  const chars = bodyStr.length;
  docStatsLabel.textContent = `${words} ${words === 1 ? 'word' : 'words'} • ${chars} characters`;
}

docTitleInput?.addEventListener('input', () => {
  docTitleInput.style.fontSize = `${FIXED_TITLE_FONT_SIZE}px`;
  updateStats();
});

docBodyTextarea?.addEventListener('input', () => {
  saveCurrentBodySelection();
  updateStats();
});

docBodyTextarea?.addEventListener('mouseup', saveCurrentBodySelection);
docBodyTextarea?.addEventListener('keyup', saveCurrentBodySelection);
document.addEventListener('selectionchange', saveCurrentBodySelection);

fontSizeInput?.addEventListener('input', () => {
  const newSize = getBaseFontSize();
  fontSizeVal.textContent = `${newSize} pt`;

  if (docTitleInput) {
    docTitleInput.style.fontSize = `${FIXED_TITLE_FONT_SIZE}px`;
  }

  const activeRange = getActiveBodySelectionRange();
  if (activeRange && !activeRange.collapsed) {
    wrapRangeWithFontSize(activeRange, newSize);
  } else {
    applyFontSizeToWholeBody(newSize);
  }

  updateStats();
});

insertBulletBtn?.addEventListener('click', () => {
  if (!docBodyTextarea) return;
  docBodyTextarea.focus();

  const sel = window.getSelection();
  let range = getActiveBodySelectionRange();
  if (!range) {
    range = document.createRange();
    range.selectNodeContents(docBodyTextarea);
    range.collapse(false);
  }

  const beforeRange = document.createRange();
  beforeRange.setStart(docBodyTextarea, 0);
  beforeRange.setEnd(range.startContainer, range.startOffset);
  const textBefore = beforeRange.toString();
  const needsNewline = textBefore.length > 0 && !textBefore.endsWith('\n');
  const snippet = `${needsNewline ? '\n' : ''}- `;

  const bulletSpan = document.createElement('span');
  bulletSpan.dataset.fontSizePt = String(getBaseFontSize());
  bulletSpan.style.fontSize = `${getBaseFontSize()}px`;
  bulletSpan.textContent = snippet;

  range.deleteContents();
  range.insertNode(bulletSpan);

  const afterRange = document.createRange();
  afterRange.setStartAfter(bulletSpan);
  afterRange.collapse(true);
  if (sel) {
    sel.removeAllRanges();
    sel.addRange(afterRange);
  }
  savedBodyRange = afterRange.cloneRange();
  updateStats();
});

clearEditorBtn?.addEventListener('click', () => {
  if (isBusy) return;
  if (docTitleInput) {
    docTitleInput.value = '';
    docTitleInput.style.fontSize = `${FIXED_TITLE_FONT_SIZE}px`;
  }
  if (docBodyTextarea) {
    const base = getBaseFontSize();
    docBodyTextarea.innerHTML = `<span data-font-size-pt="${base}" style="font-size:${base}px;"><br></span>`;
  }
  savedBodyRange = null;
  hideAlert();
  updateStats();
});

// Orientation Controls
function setOrientation(mode) {
  orientation = mode;
  if (mode === 'portrait') {
    orientPortraitBtn.className = 'py-2.5 px-3 rounded-lg border border-pdfred bg-pdfred text-textmain text-xs font-semibold transition';
    orientLandscapeBtn.className = 'py-2.5 px-3 rounded-lg border border-white/15 bg-bgmain/80 hover:border-pdfred text-zinc-200 text-xs font-semibold transition';
  } else {
    orientLandscapeBtn.className = 'py-2.5 px-3 rounded-lg border border-pdfred bg-pdfred text-textmain text-xs font-semibold transition';
    orientPortraitBtn.className = 'py-2.5 px-3 rounded-lg border border-white/15 bg-bgmain/80 hover:border-pdfred text-zinc-200 text-xs font-semibold transition';
  }
}

orientPortraitBtn.addEventListener('click', () => setOrientation('portrait'));
orientLandscapeBtn.addEventListener('click', () => setOrientation('landscape'));

// Document Filter Buttons
function syncFilterButtons() {
  scanFilterBtns.forEach((btn) => {
    const isActive = btn.dataset.scanFilter === scanFilter;
    btn.className = isActive
      ? 'scan-filter-btn px-3 py-1.5 rounded-lg bg-pdfred text-textmain text-xs font-semibold transition'
      : 'scan-filter-btn px-3 py-1.5 rounded-lg bg-cardbg border border-borderline text-zinc-200 hover:border-pdfred text-xs font-semibold transition';
  });
  renderScanGrid();
}

scanFilterBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    scanFilter = btn.dataset.scanFilter;
    syncFilterButtons();
  });
});

function getCssFilterForScan() {
  if (scanFilter === 'magic') return 'grayscale(100%) contrast(150%) brightness(108%)';
  if (scanFilter === 'contrast') return 'contrast(130%) saturate(108%)';
  return 'none';
}

// Camera Document Image Upload & Clear All
addScanImagesBtn?.addEventListener('click', (e) => {
  e.preventDefault();
  if (!isBusy) {
    stopCameraStream();
    scanFileInput.value = '';
    scanFileInput.click();
  }
});

scanFileInput.addEventListener('change', (e) => {
  const files = e.target.files ? Array.from(e.target.files) : [];
  e.target.value = '';
  if (files.length) handleScanFiles(files);
});

function clearAllScans() {
  stopCameraStream();
  for (const item of scanPages) {
    if (item.url) URL.revokeObjectURL(item.url);
  }
  scanPages = [];
  editingScanId = null;
  activeDragHandle = null;
  dragStartNorm = null;
  dragStartQuad = null;
  scanFileInput.value = '';
  if (nativeCameraInput) nativeCameraInput.value = '';
  cropEditorBox.classList.add('hidden');
  cropSvgOverlay.innerHTML = '';
  cropHandlesLayer.innerHTML = '';
  renderScanGrid();
  hideAlert();
}

clearScanImagesBtn.addEventListener('click', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (!isBusy) {
    clearAllScans();
  }
});

function loadDims(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 800, height: img.naturalHeight || 1000 });
    img.onerror = reject;
    img.src = url;
  });
}

async function handleScanFiles(files) {
  if (isBusy) return;
  hideAlert();

  const valid = files.filter((f) => {
    if (!f) return false;
    const lower = f.name.toLowerCase();
    return (
      ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'].includes(f.type) ||
      f.type.startsWith('image/') ||
      lower.endsWith('.jpg') ||
      lower.endsWith('.jpeg') ||
      lower.endsWith('.png') ||
      lower.endsWith('.webp') ||
      lower.endsWith('.heic') ||
      lower.endsWith('.heif')
    );
  });

  if (!valid.length) {
    showAlert('Please choose JPG, PNG, or WebP images for Camera Document Scan.');
    return;
  }

  if (activeMode !== 'scan') {
    setMode('scan');
  }

  isBusy = true;
  let firstNewItem = null;
  try {
    for (const file of valid) {
      const url = URL.createObjectURL(file);
      const dims = await loadDims(url);
      const entry = {
        id: makeId(),
        name: file.name || `Scan_Page_${scanPages.length + 1}.jpg`,
        url,
        width: dims.width,
        height: dims.height,
        rotation: 0,
        quad: defaultInsetQuad()
      };
      if (!firstNewItem) firstNewItem = entry;
      scanPages.push(entry);
    }

    renderScanGrid();
    if (firstNewItem) {
      await openCropEditor(firstNewItem.id);
    }
  } catch (err) {
    console.error(err);
    showAlert('Could not load one of the selected images.');
  } finally {
    isBusy = false;
  }
}

// Advanced Free-Edit 4-Corner + 4-Edge + Pan Cropping
function getDisplayedImageRect() {
  const stageRect = cropStage.getBoundingClientRect();
  const stageW = Math.max(1, stageRect.width);
  const stageH = Math.max(1, stageRect.height);
  const natW = cropStageImg.naturalWidth || 1000;
  const natH = cropStageImg.naturalHeight || 1000;
  const imgRatio = natW / Math.max(1, natH);
  const stageRatio = stageW / stageH;

  let dispW;
  let dispH;
  if (imgRatio > stageRatio) {
    dispW = stageW;
    dispH = dispW / imgRatio;
  } else {
    dispH = stageH;
    dispW = dispH * imgRatio;
  }

  const left = (stageW - dispW) / 2;
  const top = (stageH - dispH) / 2;
  return { left, top, width: dispW, height: dispH };
}

async function openCropEditor(scanId) {
  const item = scanPages.find((p) => p.id === scanId);
  if (!item) return;
  if (activeMode !== 'scan') setMode('scan');
  editingScanId = scanId;
  cropEditorTitle.textContent = `${item.name} — Drag any corner independently, pull edges, or drag inside to move`;
  cropEditorBox.classList.remove('hidden');

  await new Promise((resolve) => {
    if (cropStageImg.src === item.url && cropStageImg.complete && cropStageImg.naturalWidth > 0) {
      resolve();
    } else {
      cropStageImg.onload = () => resolve();
      cropStageImg.onerror = () => resolve();
      cropStageImg.src = item.url;
    }
  });

  requestAnimationFrame(() => {
    renderCropOverlay();
    cropEditorBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
}

squareCropBtn.addEventListener('click', (e) => {
  e.preventDefault();
  const item = scanPages.find((p) => p.id === editingScanId);
  if (!item) return;
  const minX = Math.max(0, Math.min(item.quad[0].x, item.quad[3].x));
  const maxX = Math.min(1, Math.max(item.quad[1].x, item.quad[2].x));
  const minY = Math.max(0, Math.min(item.quad[0].y, item.quad[1].y));
  const maxY = Math.min(1, Math.max(item.quad[2].y, item.quad[3].y));
  item.quad = [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY }
  ];
  renderCropOverlay();
});

resetCropQuadBtn.addEventListener('click', (e) => {
  e.preventDefault();
  const item = scanPages.find((p) => p.id === editingScanId);
  if (!item) return;
  item.quad = fullImageQuad();
  renderCropOverlay();
});

closeCropEditorBtn.addEventListener('click', (e) => {
  e.preventDefault();
  editingScanId = null;
  activeDragHandle = null;
  dragStartNorm = null;
  dragStartQuad = null;
  cropEditorBox.classList.add('hidden');
  renderScanGrid();
});

cropAndNextCameraBtn.addEventListener('click', (e) => {
  e.preventDefault();
  editingScanId = null;
  activeDragHandle = null;
  dragStartNorm = null;
  dragStartQuad = null;
  cropEditorBox.classList.add('hidden');
  renderScanGrid();
  triggerPhoneCamera();
});

function clamp01(val) {
  return Math.max(0, Math.min(1, val));
}

function clientToNorm(clientX, clientY) {
  const rect = getDisplayedImageRect();
  const stageRect = cropStage.getBoundingClientRect();
  const relX = clientX - stageRect.left;
  const relY = clientY - stageRect.top;
  return {
    nx: clamp01((relX - rect.left) / Math.max(1, rect.width)),
    ny: clamp01((relY - rect.top) / Math.max(1, rect.height))
  };
}

function updateQuadFromClientPoint(item, clientX, clientY) {
  if (!activeDragHandle || !item) return;
  const { nx, ny } = clientToNorm(clientX, clientY);
  const q = item.quad;

  if (activeDragHandle === 'move' && dragStartNorm && dragStartQuad) {
    const dx = nx - dragStartNorm.nx;
    const dy = ny - dragStartNorm.ny;
    const minX = Math.min(...dragStartQuad.map((p) => p.x));
    const maxX = Math.max(...dragStartQuad.map((p) => p.x));
    const minY = Math.min(...dragStartQuad.map((p) => p.y));
    const maxY = Math.max(...dragStartQuad.map((p) => p.y));
    const clampedDx = Math.max(-minX, Math.min(1 - maxX, dx));
    const clampedDy = Math.max(-minY, Math.min(1 - maxY, dy));
    item.quad = dragStartQuad.map((p) => ({
      x: clamp01(p.x + clampedDx),
      y: clamp01(p.y + clampedDy)
    }));
    return;
  }

  if (activeDragHandle === 'tl') {
    q[0] = { x: nx, y: ny };
  } else if (activeDragHandle === 'tr') {
    q[1] = { x: nx, y: ny };
  } else if (activeDragHandle === 'br') {
    q[2] = { x: nx, y: ny };
  } else if (activeDragHandle === 'bl') {
    q[3] = { x: nx, y: ny };
  } else if (activeDragHandle === 'top') {
    const dy = ny - (q[0].y + q[1].y) / 2;
    q[0].y = clamp01(q[0].y + dy);
    q[1].y = clamp01(q[1].y + dy);
  } else if (activeDragHandle === 'bottom') {
    const dy = ny - (q[2].y + q[3].y) / 2;
    q[2].y = clamp01(q[2].y + dy);
    q[3].y = clamp01(q[3].y + dy);
  } else if (activeDragHandle === 'left') {
    const dx = nx - (q[0].x + q[3].x) / 2;
    q[0].x = clamp01(q[0].x + dx);
    q[3].x = clamp01(q[3].x + dx);
  } else if (activeDragHandle === 'right') {
    const dx = nx - (q[1].x + q[2].x) / 2;
    q[1].x = clamp01(q[1].x + dx);
    q[2].x = clamp01(q[2].x + dx);
  }
}

function renderCropOverlay() {
  const item = scanPages.find((p) => p.id === editingScanId);
  if (!item) return;

  const rect = getDisplayedImageRect();
  const stageRect = cropStage.getBoundingClientRect();
  const stageW = Math.max(1, stageRect.width);
  const stageH = Math.max(1, stageRect.height);

  cropSvgOverlay.setAttribute('viewBox', `0 0 ${stageW} ${stageH}`);

  const pts = item.quad.map((pt) => ({
    px: rect.left + pt.x * rect.width,
    py: rect.top + pt.y * rect.height
  }));

  const [tl, tr, br, bl] = pts;
  const polyPoints = `${tl.px},${tl.py} ${tr.px},${tr.py} ${br.px},${br.py} ${bl.px},${bl.py}`;
  const outerPath = `M 0 0 H ${stageW} V ${stageH} H 0 Z M ${tl.px} ${tl.py} L ${bl.px} ${bl.py} L ${br.px} ${br.py} L ${tr.px} ${tr.py} Z`;

  const topMid = { x: (tl.px + tr.px) / 2, y: (tl.py + tr.py) / 2 };
  const botMid = { x: (bl.px + br.px) / 2, y: (bl.py + br.py) / 2 };
  const leftMid = { x: (tl.px + bl.px) / 2, y: (tl.py + bl.py) / 2 };
  const rightMid = { x: (tr.px + br.px) / 2, y: (tr.py + br.py) / 2 };

  cropSvgOverlay.innerHTML = `
    <path d="${outerPath}" fill="rgba(13, 13, 15, 0.72)" fill-rule="evenodd"></path>
    <polygon points="${polyPoints}" fill="rgba(229, 37, 42, 0.1)" stroke="#E5252A" stroke-width="2.5"></polygon>
    <line x1="${topMid.x}" y1="${topMid.y}" x2="${botMid.x}" y2="${botMid.y}" stroke="rgba(244,244,245,0.3)" stroke-width="1" stroke-dasharray="4 4"></line>
    <line x1="${leftMid.x}" y1="${leftMid.y}" x2="${rightMid.x}" y2="${rightMid.y}" stroke="rgba(244,244,245,0.3)" stroke-width="1" stroke-dasharray="4 4"></line>
  `;

  const edgeHandles = [
    { key: 'top', px: topMid.x, py: topMid.y, cursor: 'ns-resize' },
    { key: 'bottom', px: botMid.x, py: botMid.y, cursor: 'ns-resize' },
    { key: 'left', px: leftMid.x, py: leftMid.y, cursor: 'ew-resize' },
    { key: 'right', px: rightMid.x, py: rightMid.y, cursor: 'ew-resize' }
  ];

  const cornerHandles = [
    { key: 'tl', px: tl.px, py: tl.py },
    { key: 'tr', px: tr.px, py: tr.py },
    { key: 'br', px: br.px, py: br.py },
    { key: 'bl', px: bl.px, py: bl.py }
  ];

  const centerX = (tl.px + tr.px + br.px + bl.px) / 4;
  const centerY = (tl.py + tr.py + br.py + bl.py) / 4;

  cropHandlesLayer.innerHTML = `
    <div
      data-handle="move"
      style="left:${centerX}px; top:${centerY}px; cursor:move;"
      class="crop-handle absolute -translate-x-1/2 -translate-y-1/2 px-2.5 py-1 rounded-full bg-zinc-900/90 border border-white/60 text-[10px] font-bold text-textmain shadow z-10"
      title="Drag to move crop area"
    >
      Move
    </div>
    ${edgeHandles
      .map(
        (h) => `
      <div
        data-handle="${h.key}"
        style="left:${h.px}px; top:${h.py}px; cursor:${h.cursor};"
        class="crop-handle absolute -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-zinc-950 border-2 border-pdfred shadow z-20"
        title="Drag edge"
      ></div>
    `
      )
      .join('')}
    ${cornerHandles
      .map(
        (h) => `
      <div
        data-handle="${h.key}"
        style="left:${h.px}px; top:${h.py}px; cursor:grab;"
        class="crop-handle absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-pdfred border-[3px] border-white shadow-lg z-30"
        title="Drag corner freely"
      ></div>
    `
      )
      .join('')}
  `;

  cropHandlesLayer.querySelectorAll('.crop-handle').forEach((el) => {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      activeDragHandle = el.dataset.handle;
      dragStartNorm = clientToNorm(e.clientX, e.clientY);
      dragStartQuad = cloneQuad(item.quad);
    });
  });
}

window.addEventListener('pointermove', (e) => {
  if (!activeDragHandle || !editingScanId) return;
  const item = scanPages.find((p) => p.id === editingScanId);
  if (!item) return;
  updateQuadFromClientPoint(item, e.clientX, e.clientY);
  renderCropOverlay();
});

window.addEventListener('pointerup', () => {
  activeDragHandle = null;
  dragStartNorm = null;
  dragStartQuad = null;
});

window.addEventListener('resize', () => {
  if (editingScanId && !cropEditorBox.classList.contains('hidden')) {
    renderCropOverlay();
  }
});

// Scan Grid Management
function moveScan(idx, delta) {
  const target = idx + delta;
  if (target < 0 || target >= scanPages.length) return;
  const temp = scanPages[idx];
  scanPages[idx] = scanPages[target];
  scanPages[target] = temp;
  renderScanGrid();
}

function rotateScan(idx) {
  if (!scanPages[idx]) return;
  scanPages[idx].rotation = (scanPages[idx].rotation + 90) % 360;
  renderScanGrid();
}

function removeScan(id) {
  const item = scanPages.find((p) => p.id === id);
  if (item?.url) URL.revokeObjectURL(item.url);
  scanPages = scanPages.filter((p) => p.id !== id);
  if (editingScanId === id) {
    editingScanId = null;
    activeDragHandle = null;
    dragStartNorm = null;
    dragStartQuad = null;
    cropEditorBox.classList.add('hidden');
  }
  renderScanGrid();
}

function renderScanGrid() {
  scanCountLabel.textContent = `${scanPages.length} ${scanPages.length === 1 ? 'page' : 'pages'}`;

  const cssFilter = getCssFilterForScan();

  scanPagesGrid.innerHTML = scanPages
    .map(
      (item, idx) => `
      <div class="bg-cardbg/90 border border-white/15 rounded-2xl p-2.5 sm:p-3 flex flex-col justify-between gap-2.5">
        <div class="relative bg-bgmain rounded-xl border border-white/10 h-36 sm:h-44 flex items-center justify-center overflow-hidden p-2">
          <span class="absolute top-2 left-2 z-10 px-2 py-0.5 rounded-md bg-zinc-900/90 border border-white/15 text-textmain text-[10px] font-mono font-bold">
            Page ${idx + 1}
          </span>
          <img
            src="${item.url}"
            alt="${escapeHtml(item.name)}"
            style="transform: rotate(${item.rotation}deg); filter: ${cssFilter};"
            class="max-h-full max-w-full object-contain transition-transform duration-200"
          />
        </div>
        <div class="space-y-2">
          <p class="text-xs font-semibold text-textmain truncate">${escapeHtml(item.name)}</p>
          <div class="flex items-center justify-between gap-1">
            <div class="flex items-center gap-1 flex-wrap">
              <button type="button" data-scan-crop="${item.id}" class="scan-crop-btn px-2 py-1 rounded-lg bg-pdfred/20 border border-pdfred/40 text-textmain hover:bg-pdfred text-[11px] font-semibold transition" title="Free edit corners & edges">
                Free Crop
              </button>
              <button type="button" data-scan-left="${idx}" ${idx === 0 ? 'disabled' : ''} class="scan-left-btn p-1.5 rounded-lg bg-bgmain border border-white/15 text-zinc-200 hover:border-pdfred disabled:opacity-30" title="Move earlier">
                <i data-lucide="chevron-left" class="w-3.5 h-3.5"></i>
              </button>
              <button type="button" data-scan-right="${idx}" ${idx === scanPages.length - 1 ? 'disabled' : ''} class="scan-right-btn p-1.5 rounded-lg bg-bgmain border border-white/15 text-zinc-200 hover:border-pdfred disabled:opacity-30" title="Move later">
                <i data-lucide="chevron-right" class="w-3.5 h-3.5"></i>
              </button>
              <button type="button" data-scan-rot="${idx}" class="scan-rot-btn p-1.5 rounded-lg bg-bgmain border border-white/15 text-zinc-200 hover:border-pdfred" title="Rotate 90°">
                <i data-lucide="rotate-cw" class="w-3.5 h-3.5"></i>
              </button>
            </div>
            <button type="button" data-scan-del="${item.id}" class="scan-del-btn p-1.5 rounded-lg bg-bgmain border border-white/15 text-zinc-300 hover:text-pdfred" title="Remove">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </div>
      </div>
    `
    )
    .join('');

  scanPagesGrid.querySelectorAll('.scan-crop-btn').forEach((b) => {
    b.addEventListener('click', () => openCropEditor(b.dataset.scanCrop));
  });
  scanPagesGrid.querySelectorAll('.scan-left-btn').forEach((b) => {
    b.addEventListener('click', () => moveScan(Number(b.dataset.scanLeft), -1));
  });
  scanPagesGrid.querySelectorAll('.scan-right-btn').forEach((b) => {
    b.addEventListener('click', () => moveScan(Number(b.dataset.scanRight), 1));
  });
  scanPagesGrid.querySelectorAll('.scan-rot-btn').forEach((b) => {
    b.addEventListener('click', () => rotateScan(Number(b.dataset.scanRot)));
  });
  scanPagesGrid.querySelectorAll('.scan-del-btn').forEach((b) => {
    b.addEventListener('click', () => removeScan(b.dataset.scanDel));
  });

  refreshIcons();
}

// Homography solver mapping unit square [0..1] -> source quad [tl, tr, br, bl]
function computeHomography(srcPts, dstPts) {
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const sx = srcPts[i].x;
    const sy = srcPts[i].y;
    const dx = dstPts[i].x;
    const dy = dstPts[i].y;
    A.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
    b.push(dx);
    A.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
    b.push(dy);
  }

  const n = 8;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(A[row][col]) > Math.abs(A[pivot][col])) pivot = row;
    }
    [A[col], A[pivot]] = [A[pivot], A[col]];
    [b[col], b[pivot]] = [b[pivot], b[col]];

    const div = A[col][col] || 1e-12;
    for (let j = col; j < n; j++) A[col][j] /= div;
    b[col] /= div;

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = A[r][col];
      for (let j = col; j < n; j++) A[r][j] -= factor * A[col][j];
      b[r] -= factor * b[col];
    }
  }

  return [b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], 1];
}

function applyHomography(H, x, y) {
  const w = H[6] * x + H[7] * y + H[8] || 1e-12;
  return {
    x: (H[0] * x + H[1] * y + H[2]) / w,
    y: (H[3] * x + H[4] * y + H[5]) / w
  };
}

// Perspective-warp 4-corner free crop + scan filter + rotation into JPEG bytes
async function renderProcessedScanJpegBytes(item, filterMode) {
  const img = new Image();
  img.src = item.url;
  await new Promise((res, rej) => {
    img.onload = res;
    img.onerror = rej;
  });

  const srcW = img.naturalWidth || 800;
  const srcH = img.naturalHeight || 1000;

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = srcW;
  srcCanvas.height = srcH;
  const srcCtx = srcCanvas.getContext('2d');
  srcCtx.drawImage(img, 0, 0, srcW, srcH);
  const srcData = srcCtx.getImageData(0, 0, srcW, srcH).data;

  const [tl, tr, br, bl] = item.quad || fullImageQuad();
  const qPts = [
    { x: tl.x * srcW, y: tl.y * srcH },
    { x: tr.x * srcW, y: tr.y * srcH },
    { x: br.x * srcW, y: br.y * srcH },
    { x: bl.x * srcW, y: bl.y * srcH }
  ];

  const topLen = Math.hypot(qPts[1].x - qPts[0].x, qPts[1].y - qPts[0].y);
  const botLen = Math.hypot(qPts[2].x - qPts[3].x, qPts[2].y - qPts[3].y);
  const leftLen = Math.hypot(qPts[3].x - qPts[0].x, qPts[3].y - qPts[0].y);
  const rightLen = Math.hypot(qPts[2].x - qPts[1].x, qPts[2].y - qPts[1].y);

  let outW = Math.max(150, Math.round(Math.max(topLen, botLen)));
  let outH = Math.max(150, Math.round(Math.max(leftLen, rightLen)));

  const maxDim = 1800;
  const downScale = Math.min(1, maxDim / Math.max(outW, outH));
  outW = Math.max(120, Math.round(outW * downScale));
  outH = Math.max(120, Math.round(outH * downScale));

  const dstQuad = [
    { x: 0, y: 0 },
    { x: outW, y: 0 },
    { x: outW, y: outH },
    { x: 0, y: outH }
  ];

  const H = computeHomography(dstQuad, qPts);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d');
  const outImg = outCtx.createImageData(outW, outH);
  const outData = outImg.data;

  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const sp = applyHomography(H, x, y);
      const sx = Math.max(0, Math.min(srcW - 1, Math.round(sp.x)));
      const sy = Math.max(0, Math.min(srcH - 1, Math.round(sp.y)));
      const sIdx = (sy * srcW + sx) * 4;
      const dIdx = (y * outW + x) * 4;

      let r = srcData[sIdx];
      let g = srcData[sIdx + 1];
      let b = srcData[sIdx + 2];

      if (filterMode === 'magic') {
        const gray = 0.299 * r + 0.587 * g + 0.114 * b;
        const boosted = Math.min(255, Math.max(0, ((gray - 128) * 1.55 + 128) * 1.08));
        r = g = b = boosted;
      } else if (filterMode === 'contrast') {
        r = Math.min(255, Math.max(0, (r - 128) * 1.35 + 128));
        g = Math.min(255, Math.max(0, (g - 128) * 1.35 + 128));
        b = Math.min(255, Math.max(0, (b - 128) * 1.35 + 128));
      }

      outData[dIdx] = r;
      outData[dIdx + 1] = g;
      outData[dIdx + 2] = b;
      outData[dIdx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);

  const rot = item.rotation % 360;
  if (rot === 0) {
    const blob = await new Promise((resolve) => outCanvas.toBlob(resolve, 'image/jpeg', 0.92));
    return { bytes: new Uint8Array(await blob.arrayBuffer()), width: outW, height: outH };
  }

  const swap = rot === 90 || rot === 270;
  const rotCanvas = document.createElement('canvas');
  rotCanvas.width = swap ? outH : outW;
  rotCanvas.height = swap ? outW : outH;
  const rCtx = rotCanvas.getContext('2d');
  rCtx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
  rCtx.rotate((rot * Math.PI) / 180);
  rCtx.drawImage(outCanvas, -outW / 2, -outH / 2);

  const blob = await new Promise((resolve) => rotCanvas.toBlob(resolve, 'image/jpeg', 0.92));
  return {
    bytes: new Uint8Array(await blob.arrayBuffer()),
    width: rotCanvas.width,
    height: rotCanvas.height
  };
}

function toWinAnsiSafe(str) {
  return String(str || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
}

function wrapTextToWidth(text, font, fontSize, maxWidth) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  if (!words.length) return [''];

  const lines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
        let chunk = '';
        for (const ch of word) {
          if (font.widthOfTextAtSize(chunk + ch, fontSize) <= maxWidth) {
            chunk += ch;
          } else {
            if (chunk) lines.push(chunk);
            chunk = ch;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    }
  }

  if (current) lines.push(current);
  return lines;
}

function getPageDimensions(sizeCode, orient) {
  const sizes = {
    A4: [595.28, 841.89],
    LETTER: [612, 792],
    LEGAL: [612, 1008]
  };
  let [w, h] = sizes[sizeCode] || sizes.A4;
  if (orient === 'landscape' && w < h) [w, h] = [h, w];
  else if (orient === 'portrait' && w > h) [w, h] = [h, w];
  return { pageWidth: w, pageHeight: h };
}

function parseBodyBlocksFromCharItems(charItems) {
  const base = getBaseFontSize();
  const lineEntries = [];
  let lineBuf = [];

  for (const item of charItems) {
    if (item.ch === '\n') {
      lineEntries.push(lineBuf);
      lineBuf = [];
    } else {
      lineBuf.push(item);
    }
  }
  lineEntries.push(lineBuf);

  const blocks = [];

  for (const items of lineEntries) {
    const lineStr = items.map((it) => it.ch).join('');
    const trimmed = lineStr.trim();

    if (!trimmed) {
      blocks.push({ type: 'blank', items: [] });
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const prefixLen = lineStr.indexOf(headingMatch[2]);
      blocks.push({
        type: headingMatch[1].length === 1 ? 'h1' : 'h2',
        items: items.slice(prefixLen)
      });
      continue;
    }

    const bulletMatch = trimmed.match(/^(?:[•\-*]|\d+[.)])\s+(.+)$/);
    if (bulletMatch) {
      const prefixLen = lineStr.indexOf(bulletMatch[1]);
      blocks.push({
        type: 'li',
        items: items.slice(prefixLen)
      });
      continue;
    }

    blocks.push({ type: 'p', items });
  }

  return blocks;
}

function itemsToRuns(items, fallbackSize) {
  const runs = [];
  if (!items || !items.length) return runs;
  let curSize = items[0].size || fallbackSize;
  let curText = items[0].ch;

  for (let i = 1; i < items.length; i++) {
    const s = items[i].size || fallbackSize;
    if (s === curSize) {
      curText += items[i].ch;
    } else {
      runs.push({ text: curText, size: curSize });
      curSize = s;
      curText = items[i].ch;
    }
  }
  runs.push({ text: curText, size: curSize });
  return runs;
}

createPdfBtn.addEventListener('click', async () => {
  if (isBusy) return;

  const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
  const pageMode = pageSizeSelect.value || 'A4';
  const margin = Number(marginSelect.value) || 0;

  if (activeMode === 'scan') {
    if (!scanPages.length) {
      showAlert('Please take a photo or select at least one image in Camera Document Scan mode.');
      return;
    }

    stopCameraStream();
    hideAlert();
    isBusy = true;
    createPdfBtn.disabled = true;
    const origHtml = createPdfBtn.innerHTML;
    createPdfBtn.innerHTML = '<span>Building Borderless PDF...</span>';

    try {
      const pdfDoc = await PDFDocument.create();
      const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);

      for (const item of scanPages) {
        const rendered = await renderProcessedScanJpegBytes(item, scanFilter);
        const embedded = await pdfDoc.embedJpg(rendered.bytes);

        let pageWidth;
        let pageHeight;

        if (pageMode === 'FIT') {
          pageWidth = Math.max(144, rendered.width + margin * 2);
          pageHeight = Math.max(144, rendered.height + margin * 2);
        } else {
          const dims = getPageDimensions(pageMode, orientation);
          pageWidth = dims.pageWidth;
          pageHeight = dims.pageHeight;
        }

        const page = pdfDoc.addPage([pageWidth, pageHeight]);

        if (margin === 0 && pageMode === 'FIT') {
          page.drawImage(embedded, {
            x: 0,
            y: 0,
            width: pageWidth,
            height: pageHeight
          });
        } else {
          const bottomReserve = pageNumbersCheck.checked ? margin + 18 : margin;
          const availW = Math.max(40, pageWidth - margin * 2);
          const availH = Math.max(40, pageHeight - margin - bottomReserve);
          const scale = Math.min(availW / embedded.width, availH / embedded.height);
          const drawW = embedded.width * scale;
          const drawH = embedded.height * scale;
          const x = margin + (availW - drawW) / 2;
          const y = bottomReserve + (availH - drawH) / 2;

          page.drawImage(embedded, { x, y, width: drawW, height: drawH });
        }
      }

      if (pageNumbersCheck.checked) {
        const pages = pdfDoc.getPages();
        const total = pages.length;
        for (let i = 0; i < total; i++) {
          const p = pages[i];
          const { width: pw } = p.getSize();
          const label = `Page ${i + 1} of ${total}`;
          const w = regularFont.widthOfTextAtSize(label, 9);
          p.drawText(label, {
            x: (pw - w) / 2,
            y: 16,
            size: 9,
            font: regularFont,
            color: rgb(0.45, 0.43, 0.41)
          });
        }
      }

      const pdfBytes = await pdfDoc.save();
      const rawName = (outputFilenameInput.value || '').trim() || 'assignment-scan';
      const cleanName = rawName.endsWith('.pdf') ? rawName : `${rawName}.pdf`;
      downloadBlob(pdfBytes, cleanName);
      showAlert(`Created "${cleanName}" with ${scanPages.length} page(s) in ${pageMode} format.`, 'success');
    } catch (err) {
      console.error(err);
      showAlert('Failed to generate scanned PDF. Please try again.');
    } finally {
      isBusy = false;
      createPdfBtn.disabled = false;
      createPdfBtn.innerHTML = origHtml;
      refreshIcons();
    }
    return;
  }

  const titleText = (docTitleInput?.value || '').trim();
  const bodyCharItems = extractBodyCharItems();
  const bodyText = getBodyPlainText(bodyCharItems).trim();

  if (!titleText && !bodyText) {
    showAlert('Please enter a title or some body text before creating a PDF.');
    return;
  }

  hideAlert();
  isBusy = true;
  createPdfBtn.disabled = true;
  const origHtml = createPdfBtn.innerHTML;
  createPdfBtn.innerHTML = '<span>Generating PDF...</span>';

  try {
    const pdfDoc = await PDFDocument.create();
    const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const { pageWidth, pageHeight } = getPageDimensions(
      pageMode === 'FIT' ? 'A4' : pageMode,
      orientation
    );
    const effectiveMargin = Math.max(24, margin);
    const baseSize = getBaseFontSize();
    const contentWidth = pageWidth - effectiveMargin * 2;
    const bottomLimit = effectiveMargin + 24;

    let page = pdfDoc.addPage([pageWidth, pageHeight]);
    let cursorY = pageHeight - effectiveMargin;

    function ensureSpace(needed) {
      if (cursorY - needed < bottomLimit) {
        page = pdfDoc.addPage([pageWidth, pageHeight]);
        cursorY = pageHeight - effectiveMargin;
      }
    }

    function drawRunsLine(runs, font, startX, maxW, lineHeightScale = 1.45, color = rgb(0.2, 0.19, 0.18)) {
      const allTokens = [];
      for (const r of runs) {
        const safe = toWinAnsiSafe(r.text);
        const sz = r.size || baseSize;
        const words = safe.split(/\s+/).filter(Boolean);
        words.forEach((w, idx) => {
          allTokens.push({
            text: w,
            size: sz,
            spaceAfter: idx < words.length - 1 ? font.widthOfTextAtSize(' ', sz) : 0
          });
        });
      }

      if (!allTokens.length) {
        const h = baseSize * lineHeightScale;
        ensureSpace(h);
        cursorY -= h;
        return;
      }

      const lines = [];
      let curLine = [];
      let curW = 0;

      for (const tok of allTokens) {
        const tokW = font.widthOfTextAtSize(tok.text, tok.size);
        const spaceW =
          curLine.length > 0 ? font.widthOfTextAtSize(' ', curLine[curLine.length - 1].size) : 0;

        if (curLine.length > 0 && curW + spaceW + tokW > maxW) {
          lines.push(curLine);
          curLine = [{ text: tok.text, size: tok.size, width: tokW }];
          curW = tokW;
        } else {
          curLine.push({ text: tok.text, size: tok.size, width: tokW });
          curW += spaceW + tokW;
        }
      }
      if (curLine.length) lines.push(curLine);

      for (const line of lines) {
        const maxLineSize = Math.max(...line.map((t) => t.size));
        const lineHeight = maxLineSize * lineHeightScale;
        ensureSpace(lineHeight);

        let xPos = startX;
        for (let i = 0; i < line.length; i++) {
          const t = line[i];
          page.drawText(t.text, {
            x: xPos,
            y: cursorY - t.size,
            size: t.size,
            font,
            color
          });
          xPos += t.width;
          if (i < line.length - 1) {
            xPos += font.widthOfTextAtSize(' ', t.size);
          }
        }
        cursorY -= lineHeight;
      }
    }

    if (titleText) {
      const titleSize = FIXED_TITLE_FONT_SIZE;
      const titleLineHeight = titleSize * 1.3;
      const titleLines = wrapTextToWidth(toWinAnsiSafe(titleText), boldFont, titleSize, contentWidth);

      for (const line of titleLines) {
        ensureSpace(titleLineHeight);
        page.drawText(line, {
          x: effectiveMargin,
          y: cursorY - titleSize,
          size: titleSize,
          font: boldFont,
          color: rgb(0.11, 0.1, 0.09)
        });
        cursorY -= titleLineHeight;
      }

      cursorY -= 6;
      ensureSpace(10);
      page.drawLine({
        start: { x: effectiveMargin, y: cursorY },
        end: { x: pageWidth - effectiveMargin, y: cursorY },
        thickness: 1.2,
        color: rgb(0.08, 0.08, 0.09)
      });
      cursorY -= baseSize * 0.9;
    }

    const blocks = parseBodyBlocksFromCharItems(bodyCharItems);
    for (const block of blocks) {
      if (block.type === 'blank') {
        const gap = baseSize * 0.65;
        ensureSpace(gap);
        cursorY -= gap;
        continue;
      }

      const runs = itemsToRuns(block.items, baseSize);
      if (block.type === 'h1' || block.type === 'h2') {
        const delta = block.type === 'h1' ? 5 : 2.5;
        const scaledRuns = runs.map((r) => ({ ...r, size: (r.size || baseSize) + delta }));
        cursorY -= baseSize * 0.3;
        drawRunsLine(scaledRuns, boldFont, effectiveMargin, contentWidth, 1.35, rgb(0.12, 0.11, 0.1));
        cursorY -= baseSize * 0.2;
      } else if (block.type === 'li') {
        const indent = 18;
        ensureSpace(baseSize * 1.45);
        page.drawText('*', {
          x: effectiveMargin + 2,
          y: cursorY - baseSize,
          size: baseSize,
          font: boldFont,
          color: rgb(0.08, 0.08, 0.09)
        });
        drawRunsLine(runs, regularFont, effectiveMargin + indent, contentWidth - indent, 1.45, rgb(0.2, 0.19, 0.18));
        cursorY -= baseSize * 0.2;
      } else {
        drawRunsLine(runs, regularFont, effectiveMargin, contentWidth, 1.45, rgb(0.2, 0.19, 0.18));
        cursorY -= baseSize * 0.2;
      }
    }

    if (pageNumbersCheck.checked) {
      const pages = pdfDoc.getPages();
      const total = pages.length;
      for (let i = 0; i < total; i++) {
        const p = pages[i];
        const { width: w } = p.getSize();
        const label = `Page ${i + 1} of ${total}`;
        const labelWidth = regularFont.widthOfTextAtSize(label, 9);
        p.drawText(label, {
          x: (w - labelWidth) / 2,
          y: 22,
          size: 9,
          font: regularFont,
          color: rgb(0.45, 0.43, 0.41)
        });
      }
    }

    const pdfBytes = await pdfDoc.save();
    const rawName = (outputFilenameInput.value || '').trim() || 'assignment-scan';
    const cleanName = rawName.endsWith('.pdf') ? rawName : `${rawName}.pdf`;

    downloadBlob(pdfBytes, cleanName);
    showAlert(`Created and downloaded "${cleanName}" (${pdfDoc.getPageCount()} page(s)).`, 'success');
  } catch (err) {
    console.error(err);
    showAlert('Failed to generate PDF. Please try again.');
  } finally {
    isBusy = false;
    createPdfBtn.disabled = false;
    createPdfBtn.innerHTML = origHtml;
    refreshIcons();
  }
});

ensureDefaultA4PageSize();
if (fontSizeVal) {
  fontSizeVal.textContent = `${getBaseFontSize()} pt`;
}
updateStats();
syncPageSizeUi();