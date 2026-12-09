import { formatFileSize, downloadBlob, setupDropzone } from '../core/utils.js';

pdfjsLib.GlobalWorkerOptions.workerSrc =
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const appendFileInput = document.getElementById('appendFileInput');
const workspaceSection = document.getElementById('workspaceSection');
const statusAlert = document.getElementById('statusAlert');

const fileNameLabel = document.getElementById('fileNameLabel');
const pageStatsLabel = document.getElementById('pageStatsLabel');
const renderProgress = document.getElementById('renderProgress');
const pagesGrid = document.getElementById('pagesGrid');

const addBlankPageBtn = document.getElementById('addBlankPageBtn');
const appendPdfBtn = document.getElementById('appendPdfBtn');
const reverseOrderBtn = document.getElementById('reverseOrderBtn');
const resetOrderBtn = document.getElementById('resetOrderBtn');
const changeFileBtn = document.getElementById('changeFileBtn');

const outputFilenameInput = document.getElementById('outputFilename');
const saveOrganizedBtn = document.getElementById('saveOrganizedBtn');

// State
let sourceBuffers = []; // Array of ArrayBuffers from loaded PDFs
let initialPagesSnapshot = []; // Initial state for Reset
let pageItems = []; // { uid, sourceIndex, pageIndex (-1 = blank), originalLabel, rotation, thumbnailUrl }
let draggedIndex = null;
let primaryFileName = 'document.pdf';

lucide.createIcons();
setupDropzone(dropzone, fileInput, (files) => loadPdfFile(files[0], true));

changeFileBtn.addEventListener('click', () => fileInput.click());
appendPdfBtn.addEventListener('click', () => appendFileInput.click());

appendFileInput.addEventListener('change', (e) => {
  if (e.target.files?.length) {
    loadPdfFile(e.target.files[0], false);
    appendFileInput.value = '';
  }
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

async function loadPdfFile(file, isInitial = true) {
  hideAlert();
  if (!file || (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf'))) {
    showAlert('Please select a valid .pdf file.');
    return;
  }

  try {
    const buffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: buffer.slice(0) });
    const pdfDoc = await loadingTask.promise;

    if (isInitial) {
      sourceBuffers = [];
      pageItems = [];
      primaryFileName = file.name;
      const baseName = file.name.replace(/\.pdf$/i, '');
      outputFilenameInput.value = `${baseName}-organized`;
      fileNameLabel.textContent = file.name;
      dropzone.classList.add('hidden');
      workspaceSection.classList.remove('hidden');
    }

    const sourceIndex = sourceBuffers.length;
    sourceBuffers.push(buffer);

    renderProgress.classList.remove('hidden');

    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
      renderProgress.textContent = `Rendering page ${pageNum} of ${pdfDoc.numPages}...`;
      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 0.38 });

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: ctx, viewport }).promise;

      pageItems.push({
        uid: crypto.randomUUID(),
        sourceIndex,
        pageIndex: pageNum - 1,
        originalLabel: isInitial ? `Orig. #${pageNum}` : `+ ${file.name.slice(0, 10)} #${pageNum}`,
        rotation: 0,
        thumbnailUrl: canvas.toDataURL('image/jpeg', 0.78)
      });
    }

    renderProgress.classList.add('hidden');

    if (isInitial) {
      initialPagesSnapshot = pageItems.map((item) => ({ ...item }));
    } else {
      fileNameLabel.textContent = `${primaryFileName} (+ ${sourceBuffers.length - 1} merged)`;
      showAlert(`Added ${pdfDoc.numPages} pages from "${file.name}".`, 'success');
    }

    renderGrid();
  } catch (err) {
    console.error(err);
    renderProgress.classList.add('hidden');
    showAlert('Unable to read this PDF. Make sure it is not password-protected or corrupted.');
  }
}

// Insert a Blank A4 Page at the end
addBlankPageBtn.addEventListener('click', () => {
  hideAlert();
  pageItems.push({
    uid: crypto.randomUUID(),
    sourceIndex: -1,
    pageIndex: -1,
    originalLabel: 'Blank Page',
    rotation: 0,
    thumbnailUrl: null
  });
  renderGrid();
});

// Reverse Page Order
reverseOrderBtn.addEventListener('click', () => {
  if (pageItems.length < 2) return;
  pageItems.reverse();
  renderGrid();
});

// Reset to Initial State
resetOrderBtn.addEventListener('click', () => {
  hideAlert();
  pageItems = initialPagesSnapshot.map((item) => ({
    ...item,
    uid: crypto.randomUUID()
  }));
  renderGrid();
});

function movePage(index, delta) {
  const target = index + delta;
  if (target < 0 || target >= pageItems.length) return;
  const temp = pageItems[index];
  pageItems[index] = pageItems[target];
  pageItems[target] = temp;
  renderGrid();
}

function rotatePage(index) {
  pageItems[index].rotation = (pageItems[index].rotation + 90) % 360;
  renderGrid();
}

function duplicatePage(index) {
  const copy = {
    ...pageItems[index],
    uid: crypto.randomUUID()
  };
  pageItems.splice(index + 1, 0, copy);
  renderGrid();
}

function deletePage(index) {
  pageItems.splice(index, 1);
  renderGrid();
}

function renderGrid() {
  pageStatsLabel.textContent = `${pageItems.length} ${pageItems.length === 1 ? 'page' : 'pages'} • Drag cards to reorder`;
  saveOrganizedBtn.disabled = pageItems.length === 0;

  if (pageItems.length === 0) {
    pagesGrid.innerHTML = `
      <div class="col-span-full bg-white rounded-2xl border border-stone-200 p-10 text-center text-stone-500">
        All pages were removed. Click <strong>+ Blank Page</strong>, <strong>+ Add PDF</strong>, or <strong>Reset</strong> to restore pages.
      </div>
    `;
    return;
  }

  pagesGrid.innerHTML = pageItems
    .map(
      (item, idx) => `
      <div draggable="true" data-index="${idx}" class="org-card bg-white rounded-2xl border border-stone-200 p-3 flex flex-col justify-between shadow-sm cursor-grab active:cursor-grabbing hover:border-coral transition select-none">
        <!-- Top Row: New Page Number + Quick Actions -->
        <div class="flex items-center justify-between mb-2">
          <span class="px-2 py-0.5 rounded-full bg-coral text-white text-[11px] font-bold">
            #${idx + 1}
          </span>
          <div class="flex items-center gap-0.5">
            <button data-rotate="${idx}" type="button" title="Rotate 90° clockwise" class="p-1.5 rounded-lg text-stone-500 hover:text-coral hover:bg-coral-light transition">
              <i data-lucide="rotate-cw" class="w-3.5 h-3.5"></i>
            </button>
            <button data-duplicate="${idx}" type="button" title="Duplicate page" class="p-1.5 rounded-lg text-stone-500 hover:text-coral hover:bg-coral-light transition">
              <i data-lucide="copy" class="w-3.5 h-3.5"></i>
            </button>
            <button data-delete="${idx}" type="button" title="Delete page" class="p-1.5 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50 transition">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </div>

        <!-- Thumbnail Preview -->
        <div class="w-full h-40 bg-stone-100 rounded-xl flex items-center justify-center overflow-hidden border border-stone-100 mb-2.5 pointer-events-none p-2">
          ${
            item.thumbnailUrl
              ? `<img src="${item.thumbnailUrl}" alt="Page ${idx + 1}" style="transform: rotate(${item.rotation}deg);" class="max-h-full max-w-full object-contain shadow-sm transition-transform duration-200" />`
              : `<div class="w-24 h-32 bg-white border border-dashed border-stone-300 rounded flex items-center justify-center text-[10px] font-semibold text-stone-400">BLANK</div>`
          }
        </div>

        <!-- Original Label & Rotation Indicator -->
        <div class="flex items-center justify-between text-[11px] text-stone-500 mb-2 px-0.5">
          <span class="truncate">${item.originalLabel}</span>
          ${item.rotation > 0 ? `<span class="font-bold text-coral">${item.rotation}°</span>` : ''}
        </div>

        <!-- Bottom Left / Right Reorder Buttons -->
        <div class="pt-2 border-t border-stone-100 flex items-center gap-1.5">
          <button data-left="${idx}" type="button" ${idx === 0 ? 'disabled' : ''} class="flex-1 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 disabled:opacity-30 text-xs font-semibold text-stone-700 flex items-center justify-center">
            <i data-lucide="chevron-left" class="w-3.5 h-3.5"></i>
          </button>
          <button data-right="${idx}" type="button" ${idx === pageItems.length - 1 ? 'disabled' : ''} class="flex-1 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 disabled:opacity-30 text-xs font-semibold text-stone-700 flex items-center justify-center">
            <i data-lucide="chevron-right" class="w-3.5 h-3.5"></i>
          </button>
        </div>
      </div>
    `
    )
    .join('');

  // Bind Drag-and-Drop Events
  pagesGrid.querySelectorAll('.org-card').forEach((card) => {
    card.addEventListener('dragstart', () => {
      draggedIndex = Number(card.dataset.index);
      card.classList.add('opacity-40', 'border-coral');
    });

    card.addEventListener('dragend', () => {
      draggedIndex = null;
      card.classList.remove('opacity-40', 'border-coral');
    });

    card.addEventListener('dragover', (e) => {
      e.preventDefault();
      card.classList.add('ring-2', 'ring-coral/40');
    });

    card.addEventListener('dragleave', () => {
      card.classList.remove('ring-2', 'ring-coral/40');
    });

    card.addEventListener('drop', (e) => {
      e.preventDefault();
      card.classList.remove('ring-2', 'ring-coral/40');
      const targetIndex = Number(card.dataset.index);
      if (draggedIndex !== null && draggedIndex !== targetIndex) {
        const [moved] = pageItems.splice(draggedIndex, 1);
        pageItems.splice(targetIndex, 0, moved);
        renderGrid();
      }
    });
  });

  // Bind Card Action Buttons
  pagesGrid.querySelectorAll('[data-rotate]').forEach((btn) =>
    btn.addEventListener('click', () => rotatePage(Number(btn.dataset.rotate)))
  );
  pagesGrid.querySelectorAll('[data-duplicate]').forEach((btn) =>
    btn.addEventListener('click', () => duplicatePage(Number(btn.dataset.duplicate)))
  );
  pagesGrid.querySelectorAll('[data-delete]').forEach((btn) =>
    btn.addEventListener('click', () => deletePage(Number(btn.dataset.delete)))
  );
  pagesGrid.querySelectorAll('[data-left]').forEach((btn) =>
    btn.addEventListener('click', () => movePage(Number(btn.dataset.left), -1))
  );
  pagesGrid.querySelectorAll('[data-right]').forEach((btn) =>
    btn.addEventListener('click', () => movePage(Number(btn.dataset.right), 1))
  );

  lucide.createIcons();
}

// Export Newly Organized PDF using pdf-lib
saveOrganizedBtn.addEventListener('click', async () => {
  if (pageItems.length === 0) return;

  hideAlert();
  saveOrganizedBtn.disabled = true;
  const originalHtml = saveOrganizedBtn.innerHTML;
  saveOrganizedBtn.innerHTML = '<span>Building PDF...</span>';

  try {
    const loadedPdfDocs = await Promise.all(
      sourceBuffers.map((buf) => PDFLib.PDFDocument.load(buf))
    );

    const outDoc = await PDFLib.PDFDocument.create();

    for (const item of pageItems) {
      if (item.pageIndex === -1) {
        // Match previous page size if available, otherwise standard A4
        let pageW = 595.28;
        let pageH = 841.89;
        if (outDoc.getPageCount() > 0) {
          const prev = outDoc.getPage(outDoc.getPageCount() - 1);
          const sz = prev.getSize();
          pageW = sz.width;
          pageH = sz.height;
        }
        outDoc.addPage([pageW, pageH]);
      } else {
        const srcDoc = loadedPdfDocs[item.sourceIndex];
        const [copiedPage] = await outDoc.copyPages(srcDoc, [item.pageIndex]);
        if (item.rotation !== 0) {
          const existingAngle = copiedPage.getRotation().angle;
          copiedPage.setRotation(PDFLib.degrees((existingAngle + item.rotation) % 360));
        }
        outDoc.addPage(copiedPage);
      }
    }

    const finalBytes = await outDoc.save();
    const rawName = outputFilenameInput.value.trim() || 'Live PDF-organized';
    const cleanName = rawName.endsWith('.pdf') ? rawName : `${rawName}.pdf`;

    downloadBlob(finalBytes, cleanName);
    showAlert(`Success! Downloaded "${cleanName}" (${pageItems.length} pages).`, 'success');
  } catch (err) {
    console.error(err);
    showAlert('Failed to generate organized PDF. Please try again.');
  } finally {
    saveOrganizedBtn.disabled = false;
    saveOrganizedBtn.innerHTML = originalHtml;
    lucide.createIcons();
  }
});