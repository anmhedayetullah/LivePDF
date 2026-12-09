import { formatFileSize, downloadBlob, setupDropzone } from '../core/utils.js';

pdfjsLib.GlobalWorkerOptions.workerSrc =
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const workspaceSection = document.getElementById('workspaceSection');
const fileGrid = document.getElementById('fileGrid');
const fileCountLabel = document.getElementById('fileCountLabel');
const totalPagesLabel = document.getElementById('totalPagesLabel');
const addMoreBtn = document.getElementById('addMoreBtn');
const clearAllBtn = document.getElementById('clearAllBtn');
const mergeBtn = document.getElementById('mergeBtn');
const outputFilenameInput = document.getElementById('outputFilename');
const statusAlert = document.getElementById('statusAlert');

let pdfItems = [];
let draggedIndex = null;

lucide.createIcons();
setupDropzone(dropzone, fileInput, handleFilesAdded);

addMoreBtn.addEventListener('click', () => fileInput.click());
clearAllBtn.addEventListener('click', () => {
  pdfItems = [];
  hideAlert();
  renderWorkspace();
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

async function extractPdfMetadata(file) {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer.slice(0) });
  const pdfDoc = await loadingTask.promise;
  const pageCount = pdfDoc.numPages;

  const page = await pdfDoc.getPage(1);
  const viewport = page.getViewport({ scale: 0.45 });
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  canvas.width = viewport.width;
  canvas.height = viewport.height;

  await page.render({ canvasContext: ctx, viewport }).promise;
  const thumbnailUrl = canvas.toDataURL('image/jpeg', 0.8);

  return { pageCount, thumbnailUrl };
}

async function handleFilesAdded(files) {
  hideAlert();
  const validPdfs = files.filter(
    (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
  );

  if (validPdfs.length !== files.length) {
    showAlert('Some non-PDF files were skipped. Only .pdf files are supported.');
  }

  for (const file of validPdfs) {
    try {
      const { pageCount, thumbnailUrl } = await extractPdfMetadata(file);
      pdfItems.push({
        id: crypto.randomUUID(),
        file,
        name: file.name,
        size: file.size,
        pageCount,
        thumbnailUrl
      });
    } catch (err) {
      console.error(err);
      showAlert(`Could not preview "${file.name}". It may be corrupted or password-protected.`);
    }
  }

  renderWorkspace();
}

function moveItem(index, direction) {
  const targetIndex = index + direction;
  if (targetIndex < 0 || targetIndex >= pdfItems.length) return;
  const temp = pdfItems[index];
  pdfItems[index] = pdfItems[targetIndex];
  pdfItems[targetIndex] = temp;
  renderWorkspace();
}

function removeItem(id) {
  pdfItems = pdfItems.filter((item) => item.id !== id);
  renderWorkspace();
}

function renderWorkspace() {
  if (pdfItems.length === 0) {
    workspaceSection.classList.add('hidden');
    dropzone.classList.remove('hidden');
    return;
  }

  dropzone.classList.add('hidden');
  workspaceSection.classList.remove('hidden');

  const totalPages = pdfItems.reduce((sum, item) => sum + item.pageCount, 0);
  fileCountLabel.textContent = `${pdfItems.length} ${pdfItems.length === 1 ? 'file' : 'files'}`;
  totalPagesLabel.textContent = `${totalPages} ${totalPages === 1 ? 'page' : 'pages'}`;

  fileGrid.innerHTML = pdfItems.map((item, idx) => `
    <div draggable="true" data-index="${idx}" class="pdf-card bg-white rounded-2xl border border-stone-200 p-3.5 flex flex-col justify-between shadow-sm relative cursor-grab active:cursor-grabbing transition">
      <div class="flex items-center justify-between mb-2.5">
        <span class="w-6 h-6 rounded-full bg-coral text-white text-xs font-bold flex items-center justify-center">
          ${idx + 1}
        </span>
        <button data-remove="${item.id}" type="button" title="Remove file" class="text-stone-400 hover:text-red-500 p-1 rounded-lg transition">
          <i data-lucide="x" class="w-4 h-4"></i>
        </button>
      </div>

      <div class="bg-stone-100 rounded-xl h-44 flex items-center justify-center overflow-hidden border border-stone-100 mb-3 pointer-events-none">
        <img src="${item.thumbnailUrl}" alt="${item.name}" class="max-h-full max-w-full object-contain shadow-sm" />
      </div>

      <div>
        <p class="text-sm font-semibold text-stone-900 truncate" title="${item.name}">${item.name}</p>
        <p class="text-xs text-stone-500 mt-0.5">${item.pageCount} ${item.pageCount === 1 ? 'page' : 'pages'} • ${formatFileSize(item.size)}</p>
      </div>

      <div class="mt-3 pt-2.5 border-t border-stone-100 flex items-center justify-between gap-2">
        <button data-move-left="${idx}" type="button" ${idx === 0 ? 'disabled' : ''} class="flex-1 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 disabled:opacity-30 text-xs font-medium text-stone-700 flex items-center justify-center gap-1">
          <i data-lucide="chevron-left" class="w-3.5 h-3.5"></i> Left
        </button>
        <button data-move-right="${idx}" type="button" ${idx === pdfItems.length - 1 ? 'disabled' : ''} class="flex-1 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 disabled:opacity-30 text-xs font-medium text-stone-700 flex items-center justify-center gap-1">
          Right <i data-lucide="chevron-right" class="w-3.5 h-3.5"></i>
        </button>
      </div>
    </div>
  `).join('');

  // Card reorder drag-and-drop events
  fileGrid.querySelectorAll('.pdf-card').forEach((card) => {
    card.addEventListener('dragstart', () => {
      draggedIndex = Number(card.dataset.index);
      card.classList.add('pdf-card-dragging');
    });

    card.addEventListener('dragend', () => {
      draggedIndex = null;
      card.classList.remove('pdf-card-dragging');
    });

    card.addEventListener('dragover', (e) => {
      e.preventDefault();
      card.classList.add('border-coral');
    });

    card.addEventListener('dragleave', () => {
      card.classList.remove('border-coral');
    });

    card.addEventListener('drop', (e) => {
      e.preventDefault();
      card.classList.remove('border-coral');
      const targetIndex = Number(card.dataset.index);
      if (draggedIndex !== null && draggedIndex !== targetIndex) {
        const [movedItem] = pdfItems.splice(draggedIndex, 1);
        pdfItems.splice(targetIndex, 0, movedItem);
        renderWorkspace();
      }
    });
  });

  fileGrid.querySelectorAll('[data-remove]').forEach((btn) =>
    btn.addEventListener('click', () => removeItem(btn.dataset.remove))
  );
  fileGrid.querySelectorAll('[data-move-left]').forEach((btn) =>
    btn.addEventListener('click', () => moveItem(Number(btn.dataset.moveLeft), -1))
  );
  fileGrid.querySelectorAll('[data-move-right]').forEach((btn) =>
    btn.addEventListener('click', () => moveItem(Number(btn.dataset.moveRight), 1))
  );

  lucide.createIcons();
}

mergeBtn.addEventListener('click', async () => {
  if (pdfItems.length < 2) {
    showAlert('Please add at least 2 PDF files to merge.');
    return;
  }

  hideAlert();
  mergeBtn.disabled = true;
  const originalText = mergeBtn.innerHTML;
  mergeBtn.innerHTML = '<span>Merging PDFs...</span>';

  try {
    const mergedPdf = await PDFLib.PDFDocument.create();

    for (const item of pdfItems) {
      const bytes = await item.file.arrayBuffer();
      const srcDoc = await PDFLib.PDFDocument.load(bytes);
      const copiedPages = await mergedPdf.copyPages(srcDoc, srcDoc.getPageIndices());
      copiedPages.forEach((page) => mergedPdf.addPage(page));
    }

    const mergedBytes = await mergedPdf.save();
    const rawName = outputFilenameInput.value.trim() || 'Live PDF-merged';
    const cleanName = rawName.endsWith('.pdf') ? rawName : `${rawName}.pdf`;

    downloadBlob(mergedBytes, cleanName);
    showAlert(`Success! "${cleanName}" has been downloaded.`, 'success');
  } catch (err) {
    console.error(err);
    showAlert('Failed to merge PDFs. Make sure none of the files are password-protected.');
  } finally {
    mergeBtn.disabled = false;
    mergeBtn.innerHTML = originalText;
    lucide.createIcons();
  }
});