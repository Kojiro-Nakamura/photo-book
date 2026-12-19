export const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_TOTAL_PHOTOS = 100;
export const MAX_IMAGE_DIMENSION = 16384;
export const MAX_IMAGE_PIXELS = 50_000_000;
export const MAX_DATA_URL_LENGTH = 20 * 1024 * 1024;

export const DEFAULT_TABLE_HEADERS = Object.freeze({
  1: '工種・種別',
  2: '測点・位置',
  3: '撮影日時',
  4: 'GPS座標',
  5: '備考・説明'
});

export const DEFAULT_PROJECT_LABEL = '工事名：';
export const ALLOWED_TEXT_FIELDS = new Set(['koshu', 'sokuten', 'bikou']);
export const ALLOWED_HEADER_IDS = new Set([1, 2, 3, 4, 5]);

export const FIELD_MAX_LENGTHS = Object.freeze({
  filename: 255,
  projectName: 200,
  projectLabel: 40,
  header: 40,
  koshu: 200,
  sokuten: 200,
  bikou: 2000,
  date: 64,
  markupText: 500
});

const SAFE_DATA_URL_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const EXIF_DATE_RE = /^(\d{4})[:/-](\d{1,2})[:/-](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?$/;
const HEIF_BRANDS = new Set([
  'heic',
  'heix',
  'hevc',
  'hevx',
  'heim',
  'heis',
  'hevm',
  'hevs',
  'mif1',
  'msf1'
]);
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const SINGLE_LINE_BREAKS_RE = /[\r\n]/g;
const DAY_NAMES_JA = ['日', '月', '火', '水', '木', '金', '土'];

export function isSafeImageDataUrl(value) {
  return (
    typeof value === 'string' &&
    value.length <= MAX_DATA_URL_LENGTH &&
    SAFE_DATA_URL_RE.test(value)
  );
}

export function detectImageFormat(bytes) {
  if (!(bytes instanceof Uint8Array)) return null;

  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }

  if (
    bytes.length >= PNG_SIGNATURE.length &&
    PNG_SIGNATURE.every((byte, idx) => bytes[idx] === byte)
  ) {
    return 'png';
  }

  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 && // 'f'
    bytes[5] === 0x74 && // 't'
    bytes[6] === 0x79 && // 'y'
    bytes[7] === 0x70 // 'p'
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (HEIF_BRANDS.has(brand)) {
      return 'heic';
    }
  }

  return null;
}

export function validateImageDimensions(width, height) {
  return (
    Number.isInteger(width) &&
    Number.isInteger(height) &&
    width > 0 &&
    height > 0 &&
    width <= MAX_IMAGE_DIMENSION &&
    height <= MAX_IMAGE_DIMENSION &&
    width * height <= MAX_IMAGE_PIXELS
  );
}

export function clampInt(value, min, max, fallback) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
    return fallback;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  const rounded = Math.round(num);
  return Math.min(max, Math.max(min, rounded));
}

export function sanitizeText(value, maxLength, { multiline = false } = {}) {
  if (typeof value !== 'string') return '';
  let cleaned = value.replace(CONTROL_CHARS_RE, '');
  if (!multiline) {
    cleaned = cleaned.replace(SINGLE_LINE_BREAKS_RE, '');
  }
  if (Number.isInteger(maxLength) && maxLength >= 0 && cleaned.length > maxLength) {
    cleaned = cleaned.slice(0, maxLength);
  }
  return cleaned;
}

export function sanitizeHexColor(value, fallback = '#ef4444') {
  if (typeof value === 'string' && HEX_COLOR_RE.test(value)) {
    return value.toLowerCase();
  }
  return fallback;
}

export function sanitizeCoordinates(lat, lng) {
  if (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  ) {
    return { lat, lng };
  }
  return { lat: null, lng: null };
}

export function sanitizeDirection(dir, dirRef) {
  if (dir === null || dir === undefined || dir === '' || typeof dir === 'boolean') {
    return null;
  }
  const num = Number(dir);
  if (!Number.isFinite(num) || Math.abs(num) > 3600) {
    return null;
  }
  if (!dirRef && num === 0) {
    return null;
  }
  return ((num % 360) + 360) % 360;
}

export function formatDateWithJapaneseEra(year, month, day, hours = null, minutes = null) {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    year < 1900 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }

  const hasTime = hours !== null || minutes !== null;
  if (hasTime) {
    if (
      !Number.isInteger(hours) ||
      !Number.isInteger(minutes) ||
      hours < 0 ||
      hours > 23 ||
      minutes < 0 ||
      minutes > 59
    ) {
      return null;
    }
  }

  const dateObj = new Date(year, month - 1, day);
  if (
    Number.isNaN(dateObj.getTime()) ||
    dateObj.getFullYear() !== year ||
    dateObj.getMonth() + 1 !== month ||
    dateObj.getDate() !== day
  ) {
    return null;
  }

  let eraStr = '';
  if (year > 2019 || (year === 2019 && month >= 5)) {
    eraStr = `(R${year - 2018})`;
  } else if (year > 1989 || (year === 1989 && (month > 1 || (month === 1 && day >= 8)))) {
    eraStr = `(H${year - 1988})`;
  }

  const dayOfWeek = DAY_NAMES_JA[dateObj.getDay()];
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');

  if (hasTime) {
    const hh = String(hours).padStart(2, '0');
    const mi = String(minutes).padStart(2, '0');
    return `${year}${eraStr}/${mm}/${dd} (${dayOfWeek}) ${hh}:${mi}`;
  }

  return `${year}${eraStr}/${mm}/${dd} (${dayOfWeek})`;
}

export function sanitizeExifDate(rawDate) {
  if (rawDate instanceof Date) {
    if (Number.isNaN(rawDate.getTime())) return '日時情報なし';
    return (
      formatDateWithJapaneseEra(
        rawDate.getFullYear(),
        rawDate.getMonth() + 1,
        rawDate.getDate(),
        rawDate.getHours(),
        rawDate.getMinutes()
      ) || '日時情報なし'
    );
  }

  if (typeof rawDate === 'string') {
    const match = EXIF_DATE_RE.exec(rawDate.trim());
    if (!match) return '日時情報なし';
    const year = Number.parseInt(match[1], 10);
    const month = Number.parseInt(match[2], 10);
    const day = Number.parseInt(match[3], 10);
    const hours = match[4] !== undefined ? Number.parseInt(match[4], 10) : null;
    const minutes = match[5] !== undefined ? Number.parseInt(match[5], 10) : null;
    return formatDateWithJapaneseEra(year, month, day, hours, minutes) || '日時情報なし';
  }

  return '日時情報なし';
}

export function sanitizeAdjustments(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return {
    brightness: clampInt(src.brightness, 30, 170, 100),
    contrast: clampInt(src.contrast, 30, 170, 100),
    saturate: clampInt(src.saturate, 0, 200, 100)
  };
}

export function sanitizeTableHeaders(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const result = {};
  for (const id of ALLOWED_HEADER_IDS) {
    const rawVal = Object.prototype.hasOwnProperty.call(src, String(id)) ? src[id] : undefined;
    const cleaned = sanitizeText(rawVal, FIELD_MAX_LENGTHS.header);
    result[id] = cleaned || DEFAULT_TABLE_HEADERS[id];
  }
  return result;
}

export function sanitizePhotoRecord(raw, index) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!isSafeImageDataUrl(raw.dataUrl)) return null;

  const pureDataUrl = isSafeImageDataUrl(raw.pureDataUrl)
    ? raw.pureDataUrl
    : isSafeImageDataUrl(raw.originalDataUrl)
      ? raw.originalDataUrl
      : raw.dataUrl;

  const markupDataUrl = isSafeImageDataUrl(raw.markupDataUrl) ? raw.markupDataUrl : null;
  const { lat, lng } = sanitizeCoordinates(raw.lat, raw.lng);
  const direction = sanitizeDirection(raw.direction, raw.direction !== null && raw.direction !== undefined);
  const date =
    typeof raw.date === 'string'
      ? sanitizeText(raw.date, FIELD_MAX_LENGTHS.date).trim() || '日時情報なし'
      : '日時情報なし';
  const size =
    typeof raw.size === 'number' && Number.isInteger(raw.size) && raw.size >= 0
      ? raw.size
      : undefined;

  return {
    id: index + 1,
    filename: sanitizeText(raw.filename, FIELD_MAX_LENGTHS.filename),
    size,
    dataUrl: raw.dataUrl,
    pureDataUrl,
    markupDataUrl,
    lat,
    lng,
    date,
    direction,
    koshu: sanitizeText(raw.koshu, FIELD_MAX_LENGTHS.koshu),
    sokuten: sanitizeText(raw.sokuten, FIELD_MAX_LENGTHS.sokuten),
    bikou: sanitizeText(raw.bikou, FIELD_MAX_LENGTHS.bikou, { multiline: true }),
    selected: Boolean(raw.selected),
    adjustments: sanitizeAdjustments(raw.adjustments)
  };
}

export function sanitizeAppData(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      photoDataList: [],
      tableHeaders: sanitizeTableHeaders(null),
      projectLabelText: DEFAULT_PROJECT_LABEL,
      projectName: ''
    };
  }

  const photoDataList = [];
  if (Array.isArray(raw.photoDataList)) {
    for (const item of raw.photoDataList) {
      if (photoDataList.length >= MAX_TOTAL_PHOTOS) break;
      const sanitized = sanitizePhotoRecord(item, photoDataList.length);
      if (sanitized) {
        photoDataList.push(sanitized);
      }
    }
  }

  return {
    photoDataList,
    tableHeaders: sanitizeTableHeaders(raw.tableHeaders),
    projectLabelText:
      sanitizeText(raw.projectLabelText, FIELD_MAX_LENGTHS.projectLabel) || DEFAULT_PROJECT_LABEL,
    projectName: sanitizeText(raw.projectName, FIELD_MAX_LENGTHS.projectName)
  };
}
