import 'leaflet/dist/leaflet.css';
import '../css/style.css';
import L from 'leaflet';
import exifr from 'exifr';
import localforage from 'localforage';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle,
  Circle,
  Compass,
  Contrast,
  Copy,
  Eraser,
  FileSpreadsheet,
  FileText,
  ImagePlus,
  MapPin,
  MapPinOff,
  Maximize2,
  Minus,
  Monitor,
  MoveUpRight,
  Palette,
  Pen,
  PenTool,
  Plus,
  Printer,
  Redo2,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Square,
  Sun,
  Trash2,
  Type,
  Undo2,
  UploadCloud,
  X,
  createIcons
} from 'lucide';
import {
  ALLOWED_HEADER_IDS,
  ALLOWED_TEXT_FIELDS,
  DEFAULT_PROJECT_LABEL,
  DEFAULT_TABLE_HEADERS,
  FIELD_MAX_LENGTHS,
  MAX_FILE_SIZE_BYTES,
  MAX_TOTAL_PHOTOS,
  clampInt,
  detectImageFormat,
  isSafeImageDataUrl,
  sanitizeAdjustments,
  sanitizeAppData,
  sanitizeCoordinates,
  sanitizeDirection,
  sanitizeExifDate,
  sanitizeHexColor,
  sanitizeTableHeaders,
  sanitizeText,
  validateImageDimensions
} from './security.js';

const LUCIDE_ICONS = {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle,
  Circle,
  Compass,
  Contrast,
  Copy,
  Eraser,
  FileSpreadsheet,
  FileText,
  ImagePlus,
  MapPin,
  MapPinOff,
  Maximize2,
  Minus,
  Monitor,
  MoveUpRight,
  Palette,
  Pen,
  PenTool,
  Plus,
  Printer,
  Redo2,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Square,
  Sun,
  Trash2,
  Type,
  Undo2,
  UploadCloud,
  X
};

function refreshIcons() {
  createIcons({ icons: LUCIDE_ICONS });
}

function createEl(tag, className = '', text = undefined) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function createIconEl(name, className) {
  const icon = document.createElement('i');
  icon.setAttribute('data-lucide', name);
  if (className) icon.className = className;
  return icon;
}

function createDirectionArrowSvg() {
  const svgNs = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNs, 'svg');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '20');
  svg.setAttribute('viewBox', '0 0 24 32');
  svg.style.position = 'absolute';
  svg.style.top = '-6px';
  svg.style.left = '50%';
  svg.style.transform = 'translateX(-50%)';
  svg.style.filter = 'drop-shadow(0 1px 2px rgba(0,0,0,0.3))';

  const path = document.createElementNS(svgNs, 'path');
  path.setAttribute('d', 'M12 0 L24 14 L16 14 L16 32 L8 32 L8 14 L0 14 Z');
  path.setAttribute('fill', '#ef4444');
  path.setAttribute('stroke', '#ffffff');
  path.setAttribute('stroke-width', '1.5');
  path.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(path);

  return svg;
}

function isValidPhotoLocation(photo) {
  return (
    typeof photo.lat === 'number' &&
    Number.isFinite(photo.lat) &&
    typeof photo.lng === 'number' &&
    Number.isFinite(photo.lng) &&
    !(photo.lat === 0 && photo.lng === 0)
  );
}

// 状態管理
let map;
let markers = [];
let photoDataList = [];
const PHOTOS_PER_PAGE = 3;
let tableHeaders = { ...DEFAULT_TABLE_HEADERS };
let projectLabelText = DEFAULT_PROJECT_LABEL;

// 履歴管理
let appHistory = [];
let currentHistoryIndex = -1;
const MAX_HISTORY = 10;

let saveTimeout;
let toastTimeout = null;
let resizeTimeout;
let isManualZoomed = false;
let isProcessingFiles = false;
let pendingDuplicateCancel = null;

// 主要DOM参照
const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('file-input');
const emptyState = document.getElementById('empty-state');
const loadingOverlay = document.getElementById('loading-overlay');
const loadingText = document.getElementById('loading-text');
const globalDropOverlay = document.getElementById('global-drop-overlay');
const projectNameInput = document.getElementById('project-name');
const zoomSlider = document.getElementById('zoom-slider');
const zoomValue = document.getElementById('zoom-value');
const reportContainer = document.getElementById('report-container');
const zoomControls = document.getElementById('zoom-controls');

// 画像調整モーダル
let currentAdjustPhotoId = null;

// 画像マークアップモーダル
let currentEditingPhotoId = null;
const markupCanvas = document.getElementById('markup-canvas');
const markupCtx = markupCanvas.getContext('2d');
const overlayCanvas = document.getElementById('markup-overlay-canvas');
const overlayCtx = overlayCanvas.getContext('2d');
const textInput = document.getElementById('markup-text-input');
let isDrawing = false;
let startX = 0;
let startY = 0;
let currentTool = 'pen';
let markupHistory = [];
let markupRedoHistory = [];
let freehandPoints = [];
let isTyping = false;
let textX = 0;
let textY = 0;

// 地図初期化
function initMap() {
  map = L.map('map').setView([36.2048, 138.2529], 5);
  const tileOptions = {
    attribution:
      '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener noreferrer">国土地理院</a>',
    maxNativeZoom: 18,
    maxZoom: 22,
    keepBuffer: 8
  };

  const gsiStd = L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png', tileOptions);
  const gsiPale = L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png', tileOptions);
  const gsiOrtho = L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/ort/{z}/{x}/{y}.jpg', tileOptions);

  const baseMaps = {
    '地理院地図（標準）': gsiStd,
    '地理院地図（淡色）': gsiPale,
    '地理院地図（航空写真）': gsiOrtho
  };

  gsiOrtho.addTo(map);
  L.control.layers(baseMaps).addTo(map);
}

function showModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function hideModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

function syncProjectDisplays(projectName) {
  const displayValue = sanitizeText(projectName, FIELD_MAX_LENGTHS.projectName) || '工事名未入力';
  document.querySelectorAll('.project-name-display').forEach((node) => {
    node.textContent = displayValue;
  });
  const mapHeaderLabel = document.getElementById('map-print-project-label');
  if (mapHeaderLabel) {
    mapHeaderLabel.textContent = projectLabelText;
  }
}

function requestSave() {
  clearTimeout(saveTimeout);
  saveTimeout = setTimeout(saveData, 800);
}

async function saveData() {
  try {
    if (photoDataList.length === 0) {
      await localforage.removeItem('photoReportData');
      return;
    }

    const appData = sanitizeAppData({
      photoDataList,
      tableHeaders,
      projectLabelText,
      projectName: projectNameInput.value
    });

    await localforage.setItem('photoReportData', appData);
    showToast('自動保存しました');
  } catch (err) {
    console.error('保存エラー:', err);
  }
}

async function loadData() {
  try {
    const rawData = await localforage.getItem('photoReportData');
    const appData = sanitizeAppData(rawData);

    if (appData.photoDataList.length > 0) {
      photoDataList = appData.photoDataList;
      tableHeaders = appData.tableHeaders;
      projectLabelText = appData.projectLabelText;

      projectNameInput.value = appData.projectName;
      syncProjectDisplays(appData.projectName);

      if (emptyState) emptyState.style.display = 'none';
      updateMap();
      renderReport();
      updateZoomVisibility();
      fitZoomToScreen(true);
      showToast('前回の編集データを復元しました');
    } else {
      syncProjectDisplays('');
    }
  } catch (err) {
    console.error('読み込みエラー:', err);
  } finally {
    pushState(true);
  }
}

function pushState(isInitial = false) {
  const state = {
    photoDataList: JSON.parse(JSON.stringify(photoDataList)),
    tableHeaders: sanitizeTableHeaders(tableHeaders),
    projectLabelText:
      sanitizeText(projectLabelText, FIELD_MAX_LENGTHS.projectLabel) || DEFAULT_PROJECT_LABEL,
    projectName: sanitizeText(projectNameInput.value, FIELD_MAX_LENGTHS.projectName)
  };

  if (currentHistoryIndex < appHistory.length - 1) {
    appHistory = appHistory.slice(0, currentHistoryIndex + 1);
  }

  appHistory.push(state);
  if (appHistory.length > MAX_HISTORY) {
    appHistory.shift();
  }
  currentHistoryIndex = appHistory.length - 1;

  updateUndoRedoUI();
  if (!isInitial) requestSave();
}

function restoreState(state) {
  const sanitized = sanitizeAppData(state);
  photoDataList = sanitized.photoDataList;
  tableHeaders = sanitized.tableHeaders;
  projectLabelText = sanitized.projectLabelText;

  projectNameInput.value = sanitized.projectName;
  syncProjectDisplays(sanitized.projectName);

  updateMap();
  renderReport();
  updateZoomVisibility();
  updateSortButtonsVisibility();
  updatePhotoStats();

  if (photoDataList.length === 0) {
    if (emptyState) emptyState.style.display = 'flex';
    const warningEl = document.getElementById('no-location-warning');
    if (warningEl) {
      warningEl.classList.add('hidden');
      warningEl.classList.remove('flex');
    }
  } else if (emptyState) {
    emptyState.style.display = 'none';
  }
  requestSave();
}

function undo() {
  if (currentHistoryIndex > 0) {
    currentHistoryIndex -= 1;
    restoreState(appHistory[currentHistoryIndex]);
    updateUndoRedoUI();
    showToast('元に戻しました');
  }
}

function redo() {
  if (currentHistoryIndex < appHistory.length - 1) {
    currentHistoryIndex += 1;
    restoreState(appHistory[currentHistoryIndex]);
    updateUndoRedoUI();
    showToast('やり直しました');
  }
}

function updateUndoRedoUI() {
  const undoBtn = document.getElementById('btn-undo');
  const redoBtn = document.getElementById('btn-redo');
  if (!undoBtn || !redoBtn) return;
  undoBtn.disabled = currentHistoryIndex <= 0;
  redoBtn.disabled = currentHistoryIndex >= appHistory.length - 1;
}

function updatePhotoStats() {
  const badge = document.getElementById('photo-count-badge');
  if (!badge) return;
  const count = photoDataList.length;
  if (count > 0) {
    const pages = Math.ceil(count / PHOTOS_PER_PAGE);
    badge.textContent = `${count}枚 · ${pages}頁`;
    badge.classList.remove('hidden');
  } else {
    badge.textContent = '';
    badge.classList.add('hidden');
  }
}

function showToast(message) {
  const toast = document.getElementById('toast');
  const msgEl = document.getElementById('toast-message');
  if (!toast || !msgEl) return;
  msgEl.textContent = message;
  toast.classList.remove('opacity-0', '-translate-y-2');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    toast.classList.add('opacity-0', '-translate-y-2');
  }, 2500);
}

function clearAllData() {
  if (photoDataList.length === 0) return;
  showModal('confirm-modal');
}

function closeConfirmModal() {
  hideModal('confirm-modal');
}

function showAlertModal(message) {
  const msgEl = document.getElementById('alert-modal-message');
  if (msgEl) msgEl.textContent = String(message ?? '');
  showModal('alert-modal');
}

function closeAlertModal() {
  hideModal('alert-modal');
}

async function executeClearAll() {
  closeConfirmModal();
  closeAdjustModal();
  closeMarkupModal();
  clearTimeout(saveTimeout);

  photoDataList = [];
  tableHeaders = { ...DEFAULT_TABLE_HEADERS };
  projectLabelText = DEFAULT_PROJECT_LABEL;
  projectNameInput.value = '';
  syncProjectDisplays('');

  appHistory = [];
  currentHistoryIndex = -1;

  clearSelection();
  clearMarkers();
  if (map) map.setView([36.2048, 138.2529], 5);
  isManualZoomed = false;

  const warningEl = document.getElementById('no-location-warning');
  if (warningEl) {
    warningEl.classList.add('hidden');
    warningEl.classList.remove('flex');
  }

  renderReport();
  updateZoomVisibility();
  if (emptyState) emptyState.style.display = 'flex';
  fileInput.value = '';

  try {
    await localforage.removeItem('photoReportData');
  } catch (err) {
    console.error('削除エラー:', err);
  }

  pushState(true);
  showToast('データをクリアしました');
}

function confirmDuplicate(duplicateNames) {
  return new Promise((resolve) => {
    const modal = document.getElementById('duplicate-confirm-modal');
    const msgEl = document.getElementById('duplicate-modal-message');
    if (!modal || !msgEl) {
      resolve(false);
      return;
    }

    const fragment = document.createDocumentFragment();
    fragment.appendChild(document.createTextNode('以下の写真はすでに追加されている可能性があります。'));
    fragment.appendChild(document.createElement('br'));
    fragment.appendChild(document.createElement('br'));

    const listEl = createEl('strong', 'text-blue-600');
    duplicateNames.forEach((name, idx) => {
      if (idx > 0) listEl.appendChild(document.createElement('br'));
      listEl.appendChild(document.createTextNode(sanitizeText(name, FIELD_MAX_LENGTHS.filename)));
    });
    fragment.appendChild(listEl);

    fragment.appendChild(document.createElement('br'));
    fragment.appendChild(document.createElement('br'));
    fragment.appendChild(document.createTextNode('重複して追加しますか？'));
    msgEl.replaceChildren(fragment);

    const btnYes = document.getElementById('duplicate-btn-yes');
    const btnNo = document.getElementById('duplicate-btn-no');
    const newBtnYes = btnYes.cloneNode(true);
    const newBtnNo = btnNo.cloneNode(true);
    btnYes.parentNode.replaceChild(newBtnYes, btnYes);
    btnNo.parentNode.replaceChild(newBtnNo, btnNo);

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      pendingDuplicateCancel = null;
      hideModal('duplicate-confirm-modal');
      resolve(result);
    };

    pendingDuplicateCancel = () => finish(false);
    newBtnYes.addEventListener('click', () => finish(true), { once: true });
    newBtnNo.addEventListener('click', () => finish(false), { once: true });

    showModal('duplicate-confirm-modal');
  });
}

async function handleFiles(files) {
  if (!files || files.length === 0) return;
  if (isProcessingFiles) {
    showToast('前の写真を処理中です...');
    return;
  }

  const remainingSlots = MAX_TOTAL_PHOTOS - photoDataList.length;
  if (remainingSlots <= 0) {
    showAlertModal(`取り込み可能な上限（${MAX_TOTAL_PHOTOS}枚）に達しています。不要な写真を削除してから追加してください。`);
    return;
  }

  isProcessingFiles = true;
  const skippedInvalidFiles = [];
  const skippedOversizeFiles = [];
  const validatedEntries = [];

  try {
    const fileArray = Array.from(files);
    for (const file of fileArray) {
      const safeName = sanitizeText(file.name, FIELD_MAX_LENGTHS.filename) || '名称不明';
      if (file.size > MAX_FILE_SIZE_BYTES) {
        skippedOversizeFiles.push(safeName);
        continue;
      }

      let headerBytes;
      try {
        headerBytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
      } catch {
        skippedInvalidFiles.push(safeName);
        continue;
      }

      const format = detectImageFormat(headerBytes);
      if (!format) {
        skippedInvalidFiles.push(safeName);
        continue;
      }

      validatedEntries.push({ file, safeName, format });
    }

    if (validatedEntries.length === 0) {
      const messages = [];
      if (skippedOversizeFiles.length > 0) {
        messages.push(`上限サイズ（50MB）を超えています:\n${skippedOversizeFiles.join('\n')}`);
      }
      if (skippedInvalidFiles.length > 0) {
        messages.push(`JPEG、PNG、または HEIC 形式の有効な画像ファイルを選択してください:\n${skippedInvalidFiles.join('\n')}`);
      }
      showAlertModal(messages.join('\n\n') || 'JPEG、PNG、または HEIC 形式の画像ファイルを選択してください。');
      return;
    }

    const duplicateEntries = [];
    const uniqueEntries = [];
    for (const entry of validatedEntries) {
      const isDuplicate = photoDataList.some(
        (p) => p.filename === entry.safeName && (p.size === undefined || p.size === entry.file.size)
      );
      if (isDuplicate) duplicateEntries.push(entry);
      else uniqueEntries.push(entry);
    }

    let entriesToProcess = uniqueEntries;
    if (duplicateEntries.length > 0) {
      const shouldAdd = await confirmDuplicate(duplicateEntries.map((entry) => entry.safeName));
      if (shouldAdd) entriesToProcess = validatedEntries;
    }

    if (entriesToProcess.length === 0) return;

    let skippedLimitCount = 0;
    if (entriesToProcess.length > remainingSlots) {
      skippedLimitCount = entriesToProcess.length - remainingSlots;
      entriesToProcess = entriesToProcess.slice(0, remainingSlots);
    }

    if (emptyState) emptyState.style.display = 'none';
    loadingOverlay.classList.add('active');

    const isFirstLoad = photoDataList.length === 0;
    const failedHeicFiles = [];
    const failedImageFiles = [];

    for (let i = 0; i < entriesToProcess.length; i++) {
      const { file: originalFile, safeName, format } = entriesToProcess[i];
      let fileToProcess = originalFile;
      const isHeic = format === 'heic';

      if (isHeic) {
        loadingText.textContent = `HEIC形式を変換中... (${i + 1} / ${entriesToProcess.length})`;
        try {
          const { heicTo } = await import('heic-to/csp');
          const blob = await heicTo({
            blob: fileToProcess,
            type: 'image/jpeg',
            quality: 0.85
          });
          const newName = safeName.replace(/\.(heic|heif)$/i, '.jpg');
          fileToProcess = new File([blob], newName, { type: 'image/jpeg' });
        } catch (err) {
          console.error('HEIC変換エラー:', err);
          failedHeicFiles.push(safeName);
          continue;
        }
      }

      loadingText.textContent = `写真を解析中... (${i + 1} / ${entriesToProcess.length})`;
      try {
        const data = await processSingleFile(
          fileToProcess,
          isHeic ? originalFile : null,
          safeName,
          originalFile.size
        );
        data.id = photoDataList.length + 1;
        photoDataList.push(data);
      } catch (error) {
        console.error('ファイル処理エラー:', error);
        failedImageFiles.push(safeName);
      }
    }

    loadingOverlay.classList.remove('active');

    const alerts = [];
    if (skippedOversizeFiles.length > 0) {
      alerts.push(`【サイズ上限超過】\n50MBを超える以下のファイルをスキップしました。\n\n${skippedOversizeFiles.join('\n')}`);
    }
    if (skippedInvalidFiles.length > 0) {
      alerts.push(`【非対応・不正ファイル】\n画像形式を確認できなかったためスキップしました。\n\n${skippedInvalidFiles.join('\n')}`);
    }
    if (failedHeicFiles.length > 0) {
      alerts.push(
        `【HEIC読み込みスキップ】\n以下の写真の変換に失敗したためスキップしました。\n\n${failedHeicFiles.join('\n')}\n\n※Live Photosや一部の最新iOSフォーマットはブラウザ上で変換できない場合があります。`
      );
    }
    if (failedImageFiles.length > 0) {
      alerts.push(`【画像読み込みエラー】\n破損または解像度上限（5000万画素 / 1辺16384px）超過のためスキップしました。\n\n${failedImageFiles.join('\n')}`);
    }
    if (skippedLimitCount > 0) {
      alerts.push(`【枚数上限】\n最大${MAX_TOTAL_PHOTOS}枚を超えるため、${skippedLimitCount}枚のファイルをスキップしました。`);
    }
    if (alerts.length > 0) {
      showAlertModal(alerts.join('\n\n'));
    }

    if (photoDataList.length === 0 && emptyState) {
      emptyState.style.display = 'flex';
    }

    updateMap();
    renderReport();
    updateZoomVisibility();
    if (isFirstLoad && photoDataList.length > 0) fitZoomToScreen(true);
    pushState();
  } finally {
    loadingOverlay.classList.remove('active');
    isProcessingFiles = false;
  }
}

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target.result);
    reader.onerror = () => reject(reader.error || new Error('File read error'));
    reader.readAsDataURL(file);
  });
}

async function extractExifData(file) {
  try {
    const parsed = await exifr.parse(file, {
      tiff: true,
      exif: true,
      gps: true,
      xmp: false,
      icc: false,
      iptc: false,
      jfif: false,
      ihdr: false,
      makerNote: false,
      userComment: false
    });
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function resizeAndCompressImage(dataUrl, maxWidth = 1200, maxHeight = 1200) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const naturalW = img.naturalWidth;
      const naturalH = img.naturalHeight;
      if (!validateImageDimensions(naturalW, naturalH)) {
        reject(new Error('Invalid image dimensions'));
        return;
      }

      let width = naturalW;
      let height = naturalH;
      if (width > height) {
        if (width > maxWidth) {
          height = Math.max(1, Math.round(height * (maxWidth / width)));
          width = maxWidth;
        }
      } else if (height > maxHeight) {
        width = Math.max(1, Math.round(width * (maxHeight / height)));
        height = maxHeight;
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const output = canvas.toDataURL('image/jpeg', 0.75);
      if (!isSafeImageDataUrl(output)) {
        reject(new Error('Encoded image failed validation'));
        return;
      }
      resolve(output);
    };
    img.onerror = () => reject(new Error('Image decode failed'));
    img.src = dataUrl;
  });
}

function convertDMSToDD(degrees, minutes, seconds, direction) {
  if (degrees === undefined || degrees === null) return Number.NaN;
  const d = Number(degrees);
  const m = Number(minutes);
  const s = Number(seconds);
  if (!Number.isFinite(d) || !Number.isFinite(m) || !Number.isFinite(s)) return Number.NaN;
  let dd = d + m / 60 + s / 3600;
  if (direction === 'S' || direction === 'W') dd *= -1;
  return dd;
}

function parseExifLocation(exifData) {
  const directCoords = sanitizeCoordinates(exifData.latitude, exifData.longitude);
  if (directCoords.lat !== null && directCoords.lng !== null) {
    return directCoords;
  }

  if (
    Array.isArray(exifData.GPSLatitude) &&
    Array.isArray(exifData.GPSLongitude) &&
    exifData.GPSLatitude.length >= 3 &&
    exifData.GPSLongitude.length >= 3
  ) {
    const parsedLat = convertDMSToDD(
      exifData.GPSLatitude[0],
      exifData.GPSLatitude[1],
      exifData.GPSLatitude[2],
      exifData.GPSLatitudeRef
    );
    const parsedLng = convertDMSToDD(
      exifData.GPSLongitude[0],
      exifData.GPSLongitude[1],
      exifData.GPSLongitude[2],
      exifData.GPSLongitudeRef
    );
    return sanitizeCoordinates(parsedLat, parsedLng);
  }

  return { lat: null, lng: null };
}

async function processSingleFile(
  fileToReadImage,
  fileToReadExif = null,
  originalFilename = null,
  originalSize = null
) {
  const exifSourceFile = fileToReadExif || fileToReadImage;
  const originalDataUrl = await readFileAsDataURL(fileToReadImage);
  const exifData = await extractExifData(exifSourceFile);
  const { lat, lng } = parseExifLocation(exifData);
  const dateStr = sanitizeExifDate(exifData.DateTimeOriginal);
  const direction = sanitizeDirection(exifData.GPSImgDirection, exifData.GPSImgDirectionRef);

  // 再エンコード必須（エラー時は生データへフォールバックせず拒否する）
  const compressedDataUrl = await resizeAndCompressImage(originalDataUrl);
  if (!isSafeImageDataUrl(compressedDataUrl)) {
    throw new Error('Invalid compressed image output');
  }

  return {
    filename: sanitizeText(originalFilename || fileToReadImage.name, FIELD_MAX_LENGTHS.filename),
    size: originalSize ?? fileToReadImage.size,
    dataUrl: compressedDataUrl,
    pureDataUrl: compressedDataUrl,
    markupDataUrl: null,
    lat,
    lng,
    date: dateStr,
    direction,
    koshu: '',
    sokuten: '',
    bikou: '',
    selected: false,
    adjustments: { brightness: 100, contrast: 100, saturate: 100 }
  };
}

// 写真レイヤー（元画像 ＋ 色補正 ＋ 書き込み）を合成して dataUrl を再生成する
function rebuildPhotoDataUrl(photo) {
  return new Promise((resolve, reject) => {
    const pureSource = isSafeImageDataUrl(photo.pureDataUrl)
      ? photo.pureDataUrl
      : isSafeImageDataUrl(photo.dataUrl)
        ? photo.dataUrl
        : null;
    if (!pureSource) {
      reject(new Error('Invalid source image data URL'));
      return;
    }
    photo.pureDataUrl = pureSource;

    const img = new Image();
    img.onload = () => {
      if (!validateImageDimensions(img.naturalWidth, img.naturalHeight)) {
        reject(new Error('Invalid source image dimensions'));
        return;
      }

      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }

      const { brightness, contrast, saturate } = sanitizeAdjustments(photo.adjustments);
      photo.adjustments = { brightness, contrast, saturate };
      ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%)`;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      ctx.filter = 'none';

      const finish = () => {
        const output = canvas.toDataURL('image/jpeg', 0.9);
        if (!isSafeImageDataUrl(output)) {
          reject(new Error('Rebuilt image failed validation'));
          return;
        }
        photo.dataUrl = output;
        resolve(output);
      };

      if (photo.markupDataUrl && isSafeImageDataUrl(photo.markupDataUrl)) {
        const markupImg = new Image();
        markupImg.onload = () => {
          if (validateImageDimensions(markupImg.naturalWidth, markupImg.naturalHeight)) {
            ctx.drawImage(markupImg, 0, 0, canvas.width, canvas.height);
          }
          finish();
        };
        markupImg.onerror = finish;
        markupImg.src = photo.markupDataUrl;
      } else {
        finish();
      }
    };
    img.onerror = () => reject(new Error('Source image decode failed'));
    img.src = pureSource;
  });
}

function clearMarkers() {
  markers.forEach((m) => map.removeLayer(m));
  markers = [];
}

function createMarkerIcon(photo, hasDirectionRef) {
  const wrapper = createEl('div');
  wrapper.style.position = 'relative';
  wrapper.style.width = '36px';
  wrapper.style.height = '36px';

  if (typeof photo.direction === 'number' && Number.isFinite(photo.direction)) {
    hasDirectionRef.value = true;
    const normalizedDir = ((photo.direction % 360) + 360) % 360;
    const dirDiv = createEl('div');
    dirDiv.style.position = 'absolute';
    dirDiv.style.top = '0';
    dirDiv.style.left = '0';
    dirDiv.style.width = '36px';
    dirDiv.style.height = '36px';
    dirDiv.style.transform = `rotate(${normalizedDir}deg)`;
    dirDiv.style.transition = 'transform 0.3s';
    dirDiv.style.pointerEvents = 'none';
    dirDiv.style.zIndex = '1';
    dirDiv.appendChild(createDirectionArrowSvg());
    wrapper.appendChild(dirDiv);
  }

  const badge = createEl('div', 'custom-marker-badge', String(photo.id));
  wrapper.appendChild(badge);

  return L.divIcon({
    className: 'custom-marker',
    html: wrapper,
    iconSize: [36, 36],
    iconAnchor: [18, 18]
  });
}

function createPopupElement(photo) {
  const container = createEl('div');
  container.style.textAlign = 'center';
  container.style.minWidth = '136px';

  const title = createEl('div', '', `写真 ${photo.id}`);
  title.style.fontWeight = '700';
  title.style.fontSize = '12px';
  title.style.color = '#0f172a';
  title.style.marginBottom = '6px';
  title.style.fontVariantNumeric = 'tabular-nums';
  container.appendChild(title);

  if (isSafeImageDataUrl(photo.dataUrl)) {
    const img = createEl('img');
    img.src = photo.dataUrl;
    img.alt = `写真 ${photo.id}`;
    img.style.maxWidth = '160px';
    img.style.maxHeight = '110px';
    img.style.borderRadius = '8px';
    img.style.margin = '0 auto';
    img.style.display = 'block';
    img.style.objectFit = 'cover';
    img.style.boxShadow = '0 1px 4px rgba(15,23,42,0.12)';
    container.appendChild(img);
  }

  const dateEl = createEl('div', '', photo.date);
  dateEl.style.fontSize = '10px';
  dateEl.style.color = '#64748b';
  dateEl.style.marginTop = '6px';
  dateEl.style.fontVariantNumeric = 'tabular-nums';
  container.appendChild(dateEl);

  return container;
}

function updateMap(shouldFitBounds = true) {
  clearMarkers();
  const bounds = L.latLngBounds();
  let hasLocation = false;
  const noLocationPhotos = [];
  const hasDirectionRef = { value: false };

  photoDataList.forEach((photo) => {
    if (isValidPhotoLocation(photo)) {
      hasLocation = true;
      const icon = createMarkerIcon(photo, hasDirectionRef);
      const marker = L.marker([photo.lat, photo.lng], { icon }).addTo(map);
      marker.bindPopup(createPopupElement(photo));
      markers.push(marker);
      bounds.extend([photo.lat, photo.lng]);
    } else {
      noLocationPhotos.push(photo.id);
    }
  });

  const warningEl = document.getElementById('no-location-warning');
  const listEl = document.getElementById('no-location-list');
  if (warningEl && listEl) {
    if (noLocationPhotos.length > 0) {
      listEl.textContent = noLocationPhotos.join(', ');
      warningEl.classList.remove('hidden');
      warningEl.classList.add('flex');
    } else {
      warningEl.classList.add('hidden');
      warningEl.classList.remove('flex');
    }
  }

  const legendDirection = document.getElementById('legend-direction');
  if (legendDirection) {
    legendDirection.style.display = hasDirectionRef.value ? 'flex' : 'none';
  }

  const fitBtn = document.getElementById('fit-map-btn');
  if (fitBtn) {
    if (hasLocation) {
      fitBtn.classList.remove('hidden');
      fitBtn.classList.add('flex');
    } else {
      fitBtn.classList.add('hidden');
      fitBtn.classList.remove('flex');
    }
  }

  if (hasLocation && shouldFitBounds) {
    setTimeout(() => {
      map.invalidateSize();
      map.fitBounds(bounds, { padding: [30, 30], maxZoom: 20 });
    }, 100);
  }
}

function fitMapToBounds() {
  if (markers.length === 0) return;
  const bounds = L.latLngBounds();
  let hasLocation = false;
  photoDataList.forEach((photo) => {
    if (isValidPhotoLocation(photo)) {
      bounds.extend([photo.lat, photo.lng]);
      hasLocation = true;
    }
  });
  if (hasLocation) {
    map.invalidateSize();
    map.fitBounds(bounds, { padding: [30, 30], maxZoom: 20 });
  }
}

function updateTextData(id, field, value) {
  if (!ALLOWED_TEXT_FIELDS.has(field)) return;
  const photo = photoDataList.find((p) => p.id === id);
  if (!photo) return;
  const maxLength = FIELD_MAX_LENGTHS[field];
  photo[field] = sanitizeText(value, maxLength, { multiline: field === 'bikou' });
  pushState();
}

function updateHeader(headerId, value) {
  if (!ALLOWED_HEADER_IDS.has(headerId)) return;
  const sanitized = sanitizeText(value, FIELD_MAX_LENGTHS.header);
  tableHeaders[headerId] = sanitized;
  document.querySelectorAll(`.header-input-${headerId}`).forEach((input) => {
    if (input !== document.activeElement) input.value = sanitized;
  });
}

function updateProjectLabel(value) {
  const sanitized = sanitizeText(value, FIELD_MAX_LENGTHS.projectLabel);
  projectLabelText = sanitized;
  document.querySelectorAll('.project-label-input').forEach((input) => {
    if (input !== document.activeElement) input.value = sanitized;
  });
  const mapHeaderLabel = document.getElementById('map-print-project-label');
  if (mapHeaderLabel) mapHeaderLabel.textContent = sanitized;
}

function createHeaderInputCell(headerId) {
  const th = document.createElement('th');
  const input = createEl(
    'input',
    `w-full text-center outline-none bg-transparent font-bold hover:bg-white/70 focus:bg-white focus:ring-2 focus:ring-blue-500/25 rounded px-1 py-0.5 transition-colors header-input-${headerId}`
  );
  input.type = 'text';
  input.maxLength = FIELD_MAX_LENGTHS.header;
  input.value = tableHeaders[headerId] ?? DEFAULT_TABLE_HEADERS[headerId];
  input.addEventListener('input', () => updateHeader(headerId, input.value));
  input.addEventListener('change', () => pushState());
  th.appendChild(input);
  return th;
}

function createPhotoCardElement(photo) {
  const frame = createEl('div', `photo-frame ${photo.selected ? 'selected' : ''}`);
  frame.id = `photo-frame-${photo.id}`;

  // 上部バー（番号バッジ & 選択チェックボックス）
  const topBar = createEl('div', 'flex justify-between items-center mb-1.5 shrink-0');
  const idBadge = createEl(
    'div',
    'w-7 h-7 bg-blue-600 text-white font-bold rounded-full flex items-center justify-center shadow-sm text-xs tabular-nums border-2 border-white ring-1 ring-blue-500/80',
    String(photo.id)
  );
  topBar.appendChild(idBadge);

  const selectWrap = createEl('div', 'no-print screen-only-chrome');
  const checkboxLabel = createEl(
    'label',
    'custom-checkbox-label cursor-pointer flex items-center gap-1.5 rounded-full px-3 py-1 shadow-sm select-none'
  );
  const checkbox = createEl('input', 'w-3.5 h-3.5 cursor-pointer accent-blue-600');
  checkbox.type = 'checkbox';
  checkbox.checked = Boolean(photo.selected);
  checkbox.addEventListener('change', () => toggleSelect(photo.id, checkbox.checked));
  checkboxLabel.appendChild(checkbox);
  checkboxLabel.appendChild(createEl('span', 'text-xs font-semibold text-slate-600 transition-colors', '選択'));
  selectWrap.appendChild(checkboxLabel);
  topBar.appendChild(selectWrap);
  frame.appendChild(topBar);

  // 台帳テーブル
  const table = createEl('table', 'photo-table');

  // 1行目: 写真セル(rowspan=5) + 工種・種別
  const row1 = document.createElement('tr');
  const imageCell = createEl('td', 'photo-image-cell');
  imageCell.rowSpan = 5;

  const imageWrapper = createEl('div', 'photo-image-wrapper group');
  const actionDock = createEl('div', 'photo-action-dock no-print screen-only-chrome');

  const btnRotateLeft = createEl(
    'button',
    'p-1.5 rounded-full text-slate-200 hover:text-white hover:bg-white/15 transition'
  );
  btnRotateLeft.type = 'button';
  btnRotateLeft.title = '左へ回転';
  btnRotateLeft.appendChild(createIconEl('rotate-ccw', 'w-4 h-4'));
  btnRotateLeft.addEventListener('click', () => rotatePhoto(photo.id, 'ccw'));

  const btnMarkup = createEl(
    'button',
    'p-1.5 rounded-full text-emerald-300 hover:text-emerald-200 hover:bg-emerald-500/25 transition'
  );
  btnMarkup.type = 'button';
  btnMarkup.title = '画像に書き込み';
  btnMarkup.appendChild(createIconEl('pen-tool', 'w-4 h-4'));
  btnMarkup.addEventListener('click', () => openMarkupModal(photo.id));

  const btnAdjust = createEl(
    'button',
    'p-1.5 rounded-full text-blue-300 hover:text-blue-200 hover:bg-blue-500/25 transition'
  );
  btnAdjust.type = 'button';
  btnAdjust.title = '明るさ・色合い調整';
  btnAdjust.appendChild(createIconEl('sliders-horizontal', 'w-4 h-4'));
  btnAdjust.addEventListener('click', () => openAdjustModal(photo.id));

  const btnRotateRight = createEl(
    'button',
    'p-1.5 rounded-full text-slate-200 hover:text-white hover:bg-white/15 transition'
  );
  btnRotateRight.type = 'button';
  btnRotateRight.title = '右へ回転';
  btnRotateRight.appendChild(createIconEl('rotate-cw', 'w-4 h-4'));
  btnRotateRight.addEventListener('click', () => rotatePhoto(photo.id, 'cw'));

  actionDock.append(
    btnRotateLeft,
    createEl('div', 'w-px h-3.5 bg-white/15 mx-0.5'),
    btnMarkup,
    btnAdjust,
    createEl('div', 'w-px h-3.5 bg-white/15 mx-0.5'),
    btnRotateRight
  );
  imageWrapper.appendChild(actionDock);

  const photoImg = document.createElement('img');
  photoImg.id = `photo-img-${photo.id}`;
  photoImg.alt = '現場写真';
  if (isSafeImageDataUrl(photo.dataUrl)) {
    photoImg.src = photo.dataUrl;
  }
  imageWrapper.appendChild(photoImg);
  imageCell.appendChild(imageWrapper);
  row1.appendChild(imageCell);

  row1.appendChild(createHeaderInputCell(1));
  const tdKoshu = document.createElement('td');
  const koshuInput = createEl(
    'input',
    'w-full text-sm outline-none bg-transparent hover:bg-slate-50/80 focus:bg-white focus:ring-2 focus:ring-blue-500/25 rounded px-1 py-0.5 transition-colors'
  );
  koshuInput.type = 'text';
  koshuInput.maxLength = FIELD_MAX_LENGTHS.koshu;
  koshuInput.placeholder = '例：舗装工 / 掘削';
  koshuInput.value = photo.koshu || '';
  koshuInput.addEventListener('change', () => updateTextData(photo.id, 'koshu', koshuInput.value));
  tdKoshu.appendChild(koshuInput);
  row1.appendChild(tdKoshu);
  table.appendChild(row1);

  // 2行目: 測点・位置
  const row2 = document.createElement('tr');
  row2.appendChild(createHeaderInputCell(2));
  const tdSokuten = document.createElement('td');
  const sokutenInput = createEl(
    'input',
    'w-full text-sm outline-none bg-transparent hover:bg-slate-50/80 focus:bg-white focus:ring-2 focus:ring-blue-500/25 rounded px-1 py-0.5 transition-colors'
  );
  sokutenInput.type = 'text';
  sokutenInput.maxLength = FIELD_MAX_LENGTHS.sokuten;
  sokutenInput.placeholder = '例：No.1 + 5.0';
  sokutenInput.value = photo.sokuten || '';
  sokutenInput.addEventListener('change', () => updateTextData(photo.id, 'sokuten', sokutenInput.value));
  tdSokuten.appendChild(sokutenInput);
  row2.appendChild(tdSokuten);
  table.appendChild(row2);

  // 3行目: 撮影日時
  const row3 = document.createElement('tr');
  row3.appendChild(createHeaderInputCell(3));
  row3.appendChild(createEl('td', 'text-sm text-slate-700 tabular-nums px-1', photo.date));
  table.appendChild(row3);

  // 4行目: GPS座標
  const row4 = document.createElement('tr');
  row4.appendChild(createHeaderInputCell(4));
  const tdLoc = createEl('td', 'text-[11px] text-slate-500 font-mono tracking-tight tabular-nums px-1');
  if (isValidPhotoLocation(photo)) {
    tdLoc.appendChild(
      document.createTextNode(`N ${photo.lat.toFixed(5)}, E ${photo.lng.toFixed(5)}`)
    );
    if (typeof photo.direction === 'number' && Number.isFinite(photo.direction)) {
      const normalizedDir = ((photo.direction % 360) + 360) % 360;
      const dirSpan = createEl('span', 'ml-2 text-slate-500 font-sans', `(撮影方向: ${normalizedDir.toFixed(1)}°)`);
      tdLoc.appendChild(dirSpan);
    }
  } else {
    tdLoc.textContent = '位置情報なし';
  }
  row4.appendChild(tdLoc);
  table.appendChild(row4);

  // 5行目: 備考・説明
  const row5 = document.createElement('tr');
  row5.appendChild(createHeaderInputCell(5));
  const tdBikou = createEl('td', 'align-top relative p-0');
  const bikouWrap = createEl('div', 'absolute inset-0 p-1');
  const bikouArea = createEl(
    'textarea',
    'w-full h-full text-sm outline-none resize-none leading-relaxed bg-transparent hover:bg-slate-50/80 focus:bg-white focus:ring-2 focus:ring-blue-500/25 rounded px-1 py-0.5 transition-colors'
  );
  bikouArea.maxLength = FIELD_MAX_LENGTHS.bikou;
  bikouArea.placeholder = '施工状況や特記事項を入力してください...';
  bikouArea.value = photo.bikou || '';
  bikouArea.addEventListener('change', () => updateTextData(photo.id, 'bikou', bikouArea.value));
  bikouWrap.appendChild(bikouArea);
  tdBikou.appendChild(bikouWrap);
  row5.appendChild(tdBikou);
  table.appendChild(row5);

  frame.appendChild(table);
  return frame;
}

function createPageHeaderElement(projectName) {
  const header = createEl('div', 'flex justify-between items-end border-b-2 border-gray-800 pb-2 mb-3 shrink-0');
  header.appendChild(createEl('div', 'text-xl font-bold tracking-widest', '写真管理台帳'));

  const rightWrap = createEl('div', 'text-sm font-medium flex items-center');
  const labelInput = createEl(
    'input',
    'w-20 text-right outline-none bg-transparent font-medium hover:bg-slate-50 focus:bg-white focus:ring-2 focus:ring-blue-500/25 rounded px-1 transition-colors project-label-input'
  );
  labelInput.type = 'text';
  labelInput.maxLength = FIELD_MAX_LENGTHS.projectLabel;
  labelInput.value = projectLabelText;
  labelInput.addEventListener('input', () => updateProjectLabel(labelInput.value));
  labelInput.addEventListener('change', () => pushState());

  const nameSpan = createEl(
    'span',
    'border-b border-gray-400 px-2 project-name-display min-w-[150px]',
    projectName
  );
  rightWrap.append(labelInput, nameSpan);
  header.appendChild(rightWrap);
  return header;
}

function renderReport() {
  reportContainer.replaceChildren();

  const projectName = sanitizeText(projectNameInput.value, FIELD_MAX_LENGTHS.projectName) || '工事名未入力';
  const pagesCount = Math.ceil(photoDataList.length / PHOTOS_PER_PAGE);

  for (let p = 0; p < pagesCount; p++) {
    const pageStartIndex = p * PHOTOS_PER_PAGE;
    const pagePhotos = photoDataList.slice(pageStartIndex, pageStartIndex + PHOTOS_PER_PAGE);

    const pageDiv = createEl('div', 'report-page');
    pageDiv.appendChild(createPageHeaderElement(projectName));

    const grid = createEl('div', 'flex-1 grid grid-rows-3 gap-2 min-h-0');
    pagePhotos.forEach((photo) => {
      grid.appendChild(createPhotoCardElement(photo));
    });
    pageDiv.appendChild(grid);
    reportContainer.appendChild(pageDiv);
  }

  updatePhotoStats();
  refreshIcons();
}

function triggerPrint() {
  document.body.classList.add('print-preview-mode');
  showModal('print-preview-bar');
  zoomControls.style.display = 'none';
  document.getElementById('sort-controls').style.display = 'none';

  if (map) {
    map.invalidateSize();
    if (markers.length > 0) {
      const bounds = L.latLngBounds();
      photoDataList.forEach((photo) => {
        if (isValidPhotoLocation(photo)) bounds.extend([photo.lat, photo.lng]);
      });
      map.fitBounds(bounds, { padding: [30, 30], maxZoom: 20, animate: false });
    }
  }
  refreshIcons();
}

function exitPrintPreview() {
  document.body.classList.remove('print-preview-mode');
  hideModal('print-preview-bar');
  zoomControls.style.display = '';
  document.getElementById('sort-controls').style.display = '';

  if (map) {
    map.invalidateSize();
    if (markers.length > 0) {
      const bounds = L.latLngBounds();
      photoDataList.forEach((photo) => {
        if (isValidPhotoLocation(photo)) bounds.extend([photo.lat, photo.lng]);
      });
      map.fitBounds(bounds, { padding: [30, 30], maxZoom: 20, animate: false });
    }
  }
}

function updateSortButtonsVisibility() {
  const selectedCount = photoDataList.filter((p) => p.selected).length;
  const sortControls = document.getElementById('sort-controls');
  const badge = document.getElementById('selected-count-badge');
  if (badge) badge.textContent = `${selectedCount}件選択`;
  if (!sortControls) return;
  if (selectedCount > 0) {
    sortControls.classList.remove('opacity-0', 'translate-y-4', 'pointer-events-none');
  } else {
    sortControls.classList.add('opacity-0', 'translate-y-4', 'pointer-events-none');
  }
}

function toggleSelect(id, checked) {
  const photo = photoDataList.find((p) => p.id === id);
  if (photo) photo.selected = Boolean(checked);
  updateSortButtonsVisibility();

  const frame = document.getElementById(`photo-frame-${id}`);
  if (frame) frame.classList.toggle('selected', Boolean(checked));
}

function clearSelection() {
  photoDataList.forEach((photo) => {
    photo.selected = false;
  });
  document.querySelectorAll('.photo-frame input[type="checkbox"]').forEach((cb) => {
    cb.checked = false;
  });
  document.querySelectorAll('.photo-frame').forEach((frame) => {
    frame.classList.remove('selected');
  });
  updateSortButtonsVisibility();
}

function updateIdsAndRender() {
  photoDataList.forEach((p, index) => {
    p.id = index + 1;
  });
  renderReport();
  updateMap(false);
  updateSortButtonsVisibility();
}

function fitZoomToScreen(forceAuto = false) {
  const mainContent = document.querySelector('.main-content');
  if (!mainContent) return;
  if (forceAuto) isManualZoomed = false;
  const a4WidthPx = (210 / 25.4) * 96;
  const availableWidth = mainContent.clientWidth - 88;
  let targetZoom = Math.floor((availableWidth / a4WidthPx) * 100);
  targetZoom = clampInt(
    targetZoom,
    Number.parseInt(zoomSlider.min, 10),
    Number.parseInt(zoomSlider.max, 10),
    100
  );
  zoomSlider.value = String(targetZoom);
  zoomSlider.dispatchEvent(new Event('input', { bubbles: true }));
}

function changeZoom(delta) {
  isManualZoomed = true;
  const newVal = clampInt(
    Number.parseInt(zoomSlider.value, 10) + delta,
    Number.parseInt(zoomSlider.min, 10),
    Number.parseInt(zoomSlider.max, 10),
    100
  );
  zoomSlider.value = String(newVal);
  zoomSlider.dispatchEvent(new Event('input'));
}

function updateZoomVisibility() {
  if (photoDataList.length > 0) {
    zoomControls.classList.remove('opacity-0', 'pointer-events-none');
  } else {
    zoomControls.classList.add('opacity-0', 'pointer-events-none');
  }
}

function moveSelectedUp() {
  let moved = false;
  for (let i = 1; i < photoDataList.length; i++) {
    if (photoDataList[i].selected && !photoDataList[i - 1].selected) {
      const temp = photoDataList[i];
      photoDataList[i] = photoDataList[i - 1];
      photoDataList[i - 1] = temp;
      moved = true;
    }
  }
  if (moved) {
    updateIdsAndRender();
    pushState();
  }
}

function moveSelectedDown() {
  let moved = false;
  for (let i = photoDataList.length - 2; i >= 0; i--) {
    if (photoDataList[i].selected && !photoDataList[i + 1].selected) {
      const temp = photoDataList[i];
      photoDataList[i] = photoDataList[i + 1];
      photoDataList[i + 1] = temp;
      moved = true;
    }
  }
  if (moved) {
    updateIdsAndRender();
    pushState();
  }
}

function confirmDeleteSelected() {
  showModal('delete-confirm-modal');
}

function closeDeleteConfirmModal() {
  hideModal('delete-confirm-modal');
}

function executeDeleteSelected() {
  closeDeleteConfirmModal();
  photoDataList = photoDataList.filter((photo) => !photo.selected);
  updateIdsAndRender();

  if (photoDataList.length === 0) {
    if (emptyState) emptyState.style.display = 'flex';
    updateZoomVisibility();
    fileInput.value = '';
    const warningEl = document.getElementById('no-location-warning');
    if (warningEl) {
      warningEl.classList.add('hidden');
      warningEl.classList.remove('flex');
    }
  }
  pushState();
}

async function rotatePhoto(photoId, direction) {
  const photo = photoDataList.find((p) => p.id === photoId);
  if (!photo) return;
  const degrees = direction === 'cw' ? 90 : -90;

  if (!isSafeImageDataUrl(photo.pureDataUrl)) {
    if (!isSafeImageDataUrl(photo.dataUrl)) {
      showAlertModal('画像の回転に失敗しました。');
      return;
    }
    photo.pureDataUrl = photo.dataUrl;
  }

  loadingText.textContent = '画像を回転中...';
  loadingOverlay.classList.add('active');

  try {
    const rotateImage = (imgSrc, isPng = false) => {
      if (!imgSrc || !isSafeImageDataUrl(imgSrc)) return null;
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          if (!validateImageDimensions(img.naturalWidth, img.naturalHeight)) {
            reject(new Error('Invalid image dimensions'));
            return;
          }
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas context unavailable'));
            return;
          }
          if (Math.abs(degrees) === 90 || Math.abs(degrees) === 270) {
            canvas.width = img.naturalHeight;
            canvas.height = img.naturalWidth;
          } else {
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
          }
          ctx.translate(canvas.width / 2, canvas.height / 2);
          ctx.rotate((degrees * Math.PI) / 180);
          ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
          const output = canvas.toDataURL(isPng ? 'image/png' : 'image/jpeg', 0.9);
          if (!isSafeImageDataUrl(output)) {
            reject(new Error('Rotated image failed validation'));
            return;
          }
          resolve(output);
        };
        img.onerror = () => reject(new Error('Image decode failed'));
        img.src = imgSrc;
      });
    };

    photo.pureDataUrl = await rotateImage(photo.pureDataUrl, false);
    if (photo.markupDataUrl && isSafeImageDataUrl(photo.markupDataUrl)) {
      photo.markupDataUrl = await rotateImage(photo.markupDataUrl, true);
    }

    await rebuildPhotoDataUrl(photo);
    const imgElement = document.getElementById(`photo-img-${photo.id}`);
    if (imgElement && isSafeImageDataUrl(photo.dataUrl)) {
      imgElement.src = photo.dataUrl;
    }

    updateMap(false);
    pushState();
  } catch (err) {
    console.error('回転エラー:', err);
    showAlertModal('画像の回転に失敗しました。');
  } finally {
    loadingOverlay.classList.remove('active');
  }
}

function openAdjustModal(photoId) {
  const photo = photoDataList.find((p) => p.id === photoId);
  if (!photo) return;

  const baseSrc = isSafeImageDataUrl(photo.pureDataUrl)
    ? photo.pureDataUrl
    : isSafeImageDataUrl(photo.dataUrl)
      ? photo.dataUrl
      : null;
  if (!baseSrc) {
    showAlertModal('画像データを読み込めませんでした。');
    return;
  }

  photo.pureDataUrl = baseSrc;
  photo.adjustments = sanitizeAdjustments(photo.adjustments);
  currentAdjustPhotoId = photoId;

  const previewBase = document.getElementById('adjust-preview-base');
  const markupImg = document.getElementById('adjust-preview-markup');
  previewBase.src = baseSrc;

  if (photo.markupDataUrl && isSafeImageDataUrl(photo.markupDataUrl)) {
    markupImg.src = photo.markupDataUrl;
    markupImg.classList.remove('hidden');
  } else {
    markupImg.src = '';
    markupImg.classList.add('hidden');
  }

  document.getElementById('slider-brightness').value = String(photo.adjustments.brightness);
  document.getElementById('slider-contrast').value = String(photo.adjustments.contrast);
  document.getElementById('slider-saturate').value = String(photo.adjustments.saturate);

  updateAdjustPreview();
  showModal('adjust-modal');
  refreshIcons();
}

function closeAdjustModal() {
  hideModal('adjust-modal');
  currentAdjustPhotoId = null;
  const previewBase = document.getElementById('adjust-preview-base');
  const markupImg = document.getElementById('adjust-preview-markup');
  if (previewBase) {
    previewBase.style.filter = '';
    previewBase.src = '';
  }
  if (markupImg) {
    markupImg.src = '';
    markupImg.classList.add('hidden');
  }
}

function updateAdjustPreview() {
  const b = clampInt(document.getElementById('slider-brightness').value, 30, 170, 100);
  const c = clampInt(document.getElementById('slider-contrast').value, 30, 170, 100);
  const s = clampInt(document.getElementById('slider-saturate').value, 0, 200, 100);

  document.getElementById('val-brightness').textContent = `${b}%`;
  document.getElementById('val-contrast').textContent = `${c}%`;
  document.getElementById('val-saturate').textContent = `${s}%`;
  document.getElementById('adjust-preview-base').style.filter =
    `brightness(${b}%) contrast(${c}%) saturate(${s}%)`;
}

function resetAdjustments() {
  document.getElementById('slider-brightness').value = '100';
  document.getElementById('slider-contrast').value = '100';
  document.getElementById('slider-saturate').value = '100';
  updateAdjustPreview();
}

async function applyAdjustments() {
  if (!currentAdjustPhotoId) return;
  const photo = photoDataList.find((p) => p.id === currentAdjustPhotoId);
  if (!photo) return;

  const adjustments = sanitizeAdjustments({
    brightness: document.getElementById('slider-brightness').value,
    contrast: document.getElementById('slider-contrast').value,
    saturate: document.getElementById('slider-saturate').value
  });

  loadingText.textContent = '画像を調整中...';
  loadingOverlay.classList.add('active');

  try {
    photo.adjustments = adjustments;
    await rebuildPhotoDataUrl(photo);
    const imgElement = document.getElementById(`photo-img-${photo.id}`);
    if (imgElement && isSafeImageDataUrl(photo.dataUrl)) {
      imgElement.src = photo.dataUrl;
    }
    updateMap(false);
    pushState();
  } catch (err) {
    console.error('画像調整エラー:', err);
    showAlertModal('画像の調整に失敗しました。');
  } finally {
    loadingOverlay.classList.remove('active');
    closeAdjustModal();
  }
}

// --- 画像マークアップ（書き込み）機能 ---
function getValidatedMarkupColor() {
  const input = document.getElementById('markup-color');
  return sanitizeHexColor(input ? input.value : '#ef4444');
}

function getValidatedMarkupSize() {
  const slider = document.getElementById('markup-size');
  return clampInt(slider ? slider.value : 5, 2, 10, 5);
}

function syncMarkupSizeDisplay() {
  const sizeVal = document.getElementById('markup-size-val');
  if (sizeVal) sizeVal.textContent = `${getValidatedMarkupSize()}px`;
}

function syncMarkupColorSwatches(hex) {
  const normalized = sanitizeHexColor(hex);
  document.querySelectorAll('.color-swatch[data-color]').forEach((swatch) => {
    swatch.classList.toggle('is-active', sanitizeHexColor(swatch.dataset.color, '') === normalized);
  });
}

function setMarkupColor(hex) {
  const safeHex = sanitizeHexColor(hex);
  const colorInput = document.getElementById('markup-color');
  if (colorInput) colorInput.value = safeHex;
  syncMarkupColorSwatches(safeHex);
  if (isTyping && textInput) {
    textInput.style.color = safeHex;
  }
}

function changeMarkupSize(delta) {
  const slider = document.getElementById('markup-size');
  if (!slider) return;
  const newVal = clampInt(
    Number.parseInt(slider.value, 10) + delta,
    Number.parseInt(slider.min, 10),
    Number.parseInt(slider.max, 10),
    5
  );
  slider.value = String(newVal);
  syncMarkupSizeDisplay();
}

function setMarkupTool(toolName) {
  const allowedTools = new Set(['pen', 'line', 'arrow', 'circle', 'rect', 'text']);
  if (!allowedTools.has(toolName)) return;
  commitMarkupText();
  currentTool = toolName;
  document.querySelectorAll('.markup-tool-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.tool === toolName);
  });
  markupCanvas.parentElement.style.cursor = toolName === 'text' ? 'text' : 'crosshair';
}

function getPointerPos(e, canvas) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
  const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
  let clientX = e.clientX;
  let clientY = e.clientY;

  if (e.touches && e.touches.length > 0) {
    clientX = e.touches[0].clientX;
    clientY = e.touches[0].clientY;
  } else if (e.changedTouches && e.changedTouches.length > 0) {
    clientX = e.changedTouches[0].clientX;
    clientY = e.changedTouches[0].clientY;
  }

  return {
    x: (clientX - rect.left) * scaleX,
    y: (clientY - rect.top) * scaleY
  };
}

function saveMarkupState() {
  markupHistory.push(markupCanvas.toDataURL('image/png'));
  markupRedoHistory = [];
  if (markupHistory.length > 20) markupHistory.shift();
}

function restoreMarkupSnapshot(imgData) {
  if (!isSafeImageDataUrl(imgData)) return;
  const img = new Image();
  img.onload = () => {
    markupCtx.clearRect(0, 0, markupCanvas.width, markupCanvas.height);
    markupCtx.drawImage(img, 0, 0);
  };
  img.src = imgData;
}

function undoMarkup() {
  commitMarkupText();
  if (markupHistory.length > 0) {
    markupRedoHistory.push(markupCanvas.toDataURL('image/png'));
    restoreMarkupSnapshot(markupHistory.pop());
  }
}

function redoMarkup() {
  commitMarkupText();
  if (markupRedoHistory.length > 0) {
    markupHistory.push(markupCanvas.toDataURL('image/png'));
    restoreMarkupSnapshot(markupRedoHistory.pop());
  }
}

function clearMarkup() {
  commitMarkupText();
  saveMarkupState();
  markupCtx.clearRect(0, 0, markupCanvas.width, markupCanvas.height);
}

function setStrokeStyleWithOutline(ctx, color, size, isOutline) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (isOutline) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = size + 4;
  } else {
    ctx.strokeStyle = sanitizeHexColor(color);
    ctx.lineWidth = size;
  }
}

function commitMarkupText() {
  if (!isTyping) return;
  const text = sanitizeText(textInput.value, FIELD_MAX_LENGTHS.markupText, { multiline: true });
  if (text.trim() !== '') {
    saveMarkupState();
    const color = getValidatedMarkupColor();
    const size = getValidatedMarkupSize();
    const fontSize = size * 4 + 5;

    markupCtx.font = `bold ${fontSize}px sans-serif`;
    markupCtx.textAlign = 'left';
    markupCtx.textBaseline = 'top';

    const lines = text.split('\n');
    let currentY = textY - fontSize / 2;
    lines.forEach((line) => {
      markupCtx.strokeStyle = '#ffffff';
      markupCtx.lineWidth = 4;
      markupCtx.lineJoin = 'round';
      markupCtx.strokeText(line, textX, currentY);

      markupCtx.fillStyle = color;
      markupCtx.fillText(line, textX, currentY);
      currentY += fontSize * 1.2;
    });
  }

  textInput.value = '';
  textInput.style.display = 'none';
  textInput.classList.add('hidden');
  isTyping = false;
}

function openMarkupModal(photoId) {
  const photo = photoDataList.find((p) => p.id === photoId);
  if (!photo) return;

  const baseSrc = isSafeImageDataUrl(photo.pureDataUrl)
    ? photo.pureDataUrl
    : isSafeImageDataUrl(photo.dataUrl)
      ? photo.dataUrl
      : null;
  if (!baseSrc) {
    showAlertModal('画像データを読み込めませんでした。');
    return;
  }

  photo.pureDataUrl = baseSrc;
  currentEditingPhotoId = photoId;
  markupHistory = [];
  markupRedoHistory = [];
  setMarkupTool('pen');

  const img = new Image();
  img.onload = () => {
    if (!validateImageDimensions(img.naturalWidth, img.naturalHeight)) {
      showAlertModal('画像サイズが不正なため編集できません。');
      return;
    }

    const maxWidth = window.innerWidth * 0.9;
    const maxHeight = window.innerHeight * 0.7;
    let width = img.naturalWidth;
    let height = img.naturalHeight;

    if (width > maxWidth || height > maxHeight) {
      const ratio = Math.min(maxWidth / width, maxHeight / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }

    const bgImg = document.getElementById('markup-bg-img');
    bgImg.src = baseSrc;
    bgImg.width = width;
    bgImg.height = height;
    const { brightness, contrast, saturate } = sanitizeAdjustments(photo.adjustments);
    bgImg.style.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%)`;

    markupCanvas.width = width;
    markupCanvas.height = height;
    overlayCanvas.width = width;
    overlayCanvas.height = height;

    textInput.style.display = 'none';
    textInput.classList.add('hidden');
    isTyping = false;

    markupCtx.clearRect(0, 0, width, height);
    if (photo.markupDataUrl && isSafeImageDataUrl(photo.markupDataUrl)) {
      const mImg = new Image();
      mImg.onload = () => {
        if (validateImageDimensions(mImg.naturalWidth, mImg.naturalHeight)) {
          markupCtx.drawImage(mImg, 0, 0, width, height);
        }
      };
      mImg.src = photo.markupDataUrl;
    }

    showModal('markup-modal');
  };
  img.src = baseSrc;
}

function closeMarkupModal() {
  commitMarkupText();
  hideModal('markup-modal');
  currentEditingPhotoId = null;
  const bgImg = document.getElementById('markup-bg-img');
  if (bgImg) {
    bgImg.src = '';
    bgImg.style.filter = '';
  }
  textInput.style.display = 'none';
  textInput.classList.add('hidden');
  markupHistory = [];
  markupRedoHistory = [];
}

async function saveMarkup() {
  commitMarkupText();
  if (!currentEditingPhotoId) return;
  const photo = photoDataList.find((p) => p.id === currentEditingPhotoId);
  if (!photo) return;

  loadingText.textContent = '書き込みを保存中...';
  loadingOverlay.classList.add('active');

  try {
    const markupOutput = markupCanvas.toDataURL('image/png');
    if (!isSafeImageDataUrl(markupOutput)) {
      throw new Error('Markup export failed validation');
    }
    photo.markupDataUrl = markupOutput;
    await rebuildPhotoDataUrl(photo);

    const imgElement = document.getElementById(`photo-img-${photo.id}`);
    if (imgElement && isSafeImageDataUrl(photo.dataUrl)) {
      imgElement.src = photo.dataUrl;
    }

    updateMap(false);
    pushState();
  } catch (err) {
    console.error('保存エラー:', err);
    showAlertModal('画像の保存に失敗しました。');
  } finally {
    loadingOverlay.classList.remove('active');
    closeMarkupModal();
  }
}

function bindStaticEvents() {
  const bindClick = (id, handler) => {
    const node = document.getElementById(id);
    if (node) node.addEventListener('click', handler);
  };

  bindClick('btn-print-now', () => window.print());
  bindClick('btn-exit-print-preview', exitPrintPreview);
  bindClick('btn-zoom-fit', () => fitZoomToScreen(true));
  bindClick('btn-zoom-out', () => changeZoom(-10));
  bindClick('btn-zoom-in', () => changeZoom(10));
  bindClick('btn-move-up', moveSelectedUp);
  bindClick('btn-move-down', moveSelectedDown);
  bindClick('btn-delete-selected', confirmDeleteSelected);
  bindClick('btn-clear-selection', clearSelection);
  bindClick('btn-undo', undo);
  bindClick('btn-redo', redo);
  bindClick('btn-add-photos', () => fileInput.click());
  bindClick('btn-empty-add-photos', () => fileInput.click());
  bindClick('btn-clear-all', clearAllData);
  bindClick('btn-trigger-print', triggerPrint);
  bindClick('fit-map-btn', fitMapToBounds);
  bindClick('btn-confirm-cancel', closeConfirmModal);
  bindClick('btn-confirm-execute', executeClearAll);
  bindClick('btn-delete-cancel', closeDeleteConfirmModal);
  bindClick('btn-delete-execute', executeDeleteSelected);
  bindClick('btn-alert-ok', closeAlertModal);
  bindClick('btn-adjust-close-x', closeAdjustModal);
  bindClick('btn-adjust-reset', resetAdjustments);
  bindClick('btn-adjust-cancel', closeAdjustModal);
  bindClick('btn-adjust-apply', applyAdjustments);
  bindClick('btn-markup-undo', undoMarkup);
  bindClick('btn-markup-redo', redoMarkup);
  bindClick('btn-markup-clear', clearMarkup);
  bindClick('btn-markup-close-x', closeMarkupModal);
  bindClick('btn-markup-size-down', () => changeMarkupSize(-1));
  bindClick('btn-markup-size-up', () => changeMarkupSize(1));
  bindClick('btn-markup-cancel', closeMarkupModal);
  bindClick('btn-markup-save', saveMarkup);

  ['slider-brightness', 'slider-contrast', 'slider-saturate'].forEach((id) => {
    const slider = document.getElementById(id);
    if (slider) slider.addEventListener('input', updateAdjustPreview);
  });

  document.querySelectorAll('.markup-tool-btn[data-tool]').forEach((btn) => {
    btn.addEventListener('click', () => setMarkupTool(btn.dataset.tool));
  });

  document.querySelectorAll('.color-swatch[data-color]').forEach((swatch) => {
    swatch.addEventListener('click', () => setMarkupColor(swatch.dataset.color));
  });

  const markupColorInput = document.getElementById('markup-color');
  if (markupColorInput) {
    markupColorInput.addEventListener('input', (e) => {
      const safeHex = sanitizeHexColor(e.target.value);
      syncMarkupColorSwatches(safeHex);
      if (isTyping && textInput) textInput.style.color = safeHex;
    });
  }

  const markupSizeSlider = document.getElementById('markup-size');
  if (markupSizeSlider) {
    markupSizeSlider.addEventListener('input', syncMarkupSizeDisplay);
    syncMarkupSizeDisplay();
  }

  projectNameInput.addEventListener('input', function () {
    syncProjectDisplays(this.value);
    requestSave();
  });
  projectNameInput.addEventListener('change', () => pushState());

  dropZone.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', function () {
    handleFiles(this.files);
    this.value = '';
  });

  ['dragenter', 'dragover', 'dragleave', 'drop'].forEach((eventName) => {
    document.addEventListener(
      eventName,
      (e) => {
        e.preventDefault();
        e.stopPropagation();
      },
      false
    );
  });

  document.addEventListener('dragenter', (e) => {
    if (e.dataTransfer && e.dataTransfer.types.includes('Files')) {
      globalDropOverlay.classList.remove('hidden');
      globalDropOverlay.classList.add('flex');
    }
  });

  document.addEventListener('dragover', (e) => {
    if (e.dataTransfer && e.dataTransfer.types.includes('Files')) {
      globalDropOverlay.classList.remove('hidden');
      globalDropOverlay.classList.add('flex');
    }
  });

  document.addEventListener('dragleave', (e) => {
    if (e.relatedTarget === null || e.relatedTarget.nodeName === 'HTML') {
      globalDropOverlay.classList.add('hidden');
      globalDropOverlay.classList.remove('flex');
    }
  });

  document.addEventListener('drop', (e) => {
    globalDropOverlay.classList.add('hidden');
    globalDropOverlay.classList.remove('flex');
    if (e.dataTransfer && e.dataTransfer.files) {
      handleFiles(e.dataTransfer.files);
    }
  });

  zoomSlider.addEventListener('input', function (e) {
    if (e.isTrusted) isManualZoomed = true;
    const val = clampInt(
      this.value,
      Number.parseInt(this.min, 10),
      Number.parseInt(this.max, 10),
      100
    );
    zoomValue.textContent = `${val}%`;
    reportContainer.style.zoom = String(val / 100);
  });

  zoomControls.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      isManualZoomed = true;
      if (e.deltaY < 0) changeZoom(10);
      else if (e.deltaY > 0) changeZoom(-10);
    },
    { passive: false }
  );

  window.addEventListener('resize', () => {
    if (!isManualZoomed && photoDataList.length > 0) {
      clearTimeout(resizeTimeout);
      resizeTimeout = setTimeout(() => fitZoomToScreen(false), 200);
    }
  });

  window.addEventListener('beforeprint', () => {
    if (map) map.invalidateSize();
  });

  if (window.matchMedia) {
    window.matchMedia('print').addEventListener('change', (mql) => {
      if (mql.matches && map) map.invalidateSize();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const markupModal = document.getElementById('markup-modal');
      if (markupModal && !markupModal.classList.contains('hidden')) {
        if (isTyping) commitMarkupText();
        else closeMarkupModal();
        return;
      }
      const adjustModal = document.getElementById('adjust-modal');
      if (adjustModal && !adjustModal.classList.contains('hidden')) {
        closeAdjustModal();
        return;
      }
      const duplicateModal = document.getElementById('duplicate-confirm-modal');
      if (duplicateModal && !duplicateModal.classList.contains('hidden')) {
        if (pendingDuplicateCancel) pendingDuplicateCancel();
        return;
      }
      const alertModal = document.getElementById('alert-modal');
      if (alertModal && !alertModal.classList.contains('hidden')) {
        closeAlertModal();
        return;
      }
      const deleteModal = document.getElementById('delete-confirm-modal');
      if (deleteModal && !deleteModal.classList.contains('hidden')) {
        closeDeleteConfirmModal();
        return;
      }
      const confirmModal = document.getElementById('confirm-modal');
      if (confirmModal && !confirmModal.classList.contains('hidden')) {
        closeConfirmModal();
        return;
      }
      if (document.body.classList.contains('print-preview-mode')) {
        exitPrintPreview();
        return;
      }
    }

    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;

    if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
      e.preventDefault();
      undo();
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) {
      e.preventDefault();
      redo();
    }
  });

  [
    ['confirm-modal', closeConfirmModal],
    ['delete-confirm-modal', closeDeleteConfirmModal],
    ['alert-modal', closeAlertModal],
    ['adjust-modal', closeAdjustModal]
  ].forEach(([modalId, closeFn]) => {
    const modalEl = document.getElementById(modalId);
    if (modalEl) {
      modalEl.addEventListener('click', (e) => {
        if (e.target === modalEl) closeFn();
      });
    }
  });

  overlayCanvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.type !== 'touchstart') return;

    if (isTyping && currentTool !== 'text') {
      commitMarkupText();
      return;
    }

    const pos = getPointerPos(e, overlayCanvas);
    startX = pos.x;
    startY = pos.y;

    if (currentTool === 'text') {
      e.stopPropagation();
      if (isTyping) commitMarkupText();

      const color = getValidatedMarkupColor();
      const size = getValidatedMarkupSize();
      const fontSize = size * 4 + 5;

      textX = startX;
      textY = startY;
      isTyping = true;

      const rect = overlayCanvas.getBoundingClientRect();
      const scaleX = overlayCanvas.width > 0 ? rect.width / overlayCanvas.width : 1;
      const scaleY = overlayCanvas.height > 0 ? rect.height / overlayCanvas.height : 1;

      textInput.value = '';
      textInput.style.left = `${startX * scaleX}px`;
      textInput.style.top = `${startY * scaleY - fontSize / 2}px`;
      textInput.style.color = color;
      textInput.style.fontSize = `${fontSize * scaleY}px`;
      textInput.style.lineHeight = '1.2';
      textInput.style.display = 'block';
      textInput.classList.remove('hidden');

      setTimeout(() => textInput.focus(), 10);
      return;
    }

    isDrawing = true;
    saveMarkupState();
    if (currentTool === 'pen') {
      freehandPoints = [{ x: startX, y: startY }];
    }
  });

  overlayCanvas.addEventListener('pointermove', (e) => {
    if (!isDrawing) return;
    const pos = getPointerPos(e, overlayCanvas);
    const x = pos.x;
    const y = pos.y;
    const color = getValidatedMarkupColor();
    const size = getValidatedMarkupSize();

    overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

    if (currentTool === 'pen') {
      freehandPoints.push({ x, y });
      [true, false].forEach((isOutline) => {
        overlayCtx.beginPath();
        overlayCtx.moveTo(freehandPoints[0].x, freehandPoints[0].y);
        for (let i = 1; i < freehandPoints.length; i++) {
          overlayCtx.lineTo(freehandPoints[i].x, freehandPoints[i].y);
        }
        setStrokeStyleWithOutline(overlayCtx, color, size, isOutline);
        overlayCtx.stroke();
      });
    } else if (currentTool === 'line') {
      [true, false].forEach((isOutline) => {
        overlayCtx.beginPath();
        overlayCtx.moveTo(startX, startY);
        overlayCtx.lineTo(x, y);
        setStrokeStyleWithOutline(overlayCtx, color, size, isOutline);
        overlayCtx.stroke();
      });
    } else if (currentTool === 'rect') {
      [true, false].forEach((isOutline) => {
        overlayCtx.beginPath();
        overlayCtx.rect(startX, startY, x - startX, y - startY);
        setStrokeStyleWithOutline(overlayCtx, color, size, isOutline);
        overlayCtx.stroke();
      });
    } else if (currentTool === 'circle') {
      const radiusX = Math.abs(x - startX) / 2;
      const radiusY = Math.abs(y - startY) / 2;
      const centerX = startX + (x - startX) / 2;
      const centerY = startY + (y - startY) / 2;
      [true, false].forEach((isOutline) => {
        overlayCtx.beginPath();
        overlayCtx.ellipse(centerX, centerY, radiusX, radiusY, 0, 0, 2 * Math.PI);
        setStrokeStyleWithOutline(overlayCtx, color, size, isOutline);
        overlayCtx.stroke();
      });
    } else if (currentTool === 'arrow') {
      const headlen = size * 4 + 10;
      const angle = Math.atan2(y - startY, x - startX);
      [true, false].forEach((isOutline) => {
        overlayCtx.beginPath();
        overlayCtx.moveTo(startX, startY);
        overlayCtx.lineTo(x, y);
        overlayCtx.lineTo(
          x - headlen * Math.cos(angle - Math.PI / 6),
          y - headlen * Math.sin(angle - Math.PI / 6)
        );
        overlayCtx.moveTo(x, y);
        overlayCtx.lineTo(
          x - headlen * Math.cos(angle + Math.PI / 6),
          y - headlen * Math.sin(angle + Math.PI / 6)
        );
        setStrokeStyleWithOutline(overlayCtx, color, size, isOutline);
        overlayCtx.stroke();
      });
    }
  });

  const finishStroke = () => {
    if (!isDrawing) return;
    isDrawing = false;
    markupCtx.drawImage(overlayCanvas, 0, 0);
    overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
    freehandPoints = [];
  };

  overlayCanvas.addEventListener('pointerup', finishStroke);
  overlayCanvas.addEventListener('pointerout', finishStroke);

  document.getElementById('markup-scroll-area').addEventListener('pointerdown', (e) => {
    if (e.target !== textInput && isTyping) {
      commitMarkupText();
    }
  });
}

// 初期化
refreshIcons();
initMap();
bindStaticEvents();
if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', () => loadData());
} else {
  loadData();
}
