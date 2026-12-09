/**
 * Tests for auto-thumbnail.js - best frame selection and thumbnail styling
 *
 * Frames are real images produced with sharp. Only ffmpeg/ffprobe (external
 * binaries) are kept out of the tests by stubbing the frame extraction methods.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, rm, writeFile, stat } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import sharp from 'sharp';
import {
  ThumbnailGenerator,
  ThumbnailStyle,
  FrameAnalyzer
} from '../../src/v2/auto-thumbnail.js';

// ffmpeg and ffprobe are external binaries; this stands in for them at the process boundary only.
// ffprobe reports `duration`; ffmpeg copies the next queued fixture image to the requested output path.
const ffmpegFixtures = vi.hoisted(() => ({
  queue: [],
  duration: 10,
  commands: [],
  failFirst: 0
}));

vi.mock('child_process', async importOriginal => {
  const original = await importOriginal();
  const { promisify: promisifyFn } = await import('util');
  const { copyFile: copy, writeFile: write } = await import('fs/promises');
  const exec = () => {
    throw new Error('exec must be used through promisify');
  };
  exec[promisifyFn.custom] = async command => {
    ffmpegFixtures.commands.push(command);
    if (command.startsWith('ffprobe')) {
      return { stdout: JSON.stringify({ format: { duration: String(ffmpegFixtures.duration) } }), stderr: '' };
    }
    if (ffmpegFixtures.failFirst > 0) {
      ffmpegFixtures.failFirst--;
      throw new Error('ffmpeg failed');
    }
    const target = command.match(/"([^"]+)"$/)[1];
    const source = ffmpegFixtures.queue.shift();
    if (source) await copy(source, target);
    else await write(target, '');
    return { stdout: '', stderr: '' };
  };
  return { ...original, exec };
});

/** Build a stats object shaped like sharp().stats() */
function stats(means, stdevs = means.map(() => 0)) {
  return { channels: means.map((mean, i) => ({ mean, stdev: stdevs[i] })) };
}

/** Write a solid colour image and return its path */
async function solidImage(dir, name, rgb, size = 64) {
  const path = join(dir, name);
  await sharp({
    create: { width: size, height: size, channels: 3, background: { r: rgb[0], g: rgb[1], b: rgb[2] } }
  }).png().toFile(path);
  return path;
}

/** Write a black and white checkerboard (high contrast, many edges) */
async function checkerImage(dir, name, size = 64, cell = 4) {
  const raw = Buffer.alloc(size * size * 3);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = ((Math.floor(x / cell) + Math.floor(y / cell)) % 2) * 255;
      const i = (y * size + x) * 3;
      raw[i] = v;
      raw[i + 1] = v;
      raw[i + 2] = v;
    }
  }
  const path = join(dir, name);
  await sharp(raw, { raw: { width: size, height: size, channels: 3 } }).png().toFile(path);
  return path;
}

describe('ThumbnailStyle', () => {
  it('should define the supported styles', () => {
    expect(ThumbnailStyle).toEqual({
      CLEAN: 'clean',
      BRANDED: 'branded',
      PLAY_BUTTON: 'play_button',
      TITLE_CARD: 'title_card',
      GRADIENT: 'gradient',
      SPLIT: 'split'
    });
  });
});

describe('FrameAnalyzer', () => {
  let analyzer;
  let dir;

  beforeEach(async () => {
    analyzer = new FrameAnalyzer();
    dir = await mkdtemp(join(tmpdir(), 'look-thumb-test-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  describe('calculateBrightness', () => {
    it('should normalise the mean channel value to 0-1', () => {
      expect(analyzer.calculateBrightness(stats([255, 255, 255]))).toBe(1);
      expect(analyzer.calculateBrightness(stats([0, 0, 0]))).toBe(0);
      expect(analyzer.calculateBrightness(stats([127.5, 127.5, 127.5]))).toBeCloseTo(0.5, 5);
    });

    it('should average the channels', () => {
      expect(analyzer.calculateBrightness(stats([255, 0, 0]))).toBeCloseTo(1 / 3, 5);
    });

    it('should return mid brightness when there are no channels', () => {
      expect(analyzer.calculateBrightness({})).toBe(0.5);
    });
  });

  describe('calculateContrast', () => {
    it('should normalise the mean standard deviation by 128', () => {
      expect(analyzer.calculateContrast(stats([0, 0, 0], [64, 64, 64]))).toBeCloseTo(0.5, 5);
      expect(analyzer.calculateContrast(stats([0, 0, 0], [128, 128, 128]))).toBeCloseTo(1, 5);
    });

    it('should return 0 when there are no channels', () => {
      expect(analyzer.calculateContrast({})).toBe(0);
    });
  });

  describe('calculateSaturation', () => {
    it('should be 0 for a grey image', () => {
      expect(analyzer.calculateSaturation(stats([100, 100, 100]))).toBe(0);
    });

    it('should be 1 for a pure primary', () => {
      expect(analyzer.calculateSaturation(stats([200, 0, 0]))).toBe(1);
    });

    it('should be 0 for black and for fewer than 3 channels', () => {
      expect(analyzer.calculateSaturation(stats([0, 0, 0]))).toBe(0);
      expect(analyzer.calculateSaturation(stats([100]))).toBe(0);
    });
  });

  describe('calculateColorfulness', () => {
    it('should be 0 without colour variation', () => {
      expect(analyzer.calculateColorfulness(stats([10, 20, 30], [0, 0, 0]))).toBe(0);
    });

    it('should combine the per-channel standard deviations', () => {
      const value = analyzer.calculateColorfulness(stats([0, 0, 0], [255, 0, 0]));
      expect(value).toBeCloseTo(1, 5);
    });

    it('should be 0 for fewer than 3 channels', () => {
      expect(analyzer.calculateColorfulness(stats([10], [50]))).toBe(0);
    });
  });

  describe('estimateSharpness', () => {
    it('should rate a checkerboard sharper than a flat image', async () => {
      const sharpImg = await checkerImage(dir, 'checker.png');
      const flatImg = await solidImage(dir, 'flat.png', [128, 128, 128]);

      const sharpScore = await analyzer.estimateSharpness(sharp(sharpImg));
      const flatScore = await analyzer.estimateSharpness(sharp(flatImg));

      expect(flatScore).toBe(0);
      expect(sharpScore).toBeGreaterThan(flatScore);
      expect(sharpScore).toBeLessThanOrEqual(1);
    });

    it('should return the neutral value when the image cannot be processed', async () => {
      expect(await analyzer.estimateSharpness({ clone() { throw new Error('bad image'); } })).toBe(0.5);
    });
  });

  describe('calculateEdgeDensity', () => {
    it('should find edges in a checkerboard and none in a flat image', async () => {
      const checker = await checkerImage(dir, 'checker.png');
      const flat = await solidImage(dir, 'flat.png', [128, 128, 128]);

      expect(await analyzer.calculateEdgeDensity(checker)).toBeGreaterThan(0.1);
      expect(await analyzer.calculateEdgeDensity(flat)).toBe(0);
    });

    it('should return the neutral value when the file cannot be read', async () => {
      expect(await analyzer.calculateEdgeDensity(join(dir, 'missing.png'))).toBe(0.5);
    });
  });

  describe('detectLoadingState', () => {
    const meta = { channels: 3 };

    it('should flag a mostly white frame', async () => {
      expect(await analyzer.detectLoadingState(Buffer.alloc(300, 255), meta)).toBe(true);
    });

    it('should flag a mostly black frame', async () => {
      expect(await analyzer.detectLoadingState(Buffer.alloc(300, 0), meta)).toBe(true);
    });

    it('should not flag a mid-tone frame', async () => {
      expect(await analyzer.detectLoadingState(Buffer.alloc(300, 128), meta)).toBe(false);
    });
  });

  describe('analyze', () => {
    it('should report real metrics for an image file', async () => {
      const path = await checkerImage(dir, 'checker.png');
      const analysis = await analyzer.analyze(path);

      expect(analysis.path).toBe(path);
      expect(analysis.width).toBe(64);
      expect(analysis.height).toBe(64);
      expect(analysis.brightness).toBeGreaterThan(0.4);
      expect(analysis.brightness).toBeLessThan(0.6);
      expect(analysis.contrast).toBeGreaterThan(0.9);
      expect(analysis.saturation).toBe(0);
      expect(analysis.hasLoadingIndicator).toBe(false);
    });

    it('should flag a blank white frame as a loading state', async () => {
      const path = await solidImage(dir, 'white.png', [255, 255, 255]);
      const analysis = await analyzer.analyze(path);

      expect(analysis.hasLoadingIndicator).toBe(true);
    });
  });

  describe('scoreFrame', () => {
    const base = {
      hasLoadingIndicator: false,
      brightness: 0.5,
      contrast: 0.5,
      sharpness: 0.5,
      colorfulness: 0.5,
      edgeDensity: 0.5,
      saturation: 0.5
    };

    it('should add up the weighted metrics', () => {
      // 0 brightness penalty + 15 + 20 + 10 + 12.5
      expect(analyzer.scoreFrame(base)).toBeCloseTo(57.5, 5);
    });

    it('should penalise loading frames heavily', () => {
      expect(analyzer.scoreFrame({ ...base, hasLoadingIndicator: true }))
        .toBeCloseTo(analyzer.scoreFrame(base) - 100, 5);
    });

    it('should prefer mid brightness over extremes', () => {
      expect(analyzer.scoreFrame(base)).toBeGreaterThan(analyzer.scoreFrame({ ...base, brightness: 1 }));
      expect(analyzer.scoreFrame(base)).toBeGreaterThan(analyzer.scoreFrame({ ...base, brightness: 0 }));
    });

    it('should penalise very low saturation', () => {
      expect(analyzer.scoreFrame({ ...base, saturation: 0.05 }))
        .toBeCloseTo(analyzer.scoreFrame(base) - 15, 5);
    });

    it('should rank a sharp contrasty frame above a flat one', () => {
      const sharpFrame = { ...base, contrast: 1, sharpness: 1, edgeDensity: 1 };
      const flatFrame = { ...base, contrast: 0, sharpness: 0, edgeDensity: 0 };
      expect(analyzer.scoreFrame(sharpFrame)).toBeGreaterThan(analyzer.scoreFrame(flatFrame));
    });
  });
});

describe('ThumbnailGenerator', () => {
  let dir;

  beforeEach(async () => {
    ffmpegFixtures.queue = [];
    ffmpegFixtures.commands = [];
    ffmpegFixtures.failFirst = 0;
    ffmpegFixtures.duration = 10;
    dir = await mkdtemp(join(tmpdir(), 'look-thumb-gen-test-'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });

  describe('constructor', () => {
    it('should initialise with default options', () => {
      const g = new ThumbnailGenerator();
      expect(g.outputWidth).toBe(1280);
      expect(g.outputHeight).toBe(720);
      expect(g.quality).toBe(90);
      expect(g.format).toBe('jpeg');
      expect(g.sampleCount).toBe(20);
      expect(g.analyzer).toBeInstanceOf(FrameAnalyzer);
    });

    it('should accept custom options', () => {
      const g = new ThumbnailGenerator({ width: 1200, height: 627, quality: 70, format: 'png', sampleCount: 5 });
      expect(g.outputWidth).toBe(1200);
      expect(g.outputHeight).toBe(627);
      expect(g.quality).toBe(70);
      expect(g.format).toBe('png');
      expect(g.sampleCount).toBe(5);
    });
  });

  describe('escapeXml', () => {
    it('should escape markup characters', () => {
      const g = new ThumbnailGenerator();
      expect(g.escapeXml(`<a href="x">Tom & 'Jerry'</a>`))
        .toBe('&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;');
    });

    it('should return an empty string for empty input', () => {
      expect(new ThumbnailGenerator().escapeXml('')).toBe('');
    });
  });

  describe('generate', () => {
    async function generateWith(style, genOptions = {}, options = {}) {
      const g = new ThumbnailGenerator({ width: 320, height: 180, ...options });
      const frame = await checkerImage(dir, `frame-${style}.png`, 200, 10);
      vi.spyOn(g, 'extractFrameAtTime').mockResolvedValue(frame);
      const out = join(dir, `out-${style}.${g.format === 'png' ? 'png' : 'jpg'}`);
      const result = await g.generate('demo.mp4', out, { timestamp: 2, style, ...genOptions });
      return { g, result, out };
    }

    it('should write a thumbnail at the configured size', async () => {
      const { result, out } = await generateWith(ThumbnailStyle.CLEAN);
      expect(result).toBe(out);
      const meta = await sharp(out).metadata();
      expect(meta.width).toBe(320);
      expect(meta.height).toBe(180);
      expect(meta.format).toBe('jpeg');
    });

    it('should extract the requested timestamp instead of scoring frames', async () => {
      const g = new ThumbnailGenerator({ width: 320, height: 180 });
      const frame = await checkerImage(dir, 'frame.png', 200, 10);
      const extract = vi.spyOn(g, 'extractFrameAtTime').mockResolvedValue(frame);
      const select = vi.spyOn(g, 'selectBestFrame');
      await g.generate('demo.mp4', join(dir, 'out.jpg'), { timestamp: 7 });
      expect(extract).toHaveBeenCalledWith('demo.mp4', 7);
      expect(select).not.toHaveBeenCalled();
    });

    it('should score frames when no timestamp is given', async () => {
      const g = new ThumbnailGenerator({ width: 320, height: 180 });
      const frame = await checkerImage(dir, 'best.png', 200, 10);
      const select = vi.spyOn(g, 'selectBestFrame').mockResolvedValue(frame);
      await g.generate('demo.mp4', join(dir, 'out.jpg'));
      expect(select).toHaveBeenCalledWith('demo.mp4');
    });

    it('should write PNG when the generator format is png', async () => {
      const { out } = await generateWith(ThumbnailStyle.CLEAN, {}, { format: 'png' });
      expect((await sharp(out).metadata()).format).toBe('png');
    });

    it('should render the play button style', async () => {
      const { out } = await generateWith(ThumbnailStyle.PLAY_BUTTON);
      const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
      const cx = Math.floor(info.width / 2);
      const cy = Math.floor(info.height / 2);
      // The white disc at the centre of the frame is much brighter than the dark triangle edge
      const centre = (cy * info.width + cx - 30) * info.channels;
      expect(data[centre]).toBeGreaterThan(200);
    });

    it('should render the gradient, branded and title card styles', async () => {
      const branding = { title: 'Demo <1>', subtitle: 'Tom & Jerry' };
      for (const style of [ThumbnailStyle.GRADIENT, ThumbnailStyle.BRANDED, ThumbnailStyle.TITLE_CARD]) {
        const { out } = await generateWith(style, { branding });
        const info = await stat(out);
        expect(info.size).toBeGreaterThan(0);
        const meta = await sharp(out).metadata();
        expect([meta.width, meta.height]).toEqual([320, 180]);
      }
    });

    it('should skip an unreadable logo and still produce the thumbnail', async () => {
      const logo = join(dir, 'not-an-image.png');
      await writeFile(logo, 'not an image');
      const { out } = await generateWith(ThumbnailStyle.BRANDED, { branding: { title: 'Demo', logo } });
      expect((await sharp(out).metadata()).width).toBe(320);
    });

    it('should composite a readable logo', async () => {
      const logo = await solidImage(dir, 'logo.png', [255, 0, 0], 40);
      const { out } = await generateWith(ThumbnailStyle.BRANDED, { branding: { logo } });
      expect((await sharp(out).metadata()).width).toBe(320);
    });
  });

  describe('applyBranding', () => {
    it('should return the image untouched when there is no branding', async () => {
      const g = new ThumbnailGenerator();
      const image = sharp({ create: { width: 10, height: 10, channels: 3, background: '#000' } });
      expect(await g.applyBranding(image, null)).toBe(image);
    });
  });

  describe('selectBestFrame', () => {
    it('should return the highest scoring extracted frame', async () => {
      const g = new ThumbnailGenerator({ sampleCount: 3 });
      const good = await checkerImage(dir, 'good.png', 64, 4);
      const blank = await solidImage(dir, 'blank.png', [255, 255, 255]);
      // ffmpeg writes the frame for each sample time: blank, good, blank
      ffmpegFixtures.queue = [blank, good, blank];
      ffmpegFixtures.duration = 40;

      const best = await g.selectBestFrame('demo.mp4');
      const analysis = await g.analyzer.analyze(best);

      expect(ffmpegFixtures.commands.filter(c => c.startsWith('ffmpeg'))).toHaveLength(3);
      expect(analysis.hasLoadingIndicator).toBe(false);
      expect(analysis.contrast).toBeGreaterThan(0.9);
    });

    it('should fall back to the middle frame when no sampled frame can be analysed', async () => {
      const g = new ThumbnailGenerator({ sampleCount: 2 });
      ffmpegFixtures.duration = 30;
      // Both sampled extractions fail, so only the fallback extraction succeeds
      ffmpegFixtures.failFirst = 2;
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const fallback = await g.selectBestFrame('demo.mp4');

      expect(fallback.endsWith('fallback.jpg')).toBe(true);
      const last = ffmpegFixtures.commands[ffmpegFixtures.commands.length - 1];
      expect(last).toContain('-ss 15 ');
    });
  });
});
