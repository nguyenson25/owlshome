import test from 'node:test';
import assert from 'node:assert/strict';
import { detectImage } from '../../src/uploads.js';

const pad = (a) => Buffer.concat([Buffer.from(a), Buffer.alloc(20)]);
test('detectImage: nhận JPG/PNG/WebP theo magic bytes', () => {
  assert.equal(detectImage(pad([0xff, 0xd8, 0xff, 0xe0])), 'jpg');
  assert.equal(detectImage(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'png');
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(8)]);
  assert.equal(detectImage(webp), 'webp');
});
test('detectImage: từ chối GIF, SVG, HTML, PDF, rỗng, quá ngắn', () => {
  assert.equal(detectImage(pad(Buffer.from('GIF89a'))), null);
  assert.equal(detectImage(pad(Buffer.from('<svg xmlns='))), null);
  assert.equal(detectImage(pad(Buffer.from('<html><script>'))), null);
  assert.equal(detectImage(pad(Buffer.from('%PDF-1.4'))), null);
  assert.equal(detectImage(Buffer.alloc(0)), null);
  assert.equal(detectImage(Buffer.from([0xff, 0xd8, 0xff])), null);
});
test('detectImage: RIFF không phải WEBP bị từ chối (WAV/AVI)', () => {
  const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.alloc(8)]);
  assert.equal(detectImage(wav), null);
});
