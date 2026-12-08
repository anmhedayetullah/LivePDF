export function formatFileSize(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

export function downloadBlob(uint8Array, filename, mimeType = 'application/pdf') {
  const blob = new Blob([uint8Array], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function setupDropzone(dropzoneEl, fileInputEl, onFilesSelected) {
  dropzoneEl.addEventListener('click', (e) => {
    if (e.target.tagName !== 'BUTTON' && e.target.tagName !== 'INPUT') {
      fileInputEl.click();
    }
  });

  fileInputEl.addEventListener('change', (e) => {
    if (e.target.files?.length) {
      onFilesSelected(Array.from(e.target.files));
      fileInputEl.value = '';
    }
  });

  ['dragenter', 'dragover'].forEach((eventName) => {
    dropzoneEl.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzoneEl.classList.add('dropzone-active');
    });
  });

  ['dragleave', 'drop'].forEach((eventName) => {
    dropzoneEl.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzoneEl.classList.remove('dropzone-active');
    });
  });

  dropzoneEl.addEventListener('drop', (e) => {
    const droppedFiles = Array.from(e.dataTransfer.files || []);
    if (droppedFiles.length) {
      onFilesSelected(droppedFiles);
    }
  });
}