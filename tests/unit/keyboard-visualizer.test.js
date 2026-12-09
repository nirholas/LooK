/**
 * Tests for keyboard-visualizer.js - on-screen keyboard shortcut overlays
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readdir, stat } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  KeyboardVisualizer,
  KeyStyle,
  KeyPosition,
  parseKeyboardFromScript
} from '../../src/v2/keyboard-visualizer.js';

describe('KeyStyle', () => {
  it('should define all key styles', () => {
    expect(KeyStyle.MAC).toBe('mac');
    expect(KeyStyle.WINDOWS).toBe('windows');
    expect(KeyStyle.MINIMAL).toBe('minimal');
    expect(KeyStyle.DARK).toBe('dark');
    expect(KeyStyle.LIGHT).toBe('light');
  });
});

describe('KeyPosition', () => {
  it('should define normalized anchors inside the frame', () => {
    for (const position of Object.values(KeyPosition)) {
      expect(position.x).toBeGreaterThan(0);
      expect(position.x).toBeLessThan(1);
      expect(position.y).toBeGreaterThan(0);
      expect(position.y).toBeLessThan(1);
    }
  });

  it('should order the horizontal anchors left to right', () => {
    expect(KeyPosition.BOTTOM_LEFT.x).toBeLessThan(KeyPosition.BOTTOM_CENTER.x);
    expect(KeyPosition.BOTTOM_CENTER.x).toBeLessThan(KeyPosition.BOTTOM_RIGHT.x);
  });
});

describe('KeyboardVisualizer', () => {
  let visualizer;

  beforeEach(() => {
    visualizer = new KeyboardVisualizer({ width: 1000, height: 500, fps: 10 });
  });

  describe('constructor', () => {
    it('should initialize with default options', () => {
      const v = new KeyboardVisualizer();
      expect(v.width).toBe(1920);
      expect(v.height).toBe(1080);
      expect(v.fps).toBe(30);
      expect(v.style).toBe(KeyStyle.MAC);
      expect(v.position).toBe(KeyPosition.BOTTOM_CENTER);
      expect(v.theme.fontSize).toBe(24);
      expect(v.keyEvents).toEqual([]);
    });

    it('should merge a custom theme over the default theme', () => {
      const v = new KeyboardVisualizer({
        style: KeyStyle.WINDOWS, position: KeyPosition.TOP_CENTER, theme: { fontSize: 40, keyText: '#000' }
      });
      expect(v.style).toBe(KeyStyle.WINDOWS);
      expect(v.position).toBe(KeyPosition.TOP_CENTER);
      expect(v.theme.fontSize).toBe(40);
      expect(v.theme.keyText).toBe('#000');
      expect(v.theme.padding).toBe(12);
    });
  });

  describe('addKeyPress', () => {
    it('should store keys with start and end time from a default 1.5s duration', () => {
      visualizer.addKeyPress(['Cmd', 'S'], 2);
      expect(visualizer.keyEvents).toEqual([{ keys: ['Cmd', 'S'], start: 2, end: 3.5 }]);
    });

    it('should wrap a single key in an array', () => {
      visualizer.addKeyPress('Enter', 0, 1);
      expect(visualizer.keyEvents[0]).toEqual({ keys: ['Enter'], start: 0, end: 1 });
    });
  });

  describe('parseKeyCombo', () => {
    it('should split on plus signs', () => {
      expect(visualizer.parseKeyCombo('Cmd+Shift+P')).toEqual(['Cmd', 'Shift', 'P']);
    });

    it('should split on whitespace and drop empties', () => {
      expect(visualizer.parseKeyCombo('Ctrl + C')).toEqual(['Ctrl', 'C']);
    });

    it('should return a single key unchanged', () => {
      expect(visualizer.parseKeyCombo('Escape')).toEqual(['Escape']);
    });
  });

  describe('getKeySymbol', () => {
    it('should use macOS glyphs for the MAC style', () => {
      expect(visualizer.getKeySymbol('cmd')).toBe('⌘');
      expect(visualizer.getKeySymbol('Shift')).toBe('⇧');
      expect(visualizer.getKeySymbol('OPTION')).toBe('⌥');
      expect(visualizer.getKeySymbol('Enter')).toBe('↵');
      expect(visualizer.getKeySymbol('Backspace')).toBe('⌫');
    });

    it('should use text labels for non-Mac styles', () => {
      const win = new KeyboardVisualizer({ style: KeyStyle.WINDOWS });
      expect(win.getKeySymbol('cmd')).toBe('Win');
      expect(win.getKeySymbol('ctrl')).toBe('Ctrl');
      expect(win.getKeySymbol('Delete')).toBe('Del');
      expect(win.getKeySymbol('space')).toBe('Space');
    });

    it('should share arrow glyphs across platforms', () => {
      const win = new KeyboardVisualizer({ style: KeyStyle.WINDOWS });
      expect(visualizer.getKeySymbol('up')).toBe('↑');
      expect(win.getKeySymbol('up')).toBe('↑');
    });

    it('should upper-case keys without a symbol', () => {
      expect(visualizer.getKeySymbol('p')).toBe('P');
      expect(visualizer.getKeySymbol('f12')).toBe('F12');
    });
  });

  describe('renderKeyGroup', () => {
    it('should draw one key cap per key and a plus sign between them', () => {
      const svg = visualizer.renderKeyGroup(['Cmd', 'Shift', 'P'], 1, 1, 0);

      expect(svg.match(/<rect /g)).toHaveLength(3);
      expect(svg).toContain('⌘');
      expect(svg).toContain('⇧');
      expect(svg.match(/>\s*\+\s*</g)).toHaveLength(2);
    });

    it('should not draw a plus sign for a single key', () => {
      expect(visualizer.renderKeyGroup(['Enter'], 1, 1, 0)).not.toMatch(/>\s*\+\s*</);
    });

    it('should apply opacity and scale to the group', () => {
      const svg = visualizer.renderKeyGroup(['A'], 0.5, 0.9, 0);
      expect(svg).toContain('opacity="0.5"');
      expect(svg).toContain('scale(0.9)');
    });

    it('should center the group on the anchor', () => {
      // one key: width max(1 * 24 * 0.7 + 24, 48) = 48.0 at scale 1, anchor x = 500
      const svg = visualizer.renderKeyGroup(['A'], 1, 1, 0);
      const x = Number(svg.match(/translate\(([\d.]+),/)[1]);
      expect(x).toBeCloseTo(500 - 48.8 / 2, 0);
    });

    it('should push the group down by the y offset', () => {
      const y = svg => Number(svg.match(/translate\([\d.-]+, ([\d.-]+)\)/)[1]);
      expect(y(visualizer.renderKeyGroup(['A'], 1, 1, 100))).toBeCloseTo(y(visualizer.renderKeyGroup(['A'], 1, 1, 0)) + 100);
    });

    it('should widen the cap for longer labels', () => {
      const widthOf = svg => Number(svg.match(/<rect [^>]*?\swidth="([\d.]+)"/)[1]);
      expect(widthOf(visualizer.renderKeyGroup(['Escape'], 1, 1, 0)))
        .toBeGreaterThanOrEqual(widthOf(visualizer.renderKeyGroup(['A'], 1, 1, 0)));
      const win = new KeyboardVisualizer({ style: KeyStyle.WINDOWS });
      expect(widthOf(win.renderKeyGroup(['Shift'], 1, 1, 0))).toBeGreaterThan(widthOf(win.renderKeyGroup(['A'], 1, 1, 0)));
    });

    it('should escape key text', () => {
      const svg = visualizer.renderKeyGroup(['<'], 1, 1, 0);
      expect(svg).toContain('&lt;');
    });
  });

  describe('generateKeysSVG', () => {
    const event = { keys: ['Cmd', 'S'], start: 0, end: 2 };

    it('should include the shadow and gradient defs and the keys', () => {
      const svg = visualizer.generateKeysSVG([event], 1);

      expect(svg).toContain('width="1000" height="500"');
      expect(svg).toContain('id="keyShadow"');
      expect(svg).toContain('id="keyGradient"');
      expect(svg).toContain('⌘');
    });

    it('should fade and scale in during the first 0.15s', () => {
      const svg = visualizer.generateKeysSVG([event], 0.075);
      expect(svg).toContain('opacity="0.5"');
      expect(svg).toContain('scale(0.9)');
    });

    it('should hold at full opacity in the middle', () => {
      const svg = visualizer.generateKeysSVG([event], 1);
      expect(svg).toContain('opacity="1"');
      expect(svg).toContain('scale(1)');
    });

    it('should fade out during the last 0.3s', () => {
      const svg = visualizer.generateKeysSVG([event], 1.85);
      expect(svg).toMatch(/opacity="0\.4999\d*"|opacity="0\.5"/);
    });

    it('should stack simultaneous events vertically', () => {
      const y = svg => [...svg.matchAll(/translate\([\d.-]+, ([\d.-]+)\)/g)].map(m => Number(m[1]));
      const [first, second] = y(visualizer.generateKeysSVG([event, { ...event, keys: ['Ctrl', 'C'] }], 1));
      expect(second).toBeGreaterThan(first);
    });
  });

  describe('frame rendering', () => {
    let dir;

    beforeEach(async () => {
      dir = await mkdtemp(join(tmpdir(), 'look-keys-'));
    });

    afterEach(async () => {
      await rm(dir, { recursive: true, force: true });
    });

    it('should write a transparent frame when no key is active', async () => {
      visualizer.addKeyPress(['A'], 5);
      const out = join(dir, 'empty.png');

      await visualizer.renderFrame(0, out);
      expect((await stat(out)).size).toBeGreaterThan(0);
    });

    it('should write a frame with the active keys', async () => {
      visualizer.addKeyPress(['Cmd', 'K'], 0);
      const out = join(dir, 'keys.png');

      await visualizer.renderFrame(0.5, out);
      expect((await stat(out)).size).toBeGreaterThan(0);
    });

    it('should generate one numbered PNG per frame', async () => {
      const paths = await visualizer.generateFrames(dir, 0.3);

      expect(paths).toHaveLength(3);
      expect((await readdir(dir)).sort()).toEqual(['key_000000.png', 'key_000001.png', 'key_000002.png']);
    });
  });
});

describe('parseKeyboardFromScript', () => {
  it('should find bracketed key combinations in order', () => {
    const events = parseKeyboardFromScript('Press [Cmd+K] to open search, then [Enter] to confirm.');

    expect(events.map(e => e.keys)).toEqual(['Cmd+K', 'Enter']);
  });

  it('should space the events two seconds apart starting at one second', () => {
    const events = parseKeyboardFromScript('[A] [B] [C]');

    expect(events.map(e => e.timestamp)).toEqual([1, 3, 5]);
    expect(events.every(e => e.duration === 1.5)).toBe(true);
  });

  it('should ignore brackets that are not key names', () => {
    expect(parseKeyboardFromScript('see [1] and [a b] and [foo-bar]')).toEqual([]);
  });

  it('should return an empty list for a script without keys', () => {
    expect(parseKeyboardFromScript('Nothing to press here.')).toEqual([]);
  });
});
