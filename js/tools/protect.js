import { downloadBlob, setupDropzone } from '../core/utils.js';
import { encryptPDF } from 'https://cdn.jsdelivr.net/npm/@pdfsmaller/pdf-encrypt@1.2.0/+esm';

pdfjsLib.GlobalWorkerOptions.workerSrc =
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const workspaceSection = document.getElementById('workspaceSection');
const statusAlert = document.getElementById('statusAlert');
const changeFileBtn = document.getElementById('changeFileBtn');

const pdfPreviewCanvas = document.getElementById('pdfPreviewCanvas');
const previewCtx = pdfPreviewCanvas.getContext('2d');
const fileNameDisplay = document.getElementById('fileNameDisplay');
const fileMetaDisplay = document.getElementById('fileMetaDisplay');

const userPasswordInput = document.getElementById('userPasswordInput');
const toggleUserPassBtn = document.getElementById('toggleUserPassBtn');
const strengthBar = document.getElementById('strengthBar');
const strengthLabel = document.getElementById('strengthLabel');

const confirmPasswordInput = document.getElementById('confirmPasswordInput');
const toggleConfirmPassBtn = document.getElementById('toggleConfirmPassBtn');
const matchHint = document.getElementById('matchHint');

const customOwnerToggle = document.getElementById('customOwnerToggle');
const ownerPasswordGroup = document.getElementById('ownerPasswordGroup');
const ownerPasswordInput = document.getElementById('ownerPasswordInput');
const toggleOwnerPassBtn = document.getElementById('toggleOwnerPassBtn');

const encAesBtn = document.getElementById('encAesBtn');
const encRc4Btn = document.getElementById('encRc4Btn');

const permPrint = document.getElementById('permPrint');
const permCopy = document.getElementById('permCopy');
const permModify = document.getElementById('permModify');
const permAnnotate = document.getElementById('permAnnotate');
const permForms = document.getElementById('permForms');

const outputFilenameInput = document.getElementById('outputFilename');
const protectPdfBtn = document.getElementById('protectPdfBtn');

// State
let pdfBytes = null;
let selectedAlgorithm = 'AES-256'; // 'AES-256' | 'RC4'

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

function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// Show / Hide Password Helpers
function bindPasswordVisibility(button, input) {
  button.addEventListener('click', () => {
    const isHidden = input.type === 'password';
    input.type = isHidden ? 'text' : 'password';
    button.innerHTML = `<i data-lucide="${isHidden ? 'eye-off' : 'eye'}" class="w-4 h-4"></i>`;
    lucide.createIcons();
  });
}

bindPasswordVisibility(toggleUserPassBtn, userPasswordInput);
bindPasswordVisibility(toggleConfirmPassBtn, confirmPasswordInput);
bindPasswordVisibility(toggleOwnerPassBtn, ownerPasswordInput);

// Password Strength & Match Validation
function updatePasswordFeedback() {
  const pwd = userPasswordInput.value;
  const confirmPwd = confirmPasswordInput.value;

  if (!pwd) {
    strengthBar.style.width = '0%';
    strengthBar.className = 'h-full w-0 bg-stone-300 transition-all duration-300';
    strengthLabel.textContent = 'Enter password';
    strengthLabel.className = 'text-xs font-bold text-stone-400';
  } else {
    let score = 0;
    if (pwd.length >= 6) score++;
    if (pwd.length >= 10) score++;
    if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score++;
    if (/\d/.test(pwd)) score++;
    if (/[^A-Za-z0-9]/.test(pwd)) score++;

    if (score <= 1) {
      strengthBar.style.width = '25%';
      strengthBar.className = 'h-full bg-red-500 transition-all duration-300';
      strengthLabel.textContent = 'Weak';
      strengthLabel.className = 'text-xs font-bold text-red-600';
    } else if (score === 2) {
      strengthBar.style.width = '50%';
      strengthBar.className = 'h-full bg-amber-500 transition-all duration-300';
      strengthLabel.textContent = 'Fair';
      strengthLabel.className = 'text-xs font-bold text-amber-600';
    } else if (score === 3 || score === 4) {
      strengthBar.style.width = '75%';
      strengthBar.className = 'h-full bg-blue-500 transition-all duration-300';
      strengthLabel.textContent = 'Good';
      strengthLabel.className = 'text-xs font-bold text-blue-600';
    } else {
      strengthBar.style.width = '100%';
      strengthBar.className = 'h-full bg-emerald-500 transition-all duration-300';
      strengthLabel.textContent = 'Strong';
      strengthLabel.className = 'text-xs font-bold text-emerald-600';
    }
  }

  if (!confirmPwd) {
    matchHint.textContent = '';
  } else if (pwd === confirmPwd) {
    matchHint.textContent = 'Passwords match';
    matchHint.className = 'text-xs font-semibold text-emerald-600';
  } else {
    matchHint.textContent = 'Passwords do not match';
    matchHint.className = 'text-xs font-semibold text-red-600';
  }
}

userPasswordInput.addEventListener('input', updatePasswordFeedback);
confirmPasswordInput.addEventListener('input', updatePasswordFeedback);

// Toggle Separate Owner Password
customOwnerToggle.addEventListener('change', () => {
  if (customOwnerToggle.checked) {
    ownerPasswordGroup.classList.remove('hidden');
    ownerPasswordInput.focus();
  } else {
    ownerPasswordGroup.classList.add('hidden');
    ownerPasswordInput.value = '';
  }
});

// Encryption Standard Selection (AES-256 vs RC4 128-bit)
function setEncryptionAlgorithm(algo) {
  selectedAlgorithm = algo;
  if (algo === 'AES-256') {
    encAesBtn.className = 'p-3 rounded-xl border-2 border-coral bg-coral-light text-left transition';
    encAesBtn.querySelector('span').className = 'text-xs font-extrabold text-coral';

    encRc4Btn.className = 'p-3 rounded-xl border border-stone-200 hover:border-coral text-left transition';
    encRc4Btn.querySelector('span').className = 'text-xs font-extrabold text-stone-800';
  } else {
    encRc4Btn.className = 'p-3 rounded-xl border-2 border-coral bg-coral-light text-left transition';
    encRc4Btn.querySelector('span').className = 'text-xs font-extrabold text-coral';

    encAesBtn.className = 'p-3 rounded-xl border border-stone-200 hover:border-coral text-left transition';
    encAesBtn.querySelector('span').className = 'text-xs font-extrabold text-stone-800';
  }
}

encAesBtn.addEventListener('click', () => setEncryptionAlgorithm('AES-256'));
encRc4Btn.addEventListener('click', () => setEncryptionAlgorithm('RC4'));

// Load & Preview First Page of Selected PDF
async function handleFileSelected(files) {
  hideAlert();
  const file = files[0];
  if (!file || (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf'))) {
    showAlert('Please select a valid .pdf file.');
    return;
  }

  try {
    const rawBuffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: rawBuffer.slice(0) });
    const pdfJsDoc = await loadingTask.promise;

    pdfBytes = rawBuffer;
    const totalPages = pdfJsDoc.numPages;

    // Render crisp Page 1 thumbnail
    const firstPage = await pdfJsDoc.getPage(1);
    const unscaled = firstPage.getViewport({ scale: 1.0 });
    const thumbScale = Math.min(220 / unscaled.width, 280 / unscaled.height);
    const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 2), 3);

    const cssViewport = firstPage.getViewport({ scale: thumbScale });
    const hiDpiViewport = firstPage.getViewport({ scale: thumbScale * dpr });

    pdfPreviewCanvas.width = Math.floor(hiDpiViewport.width);
    pdfPreviewCanvas.height = Math.floor(hiDpiViewport.height);
    pdfPreviewCanvas.style.width = `${Math.floor(cssViewport.width)}px`;
    pdfPreviewCanvas.style.height = `${Math.floor(cssViewport.height)}px`;

    await firstPage.render({ canvasContext: previewCtx, viewport: hiDpiViewport }).promise;

    fileNameDisplay.textContent = file.name;
    fileMetaDisplay.textContent = `${totalPages} ${totalPages === 1 ? 'page' : 'pages'} • ${formatFileSize(file.size)}`;

    const baseName = file.name.replace(/\.pdf$/i, '');
    outputFilenameInput.value = `${baseName}-protected`;

    userPasswordInput.value = '';
    confirmPasswordInput.value = '';
    ownerPasswordInput.value = '';
    customOwnerToggle.checked = false;
    ownerPasswordGroup.classList.add('hidden');
    updatePasswordFeedback();

    dropzone.classList.add('hidden');
    workspaceSection.classList.remove('hidden');
    userPasswordInput.focus();
  } catch (err) {
    console.error(err);
    if (err?.name === 'PasswordException') {
      showAlert('This PDF is already password-protected. Unlock it first before setting a new password.');
    } else {
      showAlert('Unable to load this PDF. Make sure the file is not corrupted.');
    }
  }
}

// Encrypt PDF & Verify with PDF.js before Download
protectPdfBtn.addEventListener('click', async () => {
  if (!pdfBytes) return;

  const userPassword = userPasswordInput.value;
  const confirmPassword = confirmPasswordInput.value;

  if (!userPassword) {
    showAlert('Please enter a Document Open Password.');
    userPasswordInput.focus();
    return;
  }

  if (userPassword !== confirmPassword) {
    showAlert('Passwords do not match. Please re-enter and confirm your password.');
    confirmPasswordInput.focus();
    return;
  }

  if (customOwnerToggle.checked && !ownerPasswordInput.value) {
    showAlert('Please enter an Owner Password or uncheck the separate owner password option.');
    ownerPasswordInput.focus();
    return;
  }

  hideAlert();
  protectPdfBtn.disabled = true;
  const originalHtml = protectPdfBtn.innerHTML;
  protectPdfBtn.innerHTML = '<span>Encrypting PDF...</span>';

  try {
    // AES-256 uses Web Crypto (requires https:// or localhost/127.0.0.1); fallback to RC4 if unavailable
    const hasWebCrypto = Boolean(window.crypto && window.crypto.subtle);
    const activeAlgorithm = selectedAlgorithm === 'AES-256' && hasWebCrypto ? 'AES-256' : 'RC4';

    const effectiveOwnerPassword =
      customOwnerToggle.checked && ownerPasswordInput.value
        ? ownerPasswordInput.value
        : `${userPassword}_owner_${crypto.getRandomValues(new Uint32Array(1))[0]}`;

    const encryptedBytes = await encryptPDF(new Uint8Array(pdfBytes), userPassword, {
      ownerPassword: effectiveOwnerPassword,
      algorithm: activeAlgorithm,
      allowPrinting: permPrint.checked,
      allowCopying: permCopy.checked,
      allowModifying: permModify.checked,
      allowAnnotating: permAnnotate.checked,
      allowFillingForms: permForms.checked,
      allowExtraction: permCopy.checked
    });

    // Verify encrypted PDF opens cleanly with the assigned password
    const verifyTask = pdfjsLib.getDocument({
      data: encryptedBytes.slice(0),
      password: userPassword
    });
    const verifiedDoc = await verifyTask.promise;
    await verifiedDoc.destroy();

    const rawName = outputFilenameInput.value.trim() || 'Live PDF-protected';
    const cleanName = rawName.endsWith('.pdf') ? rawName : `${rawName}.pdf`;

    downloadBlob(encryptedBytes, cleanName);
    showAlert(
      `Success! Encrypted "${cleanName}" with ${activeAlgorithm} password protection.`,
      'success'
    );
  } catch (err) {
    console.error(err);
    showAlert('Failed to encrypt this PDF. Please try switching to RC4 128-Bit mode or check the file.');
  } finally {
    protectPdfBtn.disabled = false;
    protectPdfBtn.innerHTML = originalHtml;
    lucide.createIcons();
  }
});