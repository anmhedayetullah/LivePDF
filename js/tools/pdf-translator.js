import * as pdfjsLib from 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
import { downloadBlob } from '../core/utils.js';

pdfjsLib.GlobalWorkerOptions.workerSrc =
  'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';

// DOM Elements
const statusAlert = document.getElementById('statusAlert');
const dropZone = document.getElementById('dropZone');
const pdfFileInput = document.getElementById('pdfFileInput');
const selectedFileLabel = document.getElementById('selectedFileLabel');
const pageInfoLabel = document.getElementById('pageInfoLabel');

const sourceLangSelect = document.getElementById('sourceLangSelect');
const targetLangSelect = document.getElementById('targetLangSelect');
const swapLangBtn = document.getElementById('swapLangBtn');
const translateBtn = document.getElementById('translateBtn');

const progressWrap = document.getElementById('progressWrap');
const progressText = document.getElementById('progressText');
const progressPct = document.getElementById('progressPct');
const progressBar = document.getElementById('progressBar');

const sourceTextArea = document.getElementById('sourceTextArea');
const translatedTextArea = document.getElementById('translatedTextArea');
const translatedStatsLabel = document.getElementById('translatedStatsLabel');
const copySourceBtn = document.getElementById('copySourceBtn');
const copyTranslatedBtn = document.getElementById('copyTranslatedBtn');
const downloadTranslatedTxtBtn = document.getElementById('downloadTranslatedTxtBtn');
const downloadTranslatedPdfBtn = document.getElementById('downloadTranslatedPdfBtn');

let currentBaseName = 'translated-document';
let isBusy = false;

function refreshIcons() {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

refreshIcons();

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

function setProgress(pct, label) {
  progressWrap.classList.remove('hidden');
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  progressBar.style.width = `${clamped}%`;
  progressPct.textContent = `${clamped}%`;
  if (label) progressText.textContent = label;
}

function resetProgress() {
  progressWrap.classList.add('hidden');
  progressBar.style.width = '0%';
  progressPct.textContent = '0%';
}

function updateTranslatedStats() {
  const txt = (translatedTextArea.value || '').trim();
  const words = txt ? txt.split(/\s+/).length : 0;
  translatedStatsLabel.textContent = `${words} ${words === 1 ? 'word' : 'words'} • ${txt.length} characters`;
}

translatedTextArea.addEventListener('input', updateTranslatedStats);

// Swap source & target language
swapLangBtn.addEventListener('click', () => {
  const s = sourceLangSelect.value;
  sourceLangSelect.value = targetLangSelect.value;
  targetLangSelect.value = s;
});

// PDF File Selection & Text Extraction via pdf.js
dropZone.addEventListener('click', () => {
  if (!isBusy) pdfFileInput.click();
});

dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropZone.classList.add('border-coral', 'bg-coral-light/30');
});

dropZone.addEventListener('dragleave', () => {
  dropZone.classList.remove('border-coral', 'bg-coral-light/30');
});

dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('border-coral', 'bg-coral-light/30');
  const file = e.dataTransfer?.files?.[0];
  if (file) handlePdfUpload(file);
});

pdfFileInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (file) handlePdfUpload(file);
});

async function extractTextFromPdf(arrayBuffer) {
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;
  const pageTexts = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    let line = '';
    const lines = [];

    for (const item of content.items) {
      if (!('str' in item)) continue;
      line += item.str;
      if (item.hasEOL) {
        lines.push(line.trim());
        line = '';
      }
    }
    if (line.trim()) lines.push(line.trim());

    pageTexts.push(`--- Page ${p} ---\n${lines.filter(Boolean).join('\n')}`);
  }

  return { numPages: pdf.numPages, text: pageTexts.join('\n\n') };
}

async function handlePdfUpload(file) {
  if (isBusy) return;
  hideAlert();

  if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
    showAlert('Please choose a valid .pdf file.');
    return;
  }

  isBusy = true;
  selectedFileLabel.textContent = file.name;
  currentBaseName = file.name.replace(/\.pdf$/i, '') || 'translated-document';
  pageInfoLabel.textContent = 'Extracting text from PDF...';

  try {
    const buf = await file.arrayBuffer();
    const { numPages, text } = await extractTextFromPdf(buf);
    sourceTextArea.value = text.trim();
    pageInfoLabel.textContent = `${numPages} ${numPages === 1 ? 'page' : 'pages'} extracted`;
    if (!text.trim()) {
      showAlert('No selectable text was found in this PDF (it may be a scanned/image PDF). You can still paste text into the left box to translate.');
    }
  } catch (err) {
    console.error(err);
    pageInfoLabel.textContent = 'Extraction failed';
    showAlert('Could not read text from this PDF.');
  } finally {
    isBusy = false;
  }
}

// Split long text into chunks under ~420 chars for MyMemory GET endpoint
function splitIntoChunks(text, maxLen = 420) {
  const paragraphs = String(text || '').split(/\n+/);
  const chunks = [];

  for (const para of paragraphs) {
    const clean = para.trim();
    if (!clean) continue;
    if (clean.length <= maxLen) {
      chunks.push(clean);
      continue;
    }

    const sentences = clean.match(/[^.!?।]+[.!?।]*\s*/g) || [clean];
    let current = '';
    for (const seg of sentences) {
      const s = seg.trim();
      if (!s) continue;
      if ((current + ' ' + s).trim().length <= maxLen) {
        current = current ? `${current} ${s}` : s;
      } else {
        if (current) chunks.push(current);
        if (s.length <= maxLen) {
          current = s;
        } else {
          for (let i = 0; i < s.length; i += maxLen) {
            chunks.push(s.slice(i, i + maxLen));
          }
          current = '';
        }
      }
    }
    if (current) chunks.push(current);
  }

  return chunks;
}

async function translateChunk(text, srcLang, dstLang) {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(`${srcLang}|${dstLang}`)}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Translation request failed (${res.status})`);
  }
  const data = await res.json();
  const out = data?.responseData?.translatedText;
  if (!out) {
    throw new Error(data?.responseDetails || 'Empty translation response');
  }
  return out;
}

translateBtn.addEventListener('click', async () => {
  if (isBusy) return;
  const rawText = (sourceTextArea.value || '').trim();
  if (!rawText) {
    showAlert('Please upload a PDF with text or enter text before translating.');
    return;
  }

  const srcLang = sourceLangSelect.value;
  const dstLang = targetLangSelect.value;
  if (srcLang === dstLang) {
    translatedTextArea.value = rawText;
    updateTranslatedStats();
    showAlert('Source and target languages are identical; copied original text.', 'success');
    return;
  }

  hideAlert();
  isBusy = true;
  translateBtn.disabled = true;
  const origBtnHtml = translateBtn.innerHTML;
  translateBtn.innerHTML = '<span>Translating...</span>';
  translatedTextArea.value = '';
  updateTranslatedStats();

  try {
    const chunks = splitIntoChunks(rawText, 420);
    const results = [];

    for (let i = 0; i < chunks.length; i++) {
      setProgress(((i + 1) / chunks.length) * 100, `Translating segment ${i + 1} of ${chunks.length}...`);
      const translated = await translateChunk(chunks[i], srcLang, dstLang);
      results.push(translated);
    }

    translatedTextArea.value = results.join('\n\n');
    updateTranslatedStats();
    showAlert(`Translated ${chunks.length} segment(s) from ${srcLang.toUpperCase()} to ${dstLang.toUpperCase()}.`, 'success');
  } catch (err) {
    console.error(err);
    showAlert('Translation failed. Check your internet connection or try a shorter text block.');
  } finally {
    isBusy = false;
    translateBtn.disabled = false;
    translateBtn.innerHTML = origBtnHtml;
    refreshIcons();
    setTimeout(() => resetProgress(), 1200);
  }
});

// Copy & TXT Export
copySourceBtn.addEventListener('click', async () => {
  if (!sourceTextArea.value) return;
  await navigator.clipboard?.writeText(sourceTextArea.value);
  showAlert('Copied original text to clipboard.', 'success');
});

copyTranslatedBtn.addEventListener('click', async () => {
  if (!translatedTextArea.value) return;
  await navigator.clipboard?.writeText(translatedTextArea.value);
  showAlert('Copied translated text to clipboard.', 'success');
});

downloadTranslatedTxtBtn.addEventListener('click', () => {
  const text = (translatedTextArea.value || '').trim();
  if (!text) {
    showAlert('No translated text available to save as .TXT.');
    return;
  }
  const encoder = new TextEncoder();
  downloadBlob(encoder.encode(text), `${currentBaseName}-${targetLangSelect.value}.txt`);
  showAlert(`Downloaded "${currentBaseName}-${targetLangSelect.value}.txt".`, 'success');
});

// Export Translated Text as PDF via pdf-lib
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

function wrapLines(text, font, size, maxWidth) {
  const paras = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const out = [];

  for (const p of paras) {
    const words = p.trim().split(/\s+/).filter(Boolean);
    if (!words.length) {
      out.push('');
      continue;
    }
    let cur = '';
    for (const w of words) {
      const cand = cur ? `${cur} ${w}` : w;
      if (font.widthOfTextAtSize(cand, size) <= maxWidth) {
        cur = cand;
      } else {
        if (cur) out.push(cur);
        cur = w;
      }
    }
    if (cur) out.push(cur);
  }
  return out;
}

downloadTranslatedPdfBtn.addEventListener('click', async () => {
  const text = (translatedTextArea.value || '').trim();
  if (!text) {
    showAlert('No translated text available to export as PDF.');
    return;
  }

  try {
    const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
    const pdfDoc = await PDFDocument.create();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const pageWidth = 595.28;
    const pageHeight = 841.89;
    const margin = 54;
    const fontSize = 11;
    const lineHeight = fontSize * 1.45;
    const maxWidth = pageWidth - margin * 2;

    let page = pdfDoc.addPage([pageWidth, pageHeight]);
    let y = pageHeight - margin;

    page.drawText(`Translated (${sourceLangSelect.value.toUpperCase()} -> ${targetLangSelect.value.toUpperCase()})`, {
      x: margin,
      y: y - 14,
      size: 14,
      font: bold,
      color: rgb(0.12, 0.11, 0.1)
    });
    y -= 32;

    const safeText = toWinAnsiSafe(text);
    const lines = wrapLines(safeText, font, fontSize, maxWidth);

    for (const line of lines) {
      if (y - lineHeight < margin) {
        page = pdfDoc.addPage([pageWidth, pageHeight]);
        y = pageHeight - margin;
      }
      if (line) {
        page.drawText(line, {
          x: margin,
          y: y - fontSize,
          size: fontSize,
          font,
          color: rgb(0.2, 0.19, 0.18)
        });
      }
      y -= lineHeight;
    }

    const bytes = await pdfDoc.save();
    const outName = `${currentBaseName}-${targetLangSelect.value}.pdf`;
    downloadBlob(bytes, outName);
    showAlert(`Downloaded "${outName}" (${pdfDoc.getPageCount()} page(s)). Note: non-Latin scripts like Bengali/Hindi use '?' in standard Helvetica PDF export—use .TXT or copy to keep full Unicode glyphs.`, 'success');
  } catch (err) {
    console.error(err);
    showAlert('Failed to generate translated PDF.');
  }
});

updateTranslatedStats();