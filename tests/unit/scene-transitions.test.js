/**
 * Tests for scene-transitions.js - FFmpeg xfade transitions between clips
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  SceneTransitionManager,
  TransitionType,
  TransitionPresets
} from '../../src/v2/scene-transitions.js';

describe('TransitionType', () => {
  it('should define all transition types', () => {
    expect(TransitionType.FADE).toBe('fade');
    expect(TransitionType.CROSS_FADE).toBe('cross-fade');
    expect(TransitionType.FADE_BLACK).toBe('fade-black');
    expect(TransitionType.BLUR).toBe('blur');
    expect(TransitionType.SLIDE_LEFT).toBe('slide-left');
    expect(TransitionType.SLIDE_RIGHT).toBe('slide-right');
    expect(TransitionType.ZOOM_IN).toBe('zoom-in');
    expect(TransitionType.ZOOM_OUT).toBe('zoom-out');
    expect(TransitionType.WIPE_LEFT).toBe('wipe-left');
    expect(TransitionType.GLITCH).toBe('glitch');
    expect(TransitionType.NONE).toBe('none');
  });

  it('should use unique values', () => {
    const values = Object.values(TransitionType);
    expect(new Set(values).size).toBe(values.length);
  });
});

describe('TransitionPresets', () => {
  it('should define the named presets', () => {
    for (const name of ['professional', 'modern', 'cinematic', 'energetic', 'tech', 'subtle']) {
      expect(TransitionPresets[name]).toBeDefined();
    }
  });

  it('should give every preset a valid type, positive duration and easing', () => {
    const types = Object.values(TransitionType);
    for (const preset of Object.values(TransitionPresets)) {
      expect(types).toContain(preset.type);
      expect(preset.duration).toBeGreaterThan(0);
      expect(typeof preset.easing).toBe('string');
    }
  });
});

describe('SceneTransitionManager', () => {
  let manager;

  beforeEach(() => {
    manager = new SceneTransitionManager();
  });

  describe('constructor', () => {
    it('should initialize with default options', () => {
      expect(manager.width).toBe(1920);
      expect(manager.height).toBe(1080);
      expect(manager.fps).toBe(30);
      expect(manager.defaultDuration).toBe(0.5);
      expect(manager.defaultType).toBe(TransitionType.CROSS_FADE);
    });

    it('should accept custom options', () => {
      const m = new SceneTransitionManager({
        width: 1280, height: 720, fps: 60, defaultDuration: 1, defaultType: TransitionType.BLUR
      });
      expect(m.width).toBe(1280);
      expect(m.height).toBe(720);
      expect(m.fps).toBe(60);
      expect(m.defaultDuration).toBe(1);
      expect(m.defaultType).toBe(TransitionType.BLUR);
    });
  });

  describe('buildTransitionFilter', () => {
    const expectations = [
      [TransitionType.FADE, 'fade'],
      [TransitionType.CROSS_FADE, 'fade'],
      [TransitionType.FADE_BLACK, 'fadeblack'],
      [TransitionType.FADE_WHITE, 'fadewhite'],
      [TransitionType.SLIDE_LEFT, 'slideleft'],
      [TransitionType.SLIDE_RIGHT, 'slideright'],
      [TransitionType.SLIDE_UP, 'slideup'],
      [TransitionType.SLIDE_DOWN, 'slidedown'],
      [TransitionType.ZOOM_IN, 'zoomin'],
      [TransitionType.WIPE_LEFT, 'wipeleft'],
      [TransitionType.WIPE_RIGHT, 'wiperight'],
      [TransitionType.WIPE_UP, 'wipeup'],
      [TransitionType.WIPE_DOWN, 'wipedown'],
      [TransitionType.WIPE_CLOCK, 'radial'],
      [TransitionType.CIRCLE, 'circleopen'],
      [TransitionType.PIXELATE, 'pixelize'],
      [TransitionType.DISSOLVE, 'dissolve'],
      [TransitionType.GLITCH, 'hlslice']
    ];

    it.each(expectations)('should map %s to the xfade transition %s', (type, xfade) => {
      expect(manager.buildTransitionFilter(type, 0.5, 15))
        .toBe(`xfade=transition=${xfade}:duration=0.5:offset=OFFSET`);
    });

    it('should return null for NONE and for unknown types', () => {
      expect(manager.buildTransitionFilter(TransitionType.NONE, 0.5, 15)).toBeNull();
      expect(manager.buildTransitionFilter('not-a-transition', 0.5, 15)).toBeNull();
    });

    it('should map every TransitionType except NONE to an xfade filter', () => {
      for (const type of Object.values(TransitionType)) {
        const filter = manager.buildTransitionFilter(type, 0.5, 15);
        if (type === TransitionType.NONE) {
          expect(filter).toBeNull();
        } else {
          expect(filter).toMatch(/^xfade=transition=\w+:duration=0\.5:offset=OFFSET$/);
        }
      }
    });
  });

  describe('buildFFmpegCommand', () => {
    const base = { duration: 0.5, duration1: 10, duration2: 8 };

    it('should start the xfade at clip1 duration minus the transition duration', () => {
      const filter = manager.buildTransitionFilter(TransitionType.FADE, 0.5, 15);
      const cmd = manager.buildFFmpegCommand('/tmp/a.mp4', '/tmp/b.mp4', '/tmp/out.mp4', {
        ...base, type: TransitionType.FADE, filter, offset: 0
      });

      expect(cmd).toContain('-i "/tmp/a.mp4" -i "/tmp/b.mp4"');
      expect(cmd).toContain('xfade=transition=fade:duration=0.5:offset=9.500');
      expect(cmd).toContain('acrossfade=d=0.5');
      expect(cmd).toContain('"/tmp/out.mp4"');
      expect(cmd).not.toContain('OFFSET');
    });

    it('should shift the start by the requested offset', () => {
      const filter = manager.buildTransitionFilter(TransitionType.SLIDE_LEFT, 1, 30);
      const cmd = manager.buildFFmpegCommand('a.mp4', 'b.mp4', 'out.mp4', {
        ...base, duration: 1, type: TransitionType.SLIDE_LEFT, filter, offset: -2
      });

      expect(cmd).toContain('offset=7.000');
    });

    it('should concatenate without a transition for NONE', () => {
      const cmd = manager.buildFFmpegCommand('a.mp4', 'b.mp4', 'out.mp4', {
        ...base, type: TransitionType.NONE, filter: null, offset: 0
      });

      expect(cmd).toContain('concat=n=2:v=1:a=1');
      expect(cmd).not.toContain('xfade');
    });

    it('should concatenate when no filter is available', () => {
      const cmd = manager.buildFFmpegCommand('a.mp4', 'b.mp4', 'out.mp4', {
        ...base, type: 'unknown', filter: null, offset: 0
      });

      expect(cmd).toContain('concat=n=2');
    });
  });

  describe('getVideoDuration', () => {
    it('should return 0 when the duration cannot be probed', async () => {
      expect(await manager.getVideoDuration('/nonexistent/look-no-such-video.mp4')).toBe(0);
    });
  });

  describe('chainWithTransitions', () => {
    it('should return null for an empty clip list', async () => {
      expect(await manager.chainWithTransitions([], '/tmp/out.mp4')).toBeNull();
    });
  });
});
