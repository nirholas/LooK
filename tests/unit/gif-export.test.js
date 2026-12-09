/**
 * Tests for gif-export.js - FFmpeg two-pass GIF export
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  GifExporter,
  GifQuality,
  DitherMode,
  estimateGifSize
} from '../../src/v2/gif-export.js';

describe('DitherMode', () => {
  it('should define the ffmpeg paletteuse dither names', () => {
    expect(DitherMode.NONE).toBe('none');
    expect(DitherMode.BAYER).toBe('bayer');
    expect(DitherMode.FLOYD_STEINBERG).toBe('floyd_steinberg');
    expect(DitherMode.SIERRA2).toBe('sierra2');
    expect(DitherMode.SIERRA2_4A).toBe('sierra2_4a');
  });
});

describe('GifQuality', () => {
  it('should define LOW, MEDIUM, HIGH and PREVIEW presets', () => {
    expect(Object.keys(GifQuality).sort()).toEqual(['HIGH', 'LOW', 'MEDIUM', 'PREVIEW']);
  });

  it('should give every preset fps, width, colors and a valid dither mode', () => {
    for (const preset of Object.values(GifQuality)) {
      expect(preset.fps).toBeGreaterThan(0);
      expect(preset.width).toBeGreaterThan(0);
      expect(preset.colors).toBeGreaterThan(0);
      expect(preset.colors).toBeLessThanOrEqual(256);
      expect(Object.values(DitherMode)).toContain(preset.dither);
    }
  });

  it('should rank HIGH above MEDIUM above LOW above PREVIEW by width', () => {
    expect(GifQuality.HIGH.width).toBeGreaterThan(GifQuality.MEDIUM.width);
    expect(GifQuality.MEDIUM.width).toBeGreaterThan(GifQuality.LOW.width);
    expect(GifQuality.LOW.width).toBeGreaterThan(GifQuality.PREVIEW.width);
  });
});

describe('GifExporter', () => {
  let exporter;

  beforeEach(() => {
    exporter = new GifExporter();
  });

  describe('constructor', () => {
    it('should initialize with default options', () => {
      expect(exporter).toMatchObject({
        fps: 15,
        width: 640,
        colors: 256,
        dither: DitherMode.FLOYD_STEINBERG,
        loop: true,
        loopCount: 0,
        speed: 1,
        optimize: true,
        startTime: 0,
        endTime: null,
        duration: null
      });
    });

    it('should accept custom options', () => {
      const custom = new GifExporter({
        fps: 24, width: 320, colors: 64, dither: DitherMode.BAYER, loopCount: 3,
        speed: 2, startTime: 1, endTime: 4, duration: 3, optimize: false
      });

      expect(custom).toMatchObject({
        fps: 24, width: 320, colors: 64, dither: DitherMode.BAYER, loopCount: 3,
        speed: 2, startTime: 1, endTime: 4, duration: 3, optimize: false
      });
    });

    it('should allow turning looping off', () => {
      expect(new GifExporter({ loop: false }).loop).toBe(false);
    });
  });

  describe('buildFilters', () => {
    const info = { width: 1920, height: 1080, fps: 30, duration: 10 };

    it('should scale with lanczos and then set the fps', () => {
      expect(exporter.buildFilters(360, info)).toBe('scale=640:360:flags=lanczos,fps=15');
    });

    it('should speed up playback by compressing timestamps', () => {
      const fast = new GifExporter({ speed: 2 });
      expect(fast.buildFilters(360, info)).toBe('scale=640:360:flags=lanczos,fps=15,setpts=0.5*PTS');
    });

    it('should slow down playback by stretching timestamps', () => {
      const slow = new GifExporter({ speed: 0.5 });
      expect(slow.buildFilters(360, info)).toContain('setpts=2*PTS');
    });

    it('should not add a setpts filter at normal speed', () => {
      expect(exporter.buildFilters(360, info)).not.toContain('setpts');
    });
  });

  describe('getDitherFilter', () => {
    it('should disable dithering for NONE', () => {
      expect(new GifExporter({ dither: DitherMode.NONE }).getDitherFilter()).toBe('=dither=none');
    });

    it('should use rectangle diff mode for real dither algorithms', () => {
      expect(exporter.getDitherFilter()).toBe('=dither=floyd_steinberg:diff_mode=rectangle');
      expect(new GifExporter({ dither: DitherMode.BAYER }).getDitherFilter())
        .toBe('=dither=bayer:diff_mode=rectangle');
    });
  });

  describe('createPreview', () => {
    it('should export with the PREVIEW preset and then restore the original settings', async () => {
      const custom = new GifExporter({ fps: 24, width: 1000, colors: 200, dither: DitherMode.SIERRA2 });
      const seen = {};
      const exportSpy = vi.spyOn(custom, 'export').mockImplementation(async () => {
        Object.assign(seen, { fps: custom.fps, width: custom.width, colors: custom.colors, dither: custom.dither });
        return { path: '/tmp/preview.gif' };
      });

      const result = await custom.createPreview('/tmp/in.mp4', '/tmp/preview.gif');

      expect(exportSpy).toHaveBeenCalledWith('/tmp/in.mp4', '/tmp/preview.gif');
      expect(result).toEqual({ path: '/tmp/preview.gif' });
      expect(seen).toEqual(GifQuality.PREVIEW);
      expect(custom).toMatchObject({ fps: 24, width: 1000, colors: 200, dither: DitherMode.SIERRA2 });
    });

    it('should restore the original settings when the export fails', async () => {
      const custom = new GifExporter({ fps: 24, width: 1000 });
      vi.spyOn(custom, 'export').mockRejectedValue(new Error('ffmpeg failed'));

      await expect(custom.createPreview('/tmp/in.mp4', '/tmp/p.gif')).rejects.toThrow('ffmpeg failed');
      expect(custom).toMatchObject({ fps: 24, width: 1000 });
    });
  });
});

describe('estimateGifSize', () => {
  it('should scale with duration, resolution and fps', () => {
    const base = estimateGifSize(1, 100, 100, 10, 256);
    // 100 * 100 * 10 px/s * 1s * 0.1
    expect(base.bytes).toBe(10000);
    expect(estimateGifSize(2, 100, 100, 10, 256).bytes).toBe(20000);
    expect(estimateGifSize(1, 200, 100, 10, 256).bytes).toBe(20000);
    expect(estimateGifSize(1, 100, 100, 20, 256).bytes).toBe(20000);
  });

  it('should compress smaller palettes harder', () => {
    const at = colors => estimateGifSize(1, 100, 100, 10, colors).bytes;
    expect(at(128)).toBe(5000);
    expect(at(192)).toBe(7000);
    expect(at(256)).toBe(10000);
  });

  it('should report consistent byte, kb and mb figures', () => {
    const size = estimateGifSize(10, 640, 360, 15, 256);

    expect(size.kb).toBe(Math.round(size.bytes / 1024));
    expect(size.mb).toBe((size.bytes / (1024 * 1024)).toFixed(2));
  });
});
