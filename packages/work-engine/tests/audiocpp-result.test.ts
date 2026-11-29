import { expect, test } from 'bun:test';
import { nativeWav } from '../src/audio/audiocpp';

// One valid PCM sample: rejecting this response must depend on the generation flag,
// rather than malformed audio or a failed HTTP response.
const wav = Buffer.alloc(46);
wav.write('RIFF');
wav.writeUInt32LE(38, 4);
wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(16000, 24);
wav.writeUInt32LE(32000, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36);
wav.writeUInt32LE(2, 40);
const audio = wav.toString('base64');

test('Drama frame-cap output cannot become a successful recording even with a valid WAV', () => {
  expect(() =>
    nativeWav({
      audio,
      custom_schema_output: {
        schema: 'drama3_generation_v1',
        data: { frames: 1024, reached_limit: true },
      },
    }),
  ).toThrow('达到生成帧上限');
});

test('a completed Drama take and unrelated result schemas retain native WAV behavior', () => {
  for (const custom_schema_output of [
    undefined,
    { schema: 'drama3_generation_v1', data: { reached_limit: false } },
    { schema: 'drama3_generation_v1', data: { frames: 50 } },
    { schema: 'another_generation_v1', data: { reached_limit: true } },
  ]) {
    expect(nativeWav({ audio, custom_schema_output })).toEqual(wav);
  }
});
