import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PROJECT_LABEL,
  DEFAULT_TABLE_HEADERS,
  FIELD_MAX_LENGTHS,
  MAX_DATA_URL_LENGTH,
  MAX_IMAGE_DIMENSION,
  MAX_TOTAL_PHOTOS,
  clampInt,
  detectImageFormat,
  formatDateWithJapaneseEra,
  isSafeImageDataUrl,
  sanitizeAdjustments,
  sanitizeAppData,
  sanitizeCoordinates,
  sanitizeDirection,
  sanitizeExifDate,
  sanitizeHexColor,
  sanitizePhotoRecord,
  sanitizeTableHeaders,
  sanitizeText,
  validateImageDimensions
} from '../src/js/security.js';

const VALID_JPEG_URL = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
const VALID_PNG_URL = 'data:image/png;base64,iVBORw0KGgo=';
const VALID_WEBP_URL = 'data:image/webp;base64,UklGRh4AAABXRUJQ';

test('isSafeImageDataUrl accepts safe raster base64 data URLs only', () => {
  assert.equal(isSafeImageDataUrl(VALID_JPEG_URL), true);
  assert.equal(isSafeImageDataUrl(VALID_PNG_URL), true);
  assert.equal(isSafeImageDataUrl(VALID_WEBP_URL), true);

  assert.equal(isSafeImageDataUrl('javascript:alert(1)'), false);
  assert.equal(isSafeImageDataUrl('data:image/svg+xml;base64,PHN2Zy8+'), false);
  assert.equal(isSafeImageDataUrl('data:text/html;base64,PHNjcmlwdD4='), false);
  assert.equal(isSafeImageDataUrl('https://evil.example/a.jpg'), false);
  assert.equal(isSafeImageDataUrl('data:image/jpeg;base64,AAAA" onerror="alert(1)'), false);
  assert.equal(isSafeImageDataUrl('data:image/jpeg;base64,AAAA\' onclick=\'x'), false);
  assert.equal(isSafeImageDataUrl('data:image/jpeg;base64,' + 'A'.repeat(MAX_DATA_URL_LENGTH)), false);
  assert.equal(isSafeImageDataUrl(null), false);
  assert.equal(isSafeImageDataUrl(123), false);
});

test('detectImageFormat validates JPEG, PNG, and HEIF magic bytes', () => {
  assert.equal(detectImageFormat(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'jpeg');
  assert.equal(
    detectImageFormat(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])),
    'png'
  );

  const heic = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]);
  const mif1 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x69, 0x66, 0x31]);
  assert.equal(detectImageFormat(heic), 'heic');
  assert.equal(detectImageFormat(mif1), 'heic');

  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  const html = new TextEncoder().encode('<!DOCTYPE html><script>alert(1)</script>');
  const mp4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
  assert.equal(detectImageFormat(svg), null);
  assert.equal(detectImageFormat(html), null);
  assert.equal(detectImageFormat(mp4), null);
  assert.equal(detectImageFormat(new Uint8Array([0xff, 0xd8])), null);
  assert.equal(detectImageFormat('not bytes'), null);
});

test('validateImageDimensions blocks zero, negative, oversized, and pixel-bomb dimensions', () => {
  assert.equal(validateImageDimensions(1920, 1080), true);
  assert.equal(validateImageDimensions(1, 1), true);
  assert.equal(validateImageDimensions(0, 100), false);
  assert.equal(validateImageDimensions(-10, 100), false);
  assert.equal(validateImageDimensions(100.5, 100), false);
  assert.equal(validateImageDimensions(MAX_IMAGE_DIMENSION + 1, 1), false);
  assert.equal(validateImageDimensions(10000, 10000), false);
  assert.equal(validateImageDimensions(Number.NaN, 100), false);
  assert.equal(validateImageDimensions(Number.POSITIVE_INFINITY, 100), false);
});

test('clampInt enforces integer bounds and safe fallback', () => {
  assert.equal(clampInt(120, 30, 170, 100), 120);
  assert.equal(clampInt(10, 30, 170, 100), 30);
  assert.equal(clampInt(999, 30, 170, 100), 170);
  assert.equal(clampInt('125.6', 30, 170, 100), 126);
  assert.equal(clampInt('bad', 30, 170, 100), 100);
  assert.equal(clampInt('', 30, 170, 100), 100);
  assert.equal(clampInt(null, 30, 170, 100), 100);
  assert.equal(clampInt(true, 30, 170, 100), 100);
});

test('sanitizeText strips control characters, handles multiline, and truncates', () => {
  assert.equal(sanitizeText('abc\u0000def\u0007ghi\njkl\r\nmno', 100), 'abcdefghijklmno');
  assert.equal(
    sanitizeText('line1\u0000\nline2\r\nline3\tend', 100, { multiline: true }),
    'line1\nline2\r\nline3\tend'
  );
  assert.equal(sanitizeText('abcdef', 3), 'abc');
  assert.equal(sanitizeText({ toString: () => 'evil' }, 10), '');
  assert.equal(sanitizeText(null, 10), '');
});

test('sanitizeHexColor accepts strictly 6-digit hex colors', () => {
  assert.equal(sanitizeHexColor('#FF00AA'), '#ff00aa');
  assert.equal(sanitizeHexColor('#123456'), '#123456');
  assert.equal(sanitizeHexColor('red'), '#ef4444');
  assert.equal(sanitizeHexColor('#fff'), '#ef4444');
  assert.equal(sanitizeHexColor('#123456; background:url(x)'), '#ef4444');
  assert.equal(sanitizeHexColor('#12345g', '#000000'), '#000000');
});

test('sanitizeCoordinates validates numeric bounds and excludes (0, 0)', () => {
  assert.deepEqual(sanitizeCoordinates(35.6812, 139.7671), { lat: 35.6812, lng: 139.7671 });
  assert.deepEqual(sanitizeCoordinates(-33.8688, 151.2093), { lat: -33.8688, lng: 151.2093 });
  assert.deepEqual(sanitizeCoordinates(0, 0), { lat: null, lng: null });
  assert.deepEqual(sanitizeCoordinates(91, 139), { lat: null, lng: null });
  assert.deepEqual(sanitizeCoordinates(35, 181), { lat: null, lng: null });
  assert.deepEqual(sanitizeCoordinates(Number.NaN, 139), { lat: null, lng: null });
  assert.deepEqual(sanitizeCoordinates(Number.POSITIVE_INFINITY, 139), { lat: null, lng: null });
  assert.deepEqual(sanitizeCoordinates('35.6', '139.7'), { lat: null, lng: null });
});

test('sanitizeDirection normalizes valid bearings into [0, 360)', () => {
  assert.equal(sanitizeDirection(90, 'T'), 90);
  assert.equal(sanitizeDirection(450, 'T'), 90);
  assert.equal(sanitizeDirection(-90, 'T'), 270);
  assert.equal(sanitizeDirection(0, 'T'), 0);
  assert.equal(sanitizeDirection(0, undefined), null);
  assert.equal(sanitizeDirection(4000, 'T'), null);
  assert.equal(sanitizeDirection('bad', 'T'), null);
  assert.equal(sanitizeDirection('', 'T'), null);
  assert.equal(sanitizeDirection(false, 'T'), null);
});

test('sanitizeExifDate formats valid dates with Japanese eras and blocks XSS payloads', () => {
  assert.equal(formatDateWithJapaneseEra(2025, 5, 1, 9, 5), '2025(R7)/05/01 (木) 09:05');
  assert.equal(formatDateWithJapaneseEra(2019, 5, 1, 0, 0), '2019(R1)/05/01 (水) 00:00');
  assert.equal(formatDateWithJapaneseEra(1989, 1, 8, 12, 30), '1989(H1)/01/08 (日) 12:30');
  assert.equal(formatDateWithJapaneseEra(2025, 2, 30, 10, 0), null);

  assert.equal(sanitizeExifDate('2025:05:01 09:05:42'), '2025(R7)/05/01 (木) 09:05');
  assert.equal(sanitizeExifDate('2025:05:01'), '2025(R7)/05/01 (木)');
  assert.equal(sanitizeExifDate(new Date(2024, 11, 3, 8, 7)), '2024(R6)/12/03 (火) 08:07');

  assert.equal(sanitizeExifDate('<img src=x onerror=alert(1)>'), '日時情報なし');
  assert.equal(sanitizeExifDate('<script>alert(1)</script> 12:00'), '日時情報なし');
  assert.equal(sanitizeExifDate('2025:99:99 99:99'), '日時情報なし');
  assert.equal(sanitizeExifDate('2025:02:29 10:00'), '日時情報なし');
  assert.equal(sanitizeExifDate(new Date('invalid')), '日時情報なし');
  assert.equal(sanitizeExifDate(null), '日時情報なし');
});

test('sanitizeAdjustments clamps filter values', () => {
  assert.deepEqual(sanitizeAdjustments({ brightness: 999, contrast: -5, saturate: '140' }), {
    brightness: 170,
    contrast: 30,
    saturate: 140
  });
  assert.deepEqual(sanitizeAdjustments(null), {
    brightness: 100,
    contrast: 100,
    saturate: 100
  });
});

test('sanitizeTableHeaders ignores prototype pollution and extra keys', () => {
  const malicious = JSON.parse(
    '{"1":"カスタム","__proto__":{"polluted":true},"constructor":"bad","99":"extra","2":""}'
  );
  const headers = sanitizeTableHeaders(malicious);

  assert.deepEqual(Object.keys(headers), ['1', '2', '3', '4', '5']);
  assert.equal(headers[1], 'カスタム');
  assert.equal(headers[2], DEFAULT_TABLE_HEADERS[2]);
  assert.equal(headers[3], DEFAULT_TABLE_HEADERS[3]);
  assert.equal(headers[4], DEFAULT_TABLE_HEADERS[4]);
  assert.equal(headers[5], DEFAULT_TABLE_HEADERS[5]);
  assert.equal({}.polluted, undefined);
});

test('sanitizePhotoRecord and sanitizeAppData validate records, strip bad markup, and enforce cap', () => {
  assert.equal(sanitizePhotoRecord({ dataUrl: 'javascript:alert(1)' }, 0), null);

  const sanitized = sanitizePhotoRecord(
    {
      id: 999,
      filename: 'test\u0000.jpg'.padEnd(300, 'x'),
      size: -5,
      dataUrl: VALID_JPEG_URL,
      pureDataUrl: 'data:image/svg+xml;base64,PHN2Zy8+',
      markupDataUrl: 'javascript:alert(2)',
      lat: 35.68,
      lng: 139.76,
      date: '2025(R7)/05/01 (木) 09:05\u0000',
      direction: 0,
      koshu: '舗装\n工',
      sokuten: 'No.1',
      bikou: '1行目\n2行目',
      selected: 1,
      adjustments: { brightness: 500, contrast: 10, saturate: 80 }
    },
    4
  );

  assert.equal(sanitized.id, 5);
  assert.equal(sanitized.filename.length, FIELD_MAX_LENGTHS.filename);
  assert.equal(sanitized.filename.includes('\u0000'), false);
  assert.equal(sanitized.size, undefined);
  assert.equal(sanitized.pureDataUrl, VALID_JPEG_URL);
  assert.equal(sanitized.markupDataUrl, null);
  assert.equal(sanitized.direction, 0);
  assert.equal(sanitized.koshu, '舗装工');
  assert.equal(sanitized.bikou, '1行目\n2行目');
  assert.equal(sanitized.selected, true);
  assert.deepEqual(sanitized.adjustments, { brightness: 170, contrast: 30, saturate: 80 });

  const manyPhotos = Array.from({ length: MAX_TOTAL_PHOTOS + 15 }, (_, idx) =>
    idx === 0 ? { dataUrl: 'data:image/svg+xml;base64,PHN2Zy8+' } : { dataUrl: VALID_PNG_URL }
  );
  const appData = sanitizeAppData({
    photoDataList: manyPhotos,
    tableHeaders: { 1: '工種' },
    projectLabelText: '',
    projectName: '令和7年度工事'
  });

  assert.equal(appData.photoDataList.length, MAX_TOTAL_PHOTOS);
  assert.equal(appData.photoDataList[0].id, 1);
  assert.equal(appData.photoDataList[MAX_TOTAL_PHOTOS - 1].id, MAX_TOTAL_PHOTOS);
  assert.equal(appData.projectLabelText, DEFAULT_PROJECT_LABEL);
  assert.equal(appData.projectName, '令和7年度工事');
});
