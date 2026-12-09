import { formatFileSize, downloadBlob, setupDropzone } from '../core/utils.js';

pdfjsLib.GlobalWorkerOptions.workerSrc =
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const workspaceSection = document.getElementById('workspaceSection');
const statusAlert = document.getElementById('statusAlert');
const fileNameLabel = document.getElementById('fileNameLabel');
const fileMetaLabel = document.getElementById('fileMetaLabel');
const changeFileBtn = document.getElementById('changeFileBtn');

const optionLabels = document.querySelectorAll('.compression-option');
const outputFilenameInput = document.getElementById('outputFilename');
const compressBtn = document.getElementById('compressBtn');

const progressWrapper = document.getElementById('progressWrapper');
const progressLabel = document.getElementById('progressLabel');
const progressPercent = document.getElementById('progressPercent');
const progressBar = document.getElementById('progressBar');

const resultCard = document.getElementById('resultCard');
const savedBadge = document.getElementById('savedBadge');
const savedPercentText = document.getElementById('savedPercentText');
const beforeSizeText = document.getElementById('beforeSizeText');
const afterSizeText = document.getElementById('afterSizeText');
const downloadAgainBtn = document.getElementById('downloadAgainBtn');

let currentFile = null;
let pdfBytes = null;
let totalPages = 0;
let lastCompressedBytes = null;
let lastCompressedFilename = 'Live PDF-compressed.pdf';

lucide.createIcons();
setupDropzone(dropzone, fileInput, handleFileSelected);

changeFileBtn.addEventListener('click', () => fileInput.click());

// Style active compression radio card
optionLabels.forEach((label) => {
  label.addEventListener('click', () => {
    optionLabels.forEach((el) => {
      el.classList.remove('border-coral', 'bg-coral-light/30');
      el.classList.add('border-stone-200', 'bg-white');
    });
    label.classList.remove('border-stone-200', 'bg-white');
    label.classList.add('border-coral', 'bg-coral-light/30');
    label.querySelector('input[type="radio"]').checked = true;
  });
});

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
  } else if (type === 'warning') {
    statusAlert.classList.add('bg-amber-50', 'text-amber-800', 'border-amber-200');
  } else {
    statusAlert.classList.add('bg-emerald-50', 'text-emerald-700', 'border-emerald-200');
  }
  statusAlert.textContent = message;
}

function hideAlert() {
  statusAlert.classList.add('hidden');
}

function updateProgress(current, total, text) {
  progressWrapper.classList.remove('hidden');
  const pct = Math.round((current / total) * 100);
  progressLabel.textContent = text;
  progressPercent.textContent = `${pct}%`;
  progressBar.style.width = `${pct}%`;
}

async function handleFileSelected(files) {
  hideAlert();
  resultCard.classList.add('hidden');
  progressWrapper.classList.add('hidden');

  const file = files[0];
  if (!file || (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf'))) {
    showAlert('Please select a valid .pdf file.');
    return;
  }

  try {
    currentFile = file;
    pdfBytes = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice(0) });
    const pdfDoc = await loadingTask.promise;
    totalPages = pdfDoc.numPages;

    const baseName = file.name.replace(/\.pdf$/i, '');
    outputFilenameInput.value = `${baseName}-compressed`;
    fileNameLabel.textContent = file.name;
    fileMetaLabel.textContent = `Original Size: ${formatFileSize(file.size)} • ${totalPages} ${totalPages === 1 ? 'page' : 'pages'}`;

    dropzone.classList.add('hidden');
    workspaceSection.classList.remove('hidden');
  } catch (err) {
    console.error(err);
    showAlert('Unable to load this PDF. Make sure it is not password-protected or corrupted.');
  }
}

// Lossless optimization using pdf-lib object streams & metadata cleanup
async function compressLossless(buffer) {
  updateProgress(1, 2, 'Optimizing PDF internal structure...');
  const srcDoc = await PDFLib.PDFDocument.load(buffer);
  const cleanDoc = await PDFLib.PDFDocument.create();
  const copiedPages = await cleanDoc.copyPages(srcDoc, srcDoc.getPageIndices());
  copiedPages.forEach((p) => cleanDoc.addPage(p));

  cleanDoc.setTitle('');
  cleanDoc.setAuthor('');
  cleanDoc.setSubject('');
  cleanDoc.setKeywords([]);
  cleanDoc.setProducer('Live PDF');
  cleanDoc.setCreator('Live PDF');

  updateProgress(2, 2, 'Finalizing lossless PDF...');
  return await cleanDoc.save({ useObjectStreams: true });
}

// Raster-based page compression via PDF.js + jsPDF
async function compressRaster(buffer, renderScale, jpegQuality) {
  const { jsPDF } = window.jspdf;
  const loadingTask = pdfjsLib.getDocument({ data: buffer.slice(0) });
  const pdfDoc = await loadingTask.promise;

  let outPdf = null;

  for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
    updateProgress(pageNum - 1, pdfDoc.numPages, `Compressing page ${pageNum} of ${pdfDoc.numPages}...`);

    const page = await pdfDoc.getPage(pageNum);
    const origViewport = page.getViewport({ scale: 1.0 });
    const renderViewport = page.getViewport({ scale: renderScale });

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    canvas.width = Math.floor(renderViewport.width);
    canvas.height = Math.floor(renderViewport.height);

    // Fill white background so transparent PDFs don't turn black in JPEG
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport: renderViewport }).promise;
    const imgData = canvas.toDataURL('image/jpeg', jpegQuality);

    const orientation = origViewport.width > origViewport.height ? 'l' : 'p';
    const pageFormat = [origViewport.width, origViewport.height];

    if (pageNum === 1) {
      outPdf = new jsPDF({
        orientation,
        unit: 'pt',
        format: pageFormat,
        compress: true
      });
    } else {
      outPdf.addPage(pageFormat, orientation);
    }

    outPdf.addImage(imgData, 'JPEG', 0, 0, origViewport.width, origViewport.height, undefined, 'FAST');
  }

  updateProgress(pdfDoc.numPages, pdfDoc.numPages, 'Packaging compressed PDF...');
  const arrayBuffer = outPdf.output('arraybuffer');
  return new Uint8Array(arrayBuffer);
}

compressBtn.addEventListener('click', async () => {
  if (!pdfBytes || !currentFile) return;

  hideAlert();
  resultCard.classList.add('hidden');
  compressBtn.disabled = true;
  const originalBtnHtml = compressBtn.innerHTML;
  compressBtn.innerHTML = '<span>Compressing...</span>';

  const selectedLevel = document.querySelector('input[name="compressionLevel"]:checked').value;

  try {
    let compressedBytes;
    if (selectedLevel === 'lossless') {
      compressedBytes = await compressLossless(pdfBytes);
    } else if (selectedLevel === 'extreme') {
      compressedBytes = await compressRaster(pdfBytes, 1.0, 0.45);
    } else {
      // Recommended balanced mode
      compressedBytes = await compressRaster(pdfBytes, 1.4, 0.68);
    }

    const rawName = outputFilenameInput.value.trim() || 'Live PDF-compressed';
    const cleanName = rawName.endsWith('.pdf') ? rawName : `${rawName}.pdf`;

    lastCompressedBytes = compressedBytes;
    lastCompressedFilename = cleanName;

    const originalSize = currentFile.size;
    const newSize = compressedBytes.byteLength;
    const diff = originalSize - newSize;
    const percentSaved = Math.round((diff / originalSize) * 100);

    beforeSizeText.textContent = formatFileSize(originalSize);
    afterSizeText.textContent = formatFileSize(newSize);

    if (percentSaved > 0) {
      savedBadge.className =
        'w-16 h-16 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex flex-col items-center justify-center shrink-0';
      savedPercentText.textContent = `-${percentSaved}%`;
      showAlert(`Reduced file size by ${percentSaved}% (${formatFileSize(diff)} saved)!`, 'success');
    } else {
      savedBadge.className =
        'w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex flex-col items-center justify-center shrink-0';
      savedPercentText.textContent = '0%';
      showAlert(
        'This PDF is already tightly optimized. Try "Extreme" mode if you need a smaller file.',
        'warning'
      );
    }

    resultCard.classList.remove('hidden');
    downloadBlob(compressedBytes, cleanName);
  } catch (err) {
    console.error(err);
    showAlert('Failed to compress PDF. Please ensure the file is valid and unencrypted.');
  } finally {
    compressBtn.disabled = false;
    compressBtn.innerHTML = originalBtnHtml;
    lucide.createIcons();
  }
});

downloadAgainBtn.addEventListener('click', () => {
  if (lastCompressedBytes) {
    downloadBlob(lastCompressedBytes, lastCompressedFilename);
  }
});