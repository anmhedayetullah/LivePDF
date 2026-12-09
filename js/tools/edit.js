import { downloadBlob, setupDropzone } from '../core/utils.js';

pdfjsLib.GlobalWorkerOptions.workerSrc =
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

// DOM Elements
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const workspaceSection = document.getElementById('workspaceSection');
const statusAlert = document.getElementById('statusAlert');
const changeFileBtn = document.getElementById('changeFileBtn');

const toolBtns = document.querySelectorAll('.tool-btn');
const shapeTypeSelect = document.getElementById('shapeTypeSelect');
const addImageBtn = document.getElementById('addImageBtn');
const imageInput = document.getElementById('imageInput');
const undoBtn = document.getElementById('undoBtn');
const redoBtn = document.getElementById('redoBtn');
const deleteSelectedBtn = document.getElementById('deleteSelectedBtn');

const textContentInput = document.getElementById('textContentInput');
const fontFamilySelect = document.getElementById('fontFamilySelect');
const fontSizeInput = document.getElementById('fontSizeInput');
const primaryColorInput = document.getElementById('primaryColorInput');

// Modern Fill Segmented Controls
const fillNoneBtn = document.getElementById('fillNoneBtn');
const fillSolidGroup = document.getElementById('fillSolidGroup');
const fillSolidBtn = document.getElementById('fillSolidBtn');
const bgFillColorInput = document.getElementById('bgFillColorInput');

const strokeWidthInput = document.getElementById('strokeWidthInput');
const strokeWidthVal = document.getElementById('strokeWidthVal');
const opacityInput = document.getElementById('opacityInput');
const opacityVal = document.getElementById('opacityVal');

const prevPageBtn = document.getElementById('prevPageBtn');
const nextPageBtn = document.getElementById('nextPageBtn');
const pageIndicator = document.getElementById('pageIndicator');
const helperHint = document.getElementById('helperHint');
const outputFilenameInput = document.getElementById('outputFilename');
const savePdfBtn = document.getElementById('savePdfBtn');

const pdfBgCanvas = document.getElementById('pdfBgCanvas');
const overlayCanvas = document.getElementById('overlayCanvas');
const inlineTextEditor = document.getElementById('inlineTextEditor');
const bgCtx = pdfBgCanvas.getContext('2d');
const ctx = overlayCanvas.getContext('2d');

// Editor State
let pdfBytes = null;
let pdfJsDoc = null;
let totalPages = 0;
let currentPage = 1;
let renderScale = 1.35;

// Per-page objects & Undo/Redo stacks
let pageObjects = {};
let pageHistory = {}; // { [pageNum]: { past: Array<Array>, future: Array<Array> } }

let activeTool = 'select'; // 'select' | 'text' | 'draw' | 'eraser' | 'shape'
let selectedObjId = null;
let hasFillEnabled = false;

// Inline On-Canvas Text Editor State
let inlineEditingId = null;
let inlineEditorBeforeText = '';
let inlineEditorBeforeSnapshot = null;

// Pointer Interaction State
let isDragging = false;
let isResizing = false;
let isDrawing = false;
let isErasing = false;
let isCreatingShape = false;
let dragOffsetX = 0;
let dragOffsetY = 0;
let activeDraftObj = null;
let pointerPos = null;
let preGestureSnapshot = null;

lucide.createIcons();
setupDropzone(dropzone, fileInput, handleFileSelected);

changeFileBtn.addEventListener('click', () => {
  commitInlineEdit();
  fileInput.click();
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

function getCurrentObjects() {
  if (!pageObjects[currentPage]) pageObjects[currentPage] = [];
  return pageObjects[currentPage];
}

function getSelectedObject() {
  return getCurrentObjects().find((o) => o.id === selectedObjId) || null;
}

// Deep-clone objects safely (preserving HTMLImageElement references)
function cloneObjects(objs) {
  return (objs || []).map((obj) => {
    const copy = { ...obj };
    delete copy._markedForErase;
    if (obj.points) {
      copy.points = obj.points.map((p) => ({ x: p.x, y: p.y }));
    }
    return copy;
  });
}

function getHistory(page = currentPage) {
  if (!pageHistory[page]) {
    pageHistory[page] = { past: [], future: [] };
  }
  return pageHistory[page];
}

function pushUndoSnapshot(snapshot = cloneObjects(getCurrentObjects())) {
  const hist = getHistory();
  hist.past.push(snapshot);
  if (hist.past.length > 50) hist.past.shift();
  hist.future = [];
  updateHistoryButtons();
}

function updateHistoryButtons() {
  const hist = getHistory();
  undoBtn.disabled = hist.past.length === 0;
  redoBtn.disabled = hist.future.length === 0;
}

function performUndo() {
  commitInlineEdit();
  const hist = getHistory();
  if (hist.past.length === 0) return;
  hist.future.push(cloneObjects(getCurrentObjects()));
  pageObjects[currentPage] = hist.past.pop();
  if (!getCurrentObjects().some((o) => o.id === selectedObjId)) {
    selectedObjId = null;
  }
  syncUIWithSelection();
  updateHistoryButtons();
  renderOverlay();
}

function performRedo() {
  commitInlineEdit();
  const hist = getHistory();
  if (hist.future.length === 0) return;
  hist.past.push(cloneObjects(getCurrentObjects()));
  pageObjects[currentPage] = hist.future.pop();
  if (!getCurrentObjects().some((o) => o.id === selectedObjId)) {
    selectedObjId = null;
  }
  syncUIWithSelection();
  updateHistoryButtons();
  renderOverlay();
}

undoBtn.addEventListener('click', performUndo);
redoBtn.addEventListener('click', performRedo);

// Modern Fill Segmented Toggle Helper
function setFillMode(enabled, updateSelected = true) {
  hasFillEnabled = enabled;
  if (enabled) {
    fillNoneBtn.className =
      'px-2.5 py-1 rounded-full text-xs font-semibold flex items-center gap-1 text-stone-500 hover:text-stone-800 transition';
    fillSolidGroup.className =
      'flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-white text-stone-900 shadow-sm cursor-pointer transition';
  } else {
    fillNoneBtn.className =
      'px-2.5 py-1 rounded-full text-xs font-semibold flex items-center gap-1 bg-white text-stone-900 shadow-sm transition';
    fillSolidGroup.className =
      'flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold text-stone-500 hover:text-stone-800 cursor-pointer transition';
  }

  if (updateSelected) {
    const sel = getSelectedObject();
    if (sel && (sel.type === 'text' || sel.type === 'shape')) {
      if (inlineEditingId !== sel.id) pushUndoSnapshot();
      sel.hasFill = enabled;
      sel.fillColor = bgFillColorInput.value;
      if (inlineEditingId === sel.id) syncInlineEditorBox(sel);
      renderOverlay();
    }
  }
}

fillNoneBtn.addEventListener('click', () => setFillMode(false, true));
fillSolidBtn.addEventListener('click', () => setFillMode(true, true));
bgFillColorInput.addEventListener('input', () => {
  if (!hasFillEnabled) {
    setFillMode(true, false);
  }
  const sel = getSelectedObject();
  if (sel && (sel.type === 'text' || sel.type === 'shape')) {
    sel.hasFill = true;
    sel.fillColor = bgFillColorInput.value;
    if (inlineEditingId === sel.id) syncInlineEditorBox(sel);
    renderOverlay();
  }
});

// Switch active tool button styling
function setActiveTool(toolName) {
  commitInlineEdit();
  activeTool = toolName;
  pointerPos = null;
  toolBtns.forEach((btn) => {
    if (btn.dataset.tool === toolName) {
      btn.classList.remove('bg-stone-100', 'text-stone-700', 'hover:bg-stone-200');
      btn.classList.add('bg-coral', 'text-white');
    } else {
      btn.classList.remove('bg-coral', 'text-white');
      btn.classList.add('bg-stone-100', 'text-stone-700', 'hover:bg-stone-200');
    }
  });

  if (toolName === 'select') {
    overlayCanvas.style.cursor = 'default';
    helperHint.textContent = 'Click any text, shape, or image to move it. Double-click text to edit inline.';
  } else if (toolName === 'text') {
    overlayCanvas.style.cursor = 'text';
    helperHint.textContent = 'Click anywhere on the PDF page to place and type text directly.';
  } else if (toolName === 'draw') {
    overlayCanvas.style.cursor = 'crosshair';
    helperHint.textContent = 'Click and drag on the page to draw freehand annotations.';
  } else if (toolName === 'eraser') {
    overlayCanvas.style.cursor = 'none';
    helperHint.textContent = 'Drag across drawings to erase strokes, or click/drag over items to remove them.';
  } else if (toolName === 'shape') {
    overlayCanvas.style.cursor = 'crosshair';
    helperHint.textContent = 'Click and drag on the page to draw the selected shape.';
  }
  renderOverlay();
}

toolBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    setActiveTool(btn.dataset.tool);
    if (btn.dataset.tool !== 'select') {
      selectedObjId = null;
      syncUIWithSelection();
      renderOverlay();
    }
  });
});

shapeTypeSelect.addEventListener('change', () => {
  setActiveTool('shape');
  const sel = getSelectedObject();
  if (sel && sel.type === 'shape') {
    pushUndoSnapshot();
    sel.shapeType = shapeTypeSelect.value;
    renderOverlay();
  }
});

strokeWidthInput.addEventListener('input', () => {
  strokeWidthVal.textContent = strokeWidthInput.value;
  const sel = getSelectedObject();
  if (sel && (sel.type === 'shape' || sel.type === 'draw')) {
    sel.strokeWidth = Number(strokeWidthInput.value);
  }
  renderOverlay();
});

opacityInput.addEventListener('input', () => {
  const pct = Number(opacityInput.value);
  opacityVal.textContent = `${pct}%`;
  const sel = getSelectedObject();
  if (sel) {
    sel.opacity = pct / 100;
    if (inlineEditingId === sel.id) syncInlineEditorBox(sel);
    renderOverlay();
  }
});

// Live update selected object when toolbar inputs change
textContentInput.addEventListener('focus', () => {
  const sel = getSelectedObject();
  if (sel?.type === 'text' && inlineEditingId !== sel.id) {
    pushUndoSnapshot();
  }
});

textContentInput.addEventListener('input', () => {
  const sel = getSelectedObject();
  if (sel && sel.type === 'text') {
    sel.text = textContentInput.value || ' ';
    recalculateTextBounds(sel);
    if (inlineEditingId === sel.id) {
      inlineTextEditor.value = textContentInput.value;
      syncInlineEditorBox(sel);
    }
    renderOverlay();
  }
});

fontFamilySelect.addEventListener('change', () => {
  const sel = getSelectedObject();
  if (sel && sel.type === 'text') {
    if (inlineEditingId !== sel.id) pushUndoSnapshot();
    sel.fontFamily = fontFamilySelect.value;
    recalculateTextBounds(sel);
    if (inlineEditingId === sel.id) syncInlineEditorBox(sel);
    renderOverlay();
  }
});

fontSizeInput.addEventListener('input', () => {
  const sel = getSelectedObject();
  if (sel && sel.type === 'text') {
    sel.fontSize = Math.max(8, Math.min(120, Number(fontSizeInput.value) || 20));
    recalculateTextBounds(sel);
    if (inlineEditingId === sel.id) syncInlineEditorBox(sel);
    renderOverlay();
  }
});

primaryColorInput.addEventListener('input', () => {
  const sel = getSelectedObject();
  if (!sel) return;
  if (sel.type === 'text') {
    sel.color = primaryColorInput.value;
    if (inlineEditingId === sel.id) syncInlineEditorBox(sel);
  }
  if (sel.type === 'shape' || sel.type === 'draw') sel.strokeColor = primaryColorInput.value;
  renderOverlay();
});

function syncUIWithSelection() {
  const sel = getSelectedObject();
  if (!sel) {
    deleteSelectedBtn.classList.add('hidden');
    return;
  }

  deleteSelectedBtn.classList.remove('hidden');

  const opPct = Math.round((sel.opacity ?? 1) * 100);
  opacityInput.value = opPct;
  opacityVal.textContent = `${opPct}%`;

  if (sel.type === 'text') {
    textContentInput.value = sel.text;
    fontFamilySelect.value = sel.fontFamily;
    fontSizeInput.value = sel.fontSize;
    primaryColorInput.value = sel.color;
    bgFillColorInput.value = sel.fillColor || '#FFE4DC';
    setFillMode(!!sel.hasFill, false);
  } else if (sel.type === 'shape') {
    shapeTypeSelect.value = sel.shapeType;
    primaryColorInput.value = sel.strokeColor;
    bgFillColorInput.value = sel.fillColor || '#FFE4DC';
    setFillMode(!!sel.hasFill, false);
    strokeWidthInput.value = sel.strokeWidth;
    strokeWidthVal.textContent = sel.strokeWidth;
  } else if (sel.type === 'draw') {
    primaryColorInput.value = sel.strokeColor;
    strokeWidthInput.value = sel.strokeWidth;
    strokeWidthVal.textContent = sel.strokeWidth;
  }
}

deleteSelectedBtn.addEventListener('click', () => {
  commitInlineEdit();
  if (!selectedObjId) return;
  pushUndoSnapshot();
  pageObjects[currentPage] = getCurrentObjects().filter((o) => o.id !== selectedObjId);
  selectedObjId = null;
  syncUIWithSelection();
  renderOverlay();
});

// Keyboard shortcuts: Delete, Ctrl+Z (Undo), Ctrl+Y / Ctrl+Shift+Z (Redo)
window.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !isTyping) {
    e.preventDefault();
    if (e.shiftKey) performRedo();
    else performUndo();
    return;
  }

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !isTyping) {
    e.preventDefault();
    performRedo();
    return;
  }

  if ((e.key === 'Delete' || e.key === 'Backspace') && selectedObjId && !isTyping) {
    e.preventDefault();
    deleteSelectedBtn.click();
  }
});

// Add Image onto current PDF page
addImageBtn.addEventListener('click', () => {
  commitInlineEdit();
  imageInput.click();
});

imageInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      pushUndoSnapshot();
      const basePageW = pdfBgCanvas.width / renderScale;
      const basePageH = pdfBgCanvas.height / renderScale;
      const maxW = basePageW * 0.4;
      const ratio = Math.min(1, maxW / img.width);
      const w = img.width * ratio;
      const h = img.height * ratio;

      const newImgObj = {
        id: crypto.randomUUID(),
        type: 'image',
        imgElement: img,
        x: (basePageW - w) / 2,
        y: (basePageH - h) / 2,
        width: w,
        height: h,
        opacity: Number(opacityInput.value) / 100
      };

      getCurrentObjects().push(newImgObj);
      selectedObjId = newImgObj.id;
      setActiveTool('select');
      syncUIWithSelection();
      renderOverlay();
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
  imageInput.value = '';
});

function recalculateTextBounds(textObj) {
  ctx.save();
  ctx.font = `${textObj.fontSize}px "${textObj.fontFamily}", sans-serif`;
  const lines = (textObj.text || ' ').split('\n');
  let maxWidth = 30;
  lines.forEach((line) => {
    const w = ctx.measureText(line).width;
    if (w > maxWidth) maxWidth = w;
  });
  const padX = 10;
  const padY = 6;
  textObj.width = maxWidth + padX * 2;
  textObj.height = lines.length * (textObj.fontSize * 1.25) + padY * 2;
  ctx.restore();
}

// Inline On-Canvas Text Editor (Replaces window.prompt)
function startInlineTextEdit(textObj, selectAll = true, existingBeforeSnapshot = null) {
  if (!textObj || textObj.type !== 'text') return;

  inlineEditingId = textObj.id;
  inlineEditorBeforeText = textObj.text;
  inlineEditorBeforeSnapshot = existingBeforeSnapshot || cloneObjects(getCurrentObjects());
  selectedObjId = textObj.id;
  syncUIWithSelection();

  inlineTextEditor.value = textObj.text;
  inlineTextEditor.classList.remove('hidden');
  syncInlineEditorBox(textObj);
  renderOverlay();

  requestAnimationFrame(() => {
    inlineTextEditor.focus();
    if (selectAll) {
      inlineTextEditor.select();
    } else {
      const end = inlineTextEditor.value.length;
      inlineTextEditor.setSelectionRange(end, end);
    }
  });
}

function syncInlineEditorBox(textObj) {
  recalculateTextBounds(textObj);
  const fontPx = textObj.fontSize * renderScale;
  const padX = 10 * renderScale;
  const padY = 6 * renderScale;

  inlineTextEditor.style.left = `${textObj.x * renderScale}px`;
  inlineTextEditor.style.top = `${textObj.y * renderScale}px`;
  inlineTextEditor.style.fontFamily = `"${textObj.fontFamily}", sans-serif`;
  inlineTextEditor.style.fontSize = `${fontPx}px`;
  inlineTextEditor.style.lineHeight = '1.25';
  inlineTextEditor.style.padding = `${padY}px ${padX}px`;
  inlineTextEditor.style.borderRadius = `${4 * renderScale}px`;
  inlineTextEditor.style.color = textObj.color || '#1E1B18';
  inlineTextEditor.style.opacity = String(textObj.opacity ?? 1);
  inlineTextEditor.style.backgroundColor = textObj.hasFill
    ? textObj.fillColor || '#FFE4DC'
    : 'rgba(255, 255, 255, 0.92)';

  inlineTextEditor.style.width = `${Math.max(100, (textObj.width + 18) * renderScale)}px`;
  inlineTextEditor.style.height = `${Math.max(fontPx * 1.4, (textObj.height + 6) * renderScale)}px`;
}

function commitInlineEdit() {
  if (!inlineEditingId) return;

  const targetId = inlineEditingId;
  const newVal = inlineTextEditor.value;
  const beforeSnapshot = inlineEditorBeforeSnapshot;
  const beforeText = inlineEditorBeforeText;

  inlineEditingId = null;
  inlineEditorBeforeSnapshot = null;
  inlineTextEditor.classList.add('hidden');

  const textObj = getCurrentObjects().find((o) => o.id === targetId);
  if (!textObj) {
    renderOverlay();
    return;
  }

  if (!newVal.trim()) {
    if (beforeSnapshot) pushUndoSnapshot(beforeSnapshot);
    pageObjects[currentPage] = getCurrentObjects().filter((o) => o.id !== targetId);
    if (selectedObjId === targetId) selectedObjId = null;
    syncUIWithSelection();
    renderOverlay();
    return;
  }

  if (newVal !== beforeText && beforeSnapshot) {
    pushUndoSnapshot(beforeSnapshot);
  }

  textObj.text = newVal;
  textContentInput.value = newVal;
  recalculateTextBounds(textObj);
  renderOverlay();
}

function cancelInlineEdit() {
  if (!inlineEditingId) return;

  const targetId = inlineEditingId;
  const beforeText = inlineEditorBeforeText;

  inlineEditingId = null;
  inlineEditorBeforeSnapshot = null;
  inlineTextEditor.classList.add('hidden');

  const textObj = getCurrentObjects().find((o) => o.id === targetId);
  if (textObj) {
    textObj.text = beforeText;
    textContentInput.value = beforeText;
    recalculateTextBounds(textObj);
  }
  renderOverlay();
}

inlineTextEditor.addEventListener('input', () => {
  if (!inlineEditingId) return;
  const textObj = getCurrentObjects().find((o) => o.id === inlineEditingId);
  if (!textObj) return;

  textObj.text = inlineTextEditor.value;
  textContentInput.value = inlineTextEditor.value;
  syncInlineEditorBox(textObj);
});

inlineTextEditor.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    commitInlineEdit();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    cancelInlineEdit();
  }
});

inlineTextEditor.addEventListener('blur', () => {
  commitInlineEdit();
});

// Load PDF File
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
    pageObjects = {};
    pageHistory = {};
    selectedObjId = null;
    inlineEditingId = null;
    inlineTextEditor.classList.add('hidden');

    const baseName = file.name.replace(/\.pdf$/i, '');
    outputFilenameInput.value = `${baseName}-edited`;

    dropzone.classList.add('hidden');
    workspaceSection.classList.remove('hidden');

    updateHistoryButtons();
    await renderCurrentPage();
  } catch (err) {
    console.error(err);
    showAlert('Unable to load PDF. Make sure it is not password-protected or corrupted.');
  }
}

async function renderCurrentPage() {
  commitInlineEdit();
  const page = await pdfJsDoc.getPage(currentPage);
  const unscaledViewport = page.getViewport({ scale: 1.0 });

  const maxStageWidth = Math.min(860, window.innerWidth - 64);
  renderScale = Math.max(0.75, Math.min(1.45, maxStageWidth / unscaledViewport.width));

  const viewport = page.getViewport({ scale: renderScale });
  pdfBgCanvas.width = Math.floor(viewport.width);
  pdfBgCanvas.height = Math.floor(viewport.height);
  overlayCanvas.width = pdfBgCanvas.width;
  overlayCanvas.height = pdfBgCanvas.height;

  await page.render({ canvasContext: bgCtx, viewport }).promise;

  pageIndicator.textContent = `Page ${currentPage} of ${totalPages}`;
  prevPageBtn.disabled = currentPage <= 1;
  nextPageBtn.disabled = currentPage >= totalPages;

  updateHistoryButtons();
  renderOverlay();
}

prevPageBtn.addEventListener('click', async () => {
  if (currentPage > 1) {
    commitInlineEdit();
    currentPage--;
    selectedObjId = null;
    syncUIWithSelection();
    await renderCurrentPage();
  }
});

nextPageBtn.addEventListener('click', async () => {
  if (currentPage < totalPages) {
    commitInlineEdit();
    currentPage++;
    selectedObjId = null;
    syncUIWithSelection();
    await renderCurrentPage();
  }
});

function getPointerCoords(e) {
  const rect = overlayCanvas.getBoundingClientRect();
  const clientX = e.touches ? e.touches[0].clientX : e.clientX;
  const clientY = e.touches ? e.touches[0].clientY : e.clientY;
  return {
    x: (clientX - rect.left) / renderScale,
    y: (clientY - rect.top) / renderScale
  };
}

function isPointInRect(px, py, x, y, w, h, pad = 6) {
  const minX = Math.min(x, x + w);
  const maxX = Math.max(x, x + w);
  const minY = Math.min(y, y + h);
  const maxY = Math.max(y, y + h);
  return px >= minX - pad && px <= maxX + pad && py >= minY - pad && py <= maxY + pad;
}

function isPointOnResizeHandle(px, py, obj) {
  const hx = obj.x + obj.width;
  const hy = obj.y + obj.height;
  return Math.abs(px - hx) <= 10 / renderScale && Math.abs(py - hy) <= 10 / renderScale;
}

// Smart Eraser Logic: splits freehand strokes at eraser radius & marks touched objects
function applyEraserAt(x, y) {
  const eraserRadius = Math.max(8, Number(strokeWidthInput.value) * 2.2);
  const objs = getCurrentObjects();
  const nextObjs = [];
  let changed = false;

  for (const obj of objs) {
    if (obj.type === 'draw') {
      let currentSegment = [];
      let strokeTouched = false;

      for (const pt of obj.points) {
        const dist = Math.hypot(pt.x - x, pt.y - y);
        if (dist <= eraserRadius) {
          strokeTouched = true;
          if (currentSegment.length > 1) {
            nextObjs.push(buildStrokeSegment(obj, currentSegment));
          }
          currentSegment = [];
        } else {
          currentSegment.push(pt);
        }
      }

      if (strokeTouched) {
        changed = true;
        if (currentSegment.length > 1) {
          nextObjs.push(buildStrokeSegment(obj, currentSegment));
        }
      } else {
        nextObjs.push(obj);
      }
    } else {
      if (isPointInRect(x, y, obj.x, obj.y, obj.width, obj.height, eraserRadius * 0.5)) {
        obj._markedForErase = true;
        changed = true;
      }
      nextObjs.push(obj);
    }
  }

  if (changed) {
    pageObjects[currentPage] = nextObjs;
  }
}

function buildStrokeSegment(templateObj, points) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    ...templateObj,
    id: crypto.randomUUID(),
    points,
    x: minX,
    y: minY,
    width: Math.max(4, Math.max(...xs) - minX),
    height: Math.max(4, Math.max(...ys) - minY)
  };
}

// Pointer Down
function onPointerDown(e) {
  if (!pdfJsDoc) return;

  if (inlineEditingId) {
    commitInlineEdit();
    return;
  }

  const { x, y } = getPointerCoords(e);
  pointerPos = { x, y };
  const objs = getCurrentObjects();

  // 1. Place new Text & immediately open inline on-canvas editor
  if (activeTool === 'text') {
    const beforeSnapshot = cloneObjects(objs);
    const newText = {
      id: crypto.randomUUID(),
      type: 'text',
      x,
      y: y - 12,
      width: 120,
      height: 32,
      text: textContentInput.value.trim() || 'Double-click or type here',
      fontFamily: fontFamilySelect.value,
      fontSize: Number(fontSizeInput.value) || 22,
      color: primaryColorInput.value,
      hasFill: hasFillEnabled,
      fillColor: bgFillColorInput.value,
      opacity: Number(opacityInput.value) / 100
    };
    recalculateTextBounds(newText);
    objs.push(newText);
    setActiveTool('select');
    startInlineTextEdit(newText, true, beforeSnapshot);
    return;
  }

  // 2. Start Freehand Drawing
  if (activeTool === 'draw') {
    pushUndoSnapshot();
    isDrawing = true;
    activeDraftObj = {
      id: crypto.randomUUID(),
      type: 'draw',
      points: [{ x, y }],
      strokeColor: primaryColorInput.value,
      strokeWidth: Number(strokeWidthInput.value) || 3,
      opacity: Number(opacityInput.value) / 100,
      x,
      y,
      width: 1,
      height: 1
    };
    objs.push(activeDraftObj);
    return;
  }

  // 3. Start Eraser
  if (activeTool === 'eraser') {
    isErasing = true;
    preGestureSnapshot = cloneObjects(objs);
    applyEraserAt(x, y);
    renderOverlay();
    return;
  }

  // 4. Start Shape Creation
  if (activeTool === 'shape') {
    pushUndoSnapshot();
    isCreatingShape = true;
    activeDraftObj = {
      id: crypto.randomUUID(),
      type: 'shape',
      shapeType: shapeTypeSelect.value,
      x,
      y,
      width: 1,
      height: 1,
      strokeColor: primaryColorInput.value,
      hasFill: hasFillEnabled,
      fillColor: bgFillColorInput.value,
      strokeWidth: Number(strokeWidthInput.value) || 3,
      opacity: Number(opacityInput.value) / 100
    };
    objs.push(activeDraftObj);
    return;
  }

  // 5. Select / Move / Resize existing object
  if (activeTool === 'select') {
    const currentSel = getSelectedObject();
    if (currentSel && currentSel.type !== 'draw' && isPointOnResizeHandle(x, y, currentSel)) {
      pushUndoSnapshot();
      isResizing = true;
      return;
    }

    let hitObj = null;
    for (let i = objs.length - 1; i >= 0; i--) {
      const o = objs[i];
      if (isPointInRect(x, y, o.x, o.y, o.width, o.height)) {
        hitObj = o;
        break;
      }
    }

    if (hitObj) {
      pushUndoSnapshot();
      selectedObjId = hitObj.id;
      isDragging = true;
      dragOffsetX = x - hitObj.x;
      dragOffsetY = y - hitObj.y;
    } else {
      selectedObjId = null;
    }

    syncUIWithSelection();
    renderOverlay();
  }
}

// Pointer Move
function onPointerMove(e) {
  if (!pdfJsDoc) return;
  const rect = overlayCanvas.getBoundingClientRect();
  const clientX = e.touches ? e.touches[0].clientX : e.clientX;
  const clientY = e.touches ? e.touches[0].clientY : e.clientY;

  if (
    clientX >= rect.left &&
    clientX <= rect.right &&
    clientY >= rect.top &&
    clientY <= rect.bottom
  ) {
    pointerPos = {
      x: (clientX - rect.left) / renderScale,
      y: (clientY - rect.top) / renderScale
    };
  } else {
    pointerPos = null;
  }

  if (activeTool === 'eraser' && !isErasing) {
    renderOverlay();
  }

  if (!isDragging && !isResizing && !isDrawing && !isCreatingShape && !isErasing) return;
  if (e.cancelable) e.preventDefault();

  const { x, y } = getPointerCoords(e);

  if (isErasing) {
    applyEraserAt(x, y);
    renderOverlay();
    return;
  }

  if (isDrawing && activeDraftObj) {
    activeDraftObj.points.push({ x, y });
    const xs = activeDraftObj.points.map((p) => p.x);
    const ys = activeDraftObj.points.map((p) => p.y);
    activeDraftObj.x = Math.min(...xs);
    activeDraftObj.y = Math.min(...ys);
    activeDraftObj.width = Math.max(4, Math.max(...xs) - activeDraftObj.x);
    activeDraftObj.height = Math.max(4, Math.max(...ys) - activeDraftObj.y);
    renderOverlay();
    return;
  }

  if (isCreatingShape && activeDraftObj) {
    activeDraftObj.width = x - activeDraftObj.x;
    activeDraftObj.height = y - activeDraftObj.y;
    renderOverlay();
    return;
  }

  const sel = getSelectedObject();
  if (!sel) return;

  if (isDragging) {
    const dx = x - dragOffsetX - sel.x;
    const dy = y - dragOffsetY - sel.y;
    sel.x += dx;
    sel.y += dy;
    if (sel.type === 'draw') {
      sel.points.forEach((p) => {
        p.x += dx;
        p.y += dy;
      });
    }
    renderOverlay();
  } else if (isResizing) {
    if (sel.type === 'text') {
      const newHeight = Math.max(18, y - sel.y);
      sel.fontSize = Math.max(10, Math.min(120, Math.round(newHeight * 0.65)));
      fontSizeInput.value = sel.fontSize;
      recalculateTextBounds(sel);
    } else {
      sel.width = Math.max(16, x - sel.x);
      sel.height = Math.max(16, y - sel.y);
    }
    renderOverlay();
  }
}

// Pointer Up
function onPointerUp() {
  if (isErasing) {
    const beforeObjs = preGestureSnapshot || [];
    pageObjects[currentPage] = getCurrentObjects().filter((o) => !o._markedForErase);
    const afterObjs = getCurrentObjects();

    if (
      JSON.stringify(beforeObjs.map((o) => o.id)) !== JSON.stringify(afterObjs.map((o) => o.id)) ||
      beforeObjs.length !== afterObjs.length
    ) {
      pushUndoSnapshot(beforeObjs);
    }
    isErasing = false;
    preGestureSnapshot = null;
    renderOverlay();
    return;
  }

  if (isCreatingShape && activeDraftObj) {
    if (activeDraftObj.shapeType !== 'line' && activeDraftObj.shapeType !== 'arrow') {
      if (activeDraftObj.width < 0) {
        activeDraftObj.x += activeDraftObj.width;
        activeDraftObj.width = Math.abs(activeDraftObj.width);
      }
      if (activeDraftObj.height < 0) {
        activeDraftObj.y += activeDraftObj.height;
        activeDraftObj.height = Math.abs(activeDraftObj.height);
      }
    }
    if (Math.abs(activeDraftObj.width) < 8 && Math.abs(activeDraftObj.height) < 8) {
      activeDraftObj.width = 90;
      activeDraftObj.height = 60;
    }
    selectedObjId = activeDraftObj.id;
    setActiveTool('select');
    syncUIWithSelection();
  }

  isDragging = false;
  isResizing = false;
  isDrawing = false;
  isCreatingShape = false;
  activeDraftObj = null;
  renderOverlay();
}

overlayCanvas.addEventListener('mouseleave', () => {
  pointerPos = null;
  if (activeTool === 'eraser') renderOverlay();
});

// Double-click text to edit inline directly on the canvas (no browser prompt dialog)
overlayCanvas.addEventListener('dblclick', (e) => {
  const { x, y } = getPointerCoords(e);
  const objs = getCurrentObjects();
  for (let i = objs.length - 1; i >= 0; i--) {
    const o = objs[i];
    if (o.type === 'text' && isPointInRect(x, y, o.x, o.y, o.width, o.height)) {
      isDragging = false;
      isResizing = false;
      setActiveTool('select');
      startInlineTextEdit(o, true);
      break;
    }
  }
});

overlayCanvas.addEventListener('mousedown', onPointerDown);
window.addEventListener('mousemove', onPointerMove);
window.addEventListener('mouseup', onPointerUp);

overlayCanvas.addEventListener('touchstart', onPointerDown, { passive: false });
window.addEventListener('touchmove', onPointerMove, { passive: false });
window.addEventListener('touchend', onPointerUp);

// Draw a single object onto any target 2D canvas context at given scale
function drawObjectToContext(targetCtx, obj, scale) {
  // Skip canvas draw while the live inline <textarea> is active over this text object
  if (targetCtx === ctx && obj.id === inlineEditingId) {
    return;
  }

  targetCtx.save();

  const baseAlpha = obj.opacity ?? 1;
  targetCtx.globalAlpha = obj._markedForErase ? baseAlpha * 0.25 : baseAlpha;

  if (obj.type === 'text') {
    const x = obj.x * scale;
    const y = obj.y * scale;
    const w = obj.width * scale;
    const h = obj.height * scale;
    const fontSize = obj.fontSize * scale;

    if (obj.hasFill) {
      targetCtx.fillStyle = obj.fillColor || '#FFE4DC';
      targetCtx.beginPath();
      targetCtx.roundRect(x, y, w, h, 4 * scale);
      targetCtx.fill();
    }

    targetCtx.font = `${fontSize}px "${obj.fontFamily}", sans-serif`;
    targetCtx.fillStyle = obj.color || '#1E1B18';
    targetCtx.textBaseline = 'top';

    const padX = 10 * scale;
    const padY = 6 * scale;
    const lines = (obj.text || '').split('\n');
    lines.forEach((line, i) => {
      targetCtx.fillText(line, x + padX, y + padY + i * fontSize * 1.25);
    });
  } else if (obj.type === 'draw') {
    if (obj.points.length > 1) {
      targetCtx.strokeStyle = obj.strokeColor;
      targetCtx.lineWidth = obj.strokeWidth * scale;
      targetCtx.lineCap = 'round';
      targetCtx.lineJoin = 'round';
      targetCtx.beginPath();
      targetCtx.moveTo(obj.points[0].x * scale, obj.points[0].y * scale);
      for (let i = 1; i < obj.points.length; i++) {
        targetCtx.lineTo(obj.points[i].x * scale, obj.points[i].y * scale);
      }
      targetCtx.stroke();
    }
  } else if (obj.type === 'image') {
    targetCtx.drawImage(
      obj.imgElement,
      obj.x * scale,
      obj.y * scale,
      obj.width * scale,
      obj.height * scale
    );
  } else if (obj.type === 'shape') {
    const x = obj.x * scale;
    const y = obj.y * scale;
    const w = obj.width * scale;
    const h = obj.height * scale;

    targetCtx.strokeStyle = obj.strokeColor;
    targetCtx.fillStyle = obj.fillColor || '#FFE4DC';
    targetCtx.lineWidth = obj.strokeWidth * scale;
    targetCtx.lineCap = 'round';
    targetCtx.lineJoin = 'round';

    if (obj.shapeType === 'rect') {
      if (obj.hasFill) targetCtx.fillRect(x, y, w, h);
      targetCtx.strokeRect(x, y, w, h);
    } else if (obj.shapeType === 'circle') {
      targetCtx.beginPath();
      targetCtx.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
      if (obj.hasFill) targetCtx.fill();
      targetCtx.stroke();
    } else if (obj.shapeType === 'triangle') {
      targetCtx.beginPath();
      targetCtx.moveTo(x + w / 2, y);
      targetCtx.lineTo(x + w, y + h);
      targetCtx.lineTo(x, y + h);
      targetCtx.closePath();
      if (obj.hasFill) targetCtx.fill();
      targetCtx.stroke();
    } else if (obj.shapeType === 'line') {
      targetCtx.beginPath();
      targetCtx.moveTo(x, y);
      targetCtx.lineTo(x + w, y + h);
      targetCtx.stroke();
    } else if (obj.shapeType === 'arrow') {
      const endX = x + w;
      const endY = y + h;
      const angle = Math.atan2(endY - y, endX - x);
      const headLen = Math.max(12 * scale, obj.strokeWidth * 3.5 * scale);

      targetCtx.beginPath();
      targetCtx.moveTo(x, y);
      targetCtx.lineTo(endX, endY);
      targetCtx.stroke();

      targetCtx.beginPath();
      targetCtx.moveTo(endX, endY);
      targetCtx.lineTo(
        endX - headLen * Math.cos(angle - Math.PI / 6),
        endY - headLen * Math.sin(angle - Math.PI / 6)
      );
      targetCtx.lineTo(
        endX - headLen * Math.cos(angle + Math.PI / 6),
        endY - headLen * Math.sin(angle + Math.PI / 6)
      );
      targetCtx.closePath();
      targetCtx.fillStyle = obj.strokeColor;
      targetCtx.fill();
    } else if (obj.shapeType === 'star') {
      const cx = x + w / 2;
      const cy = y + h / 2;
      const outerR = Math.min(Math.abs(w), Math.abs(h)) / 2;
      const innerR = outerR * 0.45;
      targetCtx.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? outerR : innerR;
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        const sx = cx + r * Math.cos(a);
        const sy = cy + r * Math.sin(a);
        if (i === 0) targetCtx.moveTo(sx, sy);
        else targetCtx.lineTo(sx, sy);
      }
      targetCtx.closePath();
      if (obj.hasFill) targetCtx.fill();
      targetCtx.stroke();
    }
  }

  targetCtx.restore();
}

// Render interactive overlay + selection handles + eraser cursor
function renderOverlay() {
  ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
  const objs = getCurrentObjects();

  objs.forEach((obj) => {
    drawObjectToContext(ctx, obj, renderScale);

    if (obj.id === selectedObjId && obj.id !== inlineEditingId) {
      ctx.save();
      const bx = Math.min(obj.x, obj.x + obj.width) * renderScale;
      const by = Math.min(obj.y, obj.y + obj.height) * renderScale;
      const bw = Math.abs(obj.width) * renderScale;
      const bh = Math.abs(obj.height) * renderScale;

      ctx.strokeStyle = '#FF6B4A';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(bx - 3, by - 3, bw + 6, bh + 6);
      ctx.setLineDash([]);

      if (obj.type !== 'draw') {
        ctx.fillStyle = '#FF6B4A';
        ctx.fillRect(bx + bw - 3, by + bh - 3, 10, 10);
      }
      ctx.restore();
    }
  });

  // Render live circular Eraser cursor when Eraser tool is active
  if (activeTool === 'eraser' && pointerPos) {
    const r = Math.max(8, Number(strokeWidthInput.value) * 2.2) * renderScale;
    ctx.save();
    ctx.beginPath();
    ctx.arc(pointerPos.x * renderScale, pointerPos.y * renderScale, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 107, 74, 0.14)';
    ctx.fill();
    ctx.strokeStyle = '#FF6B4A';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }
}

// Burn all edits into the final PDF and download
savePdfBtn.addEventListener('click', async () => {
  if (!pdfBytes) return;
  commitInlineEdit();

  hideAlert();
  savePdfBtn.disabled = true;
  const originalHtml = savePdfBtn.innerHTML;
  savePdfBtn.innerHTML = '<span>Saving PDF...</span>';

  try {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }

    const pdfDoc = await PDFLib.PDFDocument.load(pdfBytes);
    const pages = pdfDoc.getPages();

    for (let i = 0; i < pages.length; i++) {
      const pageNum = i + 1;
      const objs = pageObjects[pageNum];
      if (!objs || objs.length === 0) continue;

      const pdfPage = pages[i];
      const { width, height } = pdfPage.getSize();

      const exportScale = 3;
      const exportCanvas = document.createElement('canvas');
      exportCanvas.width = Math.round(width * exportScale);
      exportCanvas.height = Math.round(height * exportScale);
      const exportCtx = exportCanvas.getContext('2d');

      objs.forEach((obj) => drawObjectToContext(exportCtx, obj, exportScale));

      const pngDataUrl = exportCanvas.toDataURL('image/png');
      const pngImage = await pdfDoc.embedPng(pngDataUrl);

      pdfPage.drawImage(pngImage, {
        x: 0,
        y: 0,
        width,
        height
      });
    }

    const editedBytes = await pdfDoc.save();
    const rawName = outputFilenameInput.value.trim() || 'Live PDF-edited';
    const cleanName = rawName.endsWith('.pdf') ? rawName : `${rawName}.pdf`;

    downloadBlob(editedBytes, cleanName);
    showAlert(`Success! Downloaded "${cleanName}".`, 'success');
  } catch (err) {
    console.error(err);
    showAlert('Failed to save edited PDF. Please try again.');
  } finally {
    savePdfBtn.disabled = false;
    savePdfBtn.innerHTML = originalHtml;
    lucide.createIcons();
  }
});