import { downloadBlob } from '../core/utils.js';

// DOM Elements
const dropzone = document.getElementById('dropzone');
const selectFileBtn = document.getElementById('selectFileBtn');
const fileInput = document.getElementById('fileInput');
const workspaceSection = document.getElementById('workspaceSection');
const statusAlert = document.getElementById('statusAlert');
const addMoreFilesBtn = document.getElementById('addMoreFilesBtn');
const clearAllBtn = document.getElementById('clearAllBtn');

const docSummaryLabel = document.getElementById('docSummaryLabel');
const fileQueueList = document.getElementById('fileQueueList');
const previewFileBadge = document.getElementById('previewFileBadge');
const docPreviewArea = document.getElementById('docPreviewArea');

const pageSizeSelect = document.getElementById('pageSizeSelect');
const orientPortraitBtn = document.getElementById('orientPortraitBtn');
const orientLandscapeBtn = document.getElementById('orientLandscapeBtn');
const marginSelect = document.getElementById('marginSelect');
const bodyFontSizeInput = document.getElementById('bodyFontSizeInput');
const bodyFontSizeVal = document.getElementById('bodyFontSizeVal');
const addPageNumbersCheck = document.getElementById('addPageNumbersCheck');
const pageBreakPerDocCheck = document.getElementById('pageBreakPerDocCheck');

const outputFilenameInput = document.getElementById('outputFilename');
const convertToPdfBtn = document.getElementById('convertToPdfBtn');

// State
let orientation = 'portrait'; // 'portrait' | 'landscape'
let docQueue = [];
let activePreviewId = null;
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

// Dropzone & File Picker Events
selectFileBtn.addEventListener('click', (e) => {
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

addMoreFilesBtn.addEventListener('click', () => {
  if (!isBusy) fileInput.click();
});

clearAllBtn.addEventListener('click', () => {
  if (isBusy) return;
  docQueue = [];
  activePreviewId = null;
  hideAlert();
  workspaceSection.classList.add('hidden');
  dropzone.classList.remove('hidden');
});

bodyFontSizeInput.addEventListener('input', () => {
  bodyFontSizeVal.textContent = `${bodyFontSizeInput.value} pt`;
});

function setOrientation(mode) {
  orientation = mode;
  if (mode === 'portrait') {
    orientPortraitBtn.className = 'py-2.5 px-3 rounded-xl border-2 border-coral bg-coral-light text-coral text-xs font-extrabold transition';
    orientLandscapeBtn.className = 'py-2.5 px-3 rounded-xl border border-stone-200 hover:border-coral text-stone-700 text-xs font-bold transition';
  } else {
    orientLandscapeBtn.className = 'py-2.5 px-3 rounded-xl border-2 border-coral bg-coral-light text-coral text-xs font-extrabold transition';
    orientPortraitBtn.className = 'py-2.5 px-3 rounded-xl border border-stone-200 hover:border-coral text-stone-700 text-xs font-bold transition';
  }
}

orientPortraitBtn.addEventListener('click', () => setOrientation('portrait'));
orientLandscapeBtn.addEventListener('click', () => setOrientation('landscape'));

function escapeHtml(str) {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function formatBytes(bytes) {
  if (!bytes) return '0 KB';
  const kb = bytes / 1024;
  return kb < 1024 ? `${kb.toFixed(1)} KB` : `${(kb / 1024).toFixed(2)} MB`;
}

function countWordsInBlocks(blocks) {
  let count = 0;
  for (const b of blocks || []) {
    if (b.type === 'tr') {
      const joined = (b.cells || []).join(' ');
      count += joined.trim().split(/\s+/).filter(Boolean).length;
    } else if (b.text) {
      count += b.text.trim().split(/\s+/).filter(Boolean).length;
    }
  }
  return count;
}

function extractBlocksFromHtml(htmlString) {
  const container = document.createElement('div');
  container.innerHTML = htmlString || '';
  const blocks = [];

  function walk(node) {
    for (const el of node.children || []) {
      const tag = el.tagName.toLowerCase();
      if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
        const text = (el.textContent || '').trim();
        if (text) blocks.push({ type: tag, text });
      } else if (tag === 'p') {
        const text = (el.textContent || '').trim();
        if (text) blocks.push({ type: 'p', text });
      } else if (tag === 'ul' || tag === 'ol') {
        const isOrdered = tag === 'ol';
        const items = Array.from(el.querySelectorAll('li'));
        items.forEach((li, idx) => {
          const text = (li.textContent || '').trim();
          if (text) {
            blocks.push({
              type: 'li',
              prefix: isOrdered ? `${idx + 1}.` : '•',
              text
            });
          }
        });
      } else if (tag === 'table') {
        const rows = Array.from(el.querySelectorAll('tr'));
        rows.forEach((tr) => {
          const cells = Array.from(tr.querySelectorAll('th, td')).map((c) =>
            (c.textContent || '').trim()
          );
          if (cells.some(Boolean)) {
            blocks.push({ type: 'tr', cells });
          }
        });
      } else {
        walk(el);
      }
    }
  }

  walk(container);
  return blocks;
}

function moveDoc(index, delta) {
  const target = index + delta;
  if (target < 0 || target >= docQueue.length) return;
  const temp = docQueue[index];
  docQueue[index] = docQueue[target];
  docQueue[target] = temp;
  renderQueueAndPreview();
}

function removeDoc(id) {
  docQueue = docQueue.filter((d) => d.id !== id);
  if (!docQueue.length) {
    activePreviewId = null;
    workspaceSection.classList.add('hidden');
    dropzone.classList.remove('hidden');
    return;
  }
  if (activePreviewId === id) {
    activePreviewId = docQueue[0].id;
  }
  renderQueueAndPreview();
}

function renderQueueAndPreview() {
  const totalWords = docQueue.reduce((sum, d) => sum + d.wordCount, 0);
  docSummaryLabel.textContent = `${docQueue.length} ${docQueue.length === 1 ? 'file' : 'files'} • ${totalWords} words`;

  fileQueueList.innerHTML = docQueue
    .map((item, idx) => {
      const isSelected = item.id === activePreviewId;
      return `
        <div
          data-select-id="${item.id}"
          class="queue-item flex items-center justify-between gap-3 p-3 rounded-2xl border cursor-pointer transition ${
            isSelected ? 'bg-coral-light/60 border-coral' : 'bg-stone-50 border-stone-200/80 hover:border-stone-300'
          }"
        >
          <div class="min-w-0 flex items-center gap-3">
            <span class="w-6 h-6 rounded-lg bg-white border border-stone-200 text-xs font-bold text-stone-700 flex items-center justify-center shrink-0">
              ${idx + 1}
            </span>
            <div class="min-w-0">
              <p class="text-xs sm:text-sm font-bold text-stone-900 truncate">${escapeHtml(item.name)}</p>
              <p class="text-[11px] text-stone-500">${formatBytes(item.size)} • ${item.wordCount} words</p>
            </div>
          </div>
          <div class="flex items-center gap-1 shrink-0" onclick="event.stopPropagation()">
            <button type="button" data-move-up="${idx}" ${idx === 0 ? 'disabled' : ''} class="move-up-btn p-1.5 rounded-lg bg-white border border-stone-200 text-stone-600 hover:text-coral disabled:opacity-30" title="Move up">
              <i data-lucide="chevron-up" class="w-3.5 h-3.5"></i>
            </button>
            <button type="button" data-move-down="${idx}" ${idx === docQueue.length - 1 ? 'disabled' : ''} class="move-down-btn p-1.5 rounded-lg bg-white border border-stone-200 text-stone-600 hover:text-coral disabled:opacity-30" title="Move down">
              <i data-lucide="chevron-down" class="w-3.5 h-3.5"></i>
            </button>
            <button type="button" data-remove-id="${item.id}" class="remove-doc-btn p-1.5 rounded-lg bg-white border border-stone-200 text-stone-500 hover:text-red-600" title="Remove">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </div>
      `;
    })
    .join('');

  fileQueueList.querySelectorAll('.queue-item').forEach((el) => {
    el.addEventListener('click', () => {
      activePreviewId = el.dataset.selectId;
      renderQueueAndPreview();
    });
  });

  fileQueueList.querySelectorAll('.move-up-btn').forEach((btn) => {
    btn.addEventListener('click', () => moveDoc(Number(btn.dataset.moveUp), -1));
  });

  fileQueueList.querySelectorAll('.move-down-btn').forEach((btn) => {
    btn.addEventListener('click', () => moveDoc(Number(btn.dataset.moveDown), 1));
  });

  fileQueueList.querySelectorAll('.remove-doc-btn').forEach((btn) => {
    btn.addEventListener('click', () => removeDoc(btn.dataset.removeId));
  });

  const activeDoc = docQueue.find((d) => d.id === activePreviewId) || docQueue[0];
  if (activeDoc) {
    previewFileBadge.textContent = activeDoc.name;
    if (!activeDoc.blocks.length) {
      docPreviewArea.innerHTML = '<p class="text-stone-400 italic">No readable text found in this document.</p>';
    } else {
      docPreviewArea.innerHTML = activeDoc.blocks
        .map((b) => {
          if (b.type === 'tr') {
            const tds = (b.cells || [])
              .map((c) => `<td class="border border-stone-300 px-2.5 py-1 text-xs">${escapeHtml(c)}</td>`)
              .join('');
            return `<table class="w-full border-collapse bg-white"><tr>${tds}</tr></table>`;
          }
          if (b.type === 'h1') return `<h3 class="text-base font-extrabold text-stone-900 pt-1">${escapeHtml(b.text)}</h3>`;
          if (b.type === 'h2') return `<h4 class="text-sm font-bold text-stone-900 pt-1">${escapeHtml(b.text)}</h4>`;
          if (b.type === 'h3') return `<h5 class="text-xs font-bold text-stone-800 uppercase tracking-wide pt-1">${escapeHtml(b.text)}</h5>`;
          if (b.type === 'li') {
            return `<div class="pl-3 flex gap-2 text-xs sm:text-sm"><span class="font-bold text-coral">${escapeHtml(b.prefix || '•')}</span><span>${escapeHtml(b.text)}</span></div>`;
          }
          return `<p class="text-xs sm:text-sm text-stone-700">${escapeHtml(b.text)}</p>`;
        })
        .join('');
    }
  }

  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

async function handleFilesSelected(files) {
  if (isBusy) return;

  if (!window.mammoth || typeof window.mammoth.convertToHtml !== 'function') {
    showAlert('Word parser (mammoth) did not load. Please check your internet connection and refresh the page.');
    return;
  }

  showAlert(`Reading ${files.length} Word file(s)...`, 'info');

  const validFiles = files.filter(
    (f) => f && (f.name.toLowerCase().endsWith('.docx') || f.type.includes('wordprocessingml'))
  );

  if (!validFiles.length) {
    showAlert('Please select a valid .docx Word file (older binary .doc files are not supported).');
    return;
  }

  isBusy = true;
  let addedAny = false;

  try {
    for (const file of validFiles) {
      const arrayBuffer = await file.arrayBuffer();
      const result = await window.mammoth.convertToHtml({ arrayBuffer });
      const blocks = extractBlocksFromHtml(result.value || '');
      const wordCount = countWordsInBlocks(blocks);
      const entry = {
        id: makeId(),
        name: file.name,
        size: file.size,
        blocks,
        wordCount
      };
      docQueue.push(entry);
      if (!activePreviewId) activePreviewId = entry.id;
      addedAny = true;
    }

    if (addedAny) {
      if (docQueue.length === 1 && (!outputFilenameInput.value || outputFilenameInput.value === 'Live PDF-word-to-pdf')) {
        outputFilenameInput.value = docQueue[0].name.replace(/\.docx$/i, '');
      }
      hideAlert();
      dropzone.classList.add('hidden');
      workspaceSection.classList.remove('hidden');
      renderQueueAndPreview();
    }
  } catch (err) {
    console.error(err);
    showAlert(`Could not read "${validFiles[0]?.name || 'file'}". Make sure it is a valid .docx document.`);
  } finally {
    isBusy = false;
  }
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

convertToPdfBtn.addEventListener('click', async () => {
  if (!docQueue.length || isBusy) return;

  hideAlert();
  isBusy = true;
  convertToPdfBtn.disabled = true;
  const origHtml = convertToPdfBtn.innerHTML;
  convertToPdfBtn.innerHTML = '<span>Converting to PDF...</span>';

  try {
    const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
    const pdfDoc = await PDFDocument.create();
    const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const { pageWidth, pageHeight } = getPageDimensions(pageSizeSelect.value, orientation);
    const margin = Number(marginSelect.value) || 54;
    const baseSize = Number(bodyFontSizeInput.value) || 11;
    const contentWidth = pageWidth - margin * 2;
    const bottomLimit = margin + 24;

    let page = pdfDoc.addPage([pageWidth, pageHeight]);
    let cursorY = pageHeight - margin;
    let hasContentOnCurrentPage = false;

    function addFreshPage() {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      cursorY = pageHeight - margin;
      hasContentOnCurrentPage = false;
    }

    function ensureSpace(neededHeight) {
      if (cursorY - neededHeight < bottomLimit) {
        addFreshPage();
      }
    }

    for (let dIdx = 0; dIdx < docQueue.length; dIdx++) {
      const docItem = docQueue[dIdx];
      if (dIdx > 0 && pageBreakPerDocCheck.checked && hasContentOnCurrentPage) {
        addFreshPage();
      }

      for (const block of docItem.blocks || []) {
        if (block.type === 'h1' || block.type === 'h2' || block.type === 'h3') {
          const size = block.type === 'h1' ? baseSize + 7 : block.type === 'h2' ? baseSize + 4 : baseSize + 2;
          const lineHeight = size * 1.35;
          const lines = wrapTextToWidth(toWinAnsiSafe(block.text), boldFont, size, contentWidth);

          cursorY -= baseSize * 0.45;
          for (const line of lines) {
            ensureSpace(lineHeight);
            page.drawText(line, {
              x: margin,
              y: cursorY - size,
              size,
              font: boldFont,
              color: rgb(0.11, 0.1, 0.09)
            });
            cursorY -= lineHeight;
            hasContentOnCurrentPage = true;
          }
          cursorY -= baseSize * 0.35;
        } else if (block.type === 'li') {
          const size = baseSize;
          const lineHeight = size * 1.4;
          const indent = 18;
          const prefix = toWinAnsiSafe(block.prefix || '*');
          const lines = wrapTextToWidth(toWinAnsiSafe(block.text), regularFont, size, contentWidth - indent);

          lines.forEach((line, idx) => {
            ensureSpace(lineHeight);
            if (idx === 0) {
              page.drawText(prefix, {
                x: margin,
                y: cursorY - size,
                size,
                font: boldFont,
                color: rgb(1, 0.42, 0.29)
              });
            }
            page.drawText(line, {
              x: margin + indent,
              y: cursorY - size,
              size,
              font: regularFont,
              color: rgb(0.2, 0.19, 0.18)
            });
            cursorY -= lineHeight;
            hasContentOnCurrentPage = true;
          });
          cursorY -= size * 0.2;
        } else if (block.type === 'tr') {
          const cells = (block.cells || []).map(toWinAnsiSafe);
          const colCount = Math.max(1, cells.length);
          const colWidth = contentWidth / colCount;
          const cellPad = 6;
          const size = Math.max(9, baseSize - 1);
          const lineHeight = size * 1.3;

          const wrappedCols = cells.map((c) =>
            wrapTextToWidth(c, regularFont, size, Math.max(20, colWidth - cellPad * 2))
          );
          const maxLines = Math.max(1, ...wrappedCols.map((arr) => arr.length));
          const rowHeight = maxLines * lineHeight + cellPad * 2;

          ensureSpace(rowHeight);

          for (let c = 0; c < colCount; c++) {
            const cellX = margin + c * colWidth;
            page.drawRectangle({
              x: cellX,
              y: cursorY - rowHeight,
              width: colWidth,
              height: rowHeight,
              borderColor: rgb(0.82, 0.8, 0.78),
              borderWidth: 0.75
            });

            const cLines = wrappedCols[c] || [''];
            cLines.forEach((line, lIdx) => {
              page.drawText(line, {
                x: cellX + cellPad,
                y: cursorY - cellPad - (lIdx + 1) * lineHeight + (lineHeight - size) * 0.5,
                size,
                font: regularFont,
                color: rgb(0.2, 0.19, 0.18)
              });
            });
          }
          cursorY -= rowHeight + 4;
          hasContentOnCurrentPage = true;
        } else {
          const size = baseSize;
          const lineHeight = size * 1.45;
          const lines = wrapTextToWidth(toWinAnsiSafe(block.text), regularFont, size, contentWidth);

          for (const line of lines) {
            ensureSpace(lineHeight);
            page.drawText(line, {
              x: margin,
              y: cursorY - size,
              size,
              font: regularFont,
              color: rgb(0.2, 0.19, 0.18)
            });
            cursorY -= lineHeight;
            hasContentOnCurrentPage = true;
          }
          cursorY -= size * 0.55;
        }
      }
    }

    if (addPageNumbersCheck.checked) {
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
    const rawName = outputFilenameInput.value.trim() || 'Live PDF-word-to-pdf';
    const cleanName = rawName.endsWith('.pdf') ? rawName : `${rawName}.pdf`;

    downloadBlob(pdfBytes, cleanName);
    showAlert(`Success! Converted and downloaded "${cleanName}".`, 'success');
  } catch (err) {
    console.error(err);
    showAlert('Failed to convert Word file to PDF. Please try again.');
  } finally {
    isBusy = false;
    convertToPdfBtn.disabled = false;
    convertToPdfBtn.innerHTML = origHtml;
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }
});