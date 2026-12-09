// O áudio próprio (09/12, server/radios.js): os formatos que as TVs tocam são reconhecidos pelo começo do arquivo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tipoDeAudio } from '../server/radios.js';

test('áudio próprio: MP3, M4A, OGG e WAV pelo cabeçalho; o resto é recusado', () => {
  const b = (...xs) => Buffer.concat([Buffer.from(xs.flat()), Buffer.alloc(16)]);
  assert.equal(tipoDeAudio(b([...Buffer.from('ID3'), 3, 0])), 'mp3');
  assert.equal(tipoDeAudio(b([0xff, 0xfb, 0x90, 0x64])), 'mp3', 'MP3 sem ID3');
  assert.equal(tipoDeAudio(b([0, 0, 0, 0x20, ...Buffer.from('ftypM4A ')])), 'm4a');
  assert.equal(tipoDeAudio(b([...Buffer.from('OggS')])), 'ogg');
  assert.equal(tipoDeAudio(b([...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WAVE')])), 'wav');
  assert.equal(tipoDeAudio(b([0x89, ...Buffer.from('PNG')])), null, 'imagem não');
  assert.equal(tipoDeAudio(Buffer.from('oi')), null, 'curto demais');
  assert.equal(tipoDeAudio(null), null);
});
