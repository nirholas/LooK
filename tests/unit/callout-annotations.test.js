/**
 * Tests for callout-annotations.js - arrows, boxes, circles, badges and spotlights for UI annotations
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readdir, stat } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  CalloutRenderer,
  CalloutType,
  ArrowStyle,
  AnnotationColors
} from '../../src/v2/callout-annotations.js';

describe('CalloutType', () => {
  it('should define all callout types', () => {
    expect(CalloutType.ARROW).toBe('arrow');
    expect(CalloutType.BOX).toBe('box');
    expect(CalloutType.CIRCLE).toBe('circle');
    expect(CalloutType.UNDERLINE).toBe('underline');
    expect(CalloutType.BADGE).toBe('badge');
    expect(CalloutType.SPOTLIGHT).toBe('spotlight');
  });
});

describe('ArrowStyle', () => {
  it('should define arrow styles', () => {
    expect(ArrowStyle.CURVED).toBe('curved');
    expect(ArrowStyle.STRAIGHT).toBe('straight');
    expect(ArrowStyle.ELBOW).toBe('elbow');
    expect(ArrowStyle.HAND_DRAWN).toBe('hand-drawn');
  });
});

describe('AnnotationColors', () => {
  it('should define hex color presets', () => {
    for (const color of Object.values(AnnotationColors)) {
      expect(color).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
    expect(AnnotationColors.red).toBe('#FF6B6B');
  });
});

describe('CalloutRenderer', () => {
  let renderer;

  beforeEach(() => {
    renderer = new CalloutRenderer({ width: 1000, height: 500, fps: 10 });
  });

  describe('constructor', () => {
    it('should initialize with default options', () => {
      const r = new CalloutRenderer();
      expect(r.width).toBe(1920);
      expect(r.height).toBe(1080);
      expect(r.fps).toBe(30);
      expect(r.style.color).toBe('#FF6B6B');
      expect(r.style.strokeWidth).toBe(3);
      expect(r.annotations).toEqual([]);
    });

    it('should merge custom style over the defaults', () => {
      const r = new CalloutRenderer({ style: { color: '#00FF00', fontSize: 30 } });
      expect(r.style.color).toBe('#00FF00');
      expect(r.style.fontSize).toBe(30);
      expect(r.style.strokeWidth).toBe(3);
    });
  });

  describe('add methods', () => {
    it('addArrow should store an arrow with defaults', () => {
      renderer.addArrow({ from: { x: 0.1, y: 0.1 }, to: { x: 0.5, y: 0.5 } });

      expect(renderer.annotations[0]).toMatchObject({
        type: CalloutType.ARROW,
        label: '',
        labelPosition: 'start',
        arrowStyle: ArrowStyle.CURVED,
        color: '#FF6B6B',
        startTime: 0,
        endTime: 999,
        animated: true
      });
    });

    it('addArrow should allow disabling the draw animation', () => {
      renderer.addArrow({ from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, animated: false });
      expect(renderer.annotations[0].animated).toBe(false);
    });

    it('addBox should store bounds and default to no pulse', () => {
      renderer.addBox({ bounds: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 }, label: 'Save' });

      expect(renderer.annotations[0]).toMatchObject({
        type: CalloutType.BOX, label: 'Save', labelPosition: 'top', pulse: false
      });
    });

    it('addCircle should pulse by default and honor pulse: false', () => {
      renderer.addCircle({ center: { x: 0.5, y: 0.5 } });
      renderer.addCircle({ center: { x: 0.5, y: 0.5 }, pulse: false });

      expect(renderer.annotations[0]).toMatchObject({ type: CalloutType.CIRCLE, radius: 50, pulse: true });
      expect(renderer.annotations[1].pulse).toBe(false);
    });

    it('addBadge should store the step number and position', () => {
      renderer.addBadge({ position: { x: 0.2, y: 0.3 }, number: 3, label: 'Click' });
      expect(renderer.annotations[0]).toMatchObject({
        type: CalloutType.BADGE, number: 3, label: 'Click', position: { x: 0.2, y: 0.3 }
      });
    });

    it('addSpotlight should apply padding, radius and darkness defaults', () => {
      renderer.addSpotlight({ bounds: { x: 0.1, y: 0.1, width: 0.3, height: 0.3 } });
      expect(renderer.annotations[0]).toMatchObject({
        type: CalloutType.SPOTLIGHT, padding: 20, borderRadius: 12, darkness: 0.7
      });
    });

    it('should use a per-annotation color and time window when given', () => {
      renderer.addBadge({
        position: { x: 0, y: 0 }, number: 1, color: AnnotationColors.blue, startTime: 2, endTime: 4
      });
      expect(renderer.annotations[0]).toMatchObject({ color: '#4ECDC4', startTime: 2, endTime: 4 });
    });
  });

  describe('calculateArrowPath', () => {
    const from = { x: 0.1, y: 0.2 };
    const to = { x: 0.5, y: 0.6 };

    it('should draw a straight line in pixel space', () => {
      expect(renderer.calculateArrowPath(from, to, ArrowStyle.STRAIGHT)).toBe('M 100 100 L 500 300');
    });

    it('should default to straight for an unknown style', () => {
      expect(renderer.calculateArrowPath(from, to, 'zigzag')).toBe('M 100 100 L 500 300');
    });

    it('should draw an L-shaped elbow', () => {
      expect(renderer.calculateArrowPath(from, to, ArrowStyle.ELBOW)).toBe('M 100 100 L 100 300 L 500 300');
    });

    it('should draw a quadratic curve arching above both endpoints', () => {
      expect(renderer.calculateArrowPath(from, to, ArrowStyle.CURVED)).toBe('M 100 100 Q 300 50 500 300');
    });

    it('should draw a cubic path for the hand-drawn style that starts and ends on the endpoints', () => {
      const path = renderer.calculateArrowPath(from, to, ArrowStyle.HAND_DRAWN);
      expect(path).toMatch(/^M 100 100 C [\d.]+ 100 [\d.]+ 300 500 300$/);
    });
  });

  describe('estimatePathLength', () => {
    it('should be the pixel distance scaled by 1.2', () => {
      // dx = 400, dy = 200 px
      expect(renderer.estimatePathLength({ x: 0.1, y: 0.2 }, { x: 0.5, y: 0.6 }))
        .toBeCloseTo(Math.hypot(400, 200) * 1.2);
    });

    it('should be zero for identical points', () => {
      expect(renderer.estimatePathLength({ x: 0.3, y: 0.3 }, { x: 0.3, y: 0.3 })).toBe(0);
    });
  });

  describe('calculateLabelPosition', () => {
    const from = { x: 0.2, y: 0.4 };
    const to = { x: 0.8, y: 0.6 };

    it('should place the start label above the origin', () => {
      expect(renderer.calculateLabelPosition(from, to, 'start')).toEqual({ x: 200, y: 170 });
    });

    it('should place the end label above the target', () => {
      expect(renderer.calculateLabelPosition(from, to, 'end')).toEqual({ x: 800, y: 270 });
    });

    it('should place the middle label between the points', () => {
      expect(renderer.calculateLabelPosition(from, to, 'middle')).toEqual({ x: 500, y: 230 });
    });

    it('should default to the start position', () => {
      expect(renderer.calculateLabelPosition(from, to, undefined)).toEqual({ x: 200, y: 170 });
    });
  });

  describe('renderArrow', () => {
    const arrow = overrides => ({
      type: CalloutType.ARROW, from: { x: 0.1, y: 0.1 }, to: { x: 0.5, y: 0.5 }, label: '',
      labelPosition: 'start', arrowStyle: ArrowStyle.STRAIGHT, color: '#FF6B6B', animated: true,
      ...overrides
    });

    it('should draw the path with the color and arrowhead marker', () => {
      const svg = renderer.renderArrow(arrow({ color: '#123456' }), 1, 0);

      expect(svg).toContain('d="M 100 50 L 500 250"');
      expect(svg).toContain('stroke="#123456"');
      expect(svg).toContain('marker-end="url(#arrowhead)"');
    });

    it('should hide the stroke at progress 0 and fully draw it at progress 1', () => {
      const length = renderer.estimatePathLength({ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.5 });

      expect(renderer.renderArrow(arrow(), 0, 0)).toContain(`stroke-dashoffset="${length}"`);
      expect(renderer.renderArrow(arrow(), 1, 0)).toContain('stroke-dashoffset="0"');
    });

    it('should not animate the stroke when animated is false', () => {
      expect(renderer.renderArrow(arrow({ animated: false }), 0.1, 0)).toContain('stroke-dashoffset="0"');
    });

    it('should show the label only once the arrow is over halfway drawn', () => {
      expect(renderer.renderArrow(arrow({ label: 'Here' }), 0.4, 0)).not.toContain('Here');
      expect(renderer.renderArrow(arrow({ label: 'Here' }), 0.9, 0)).toContain('Here');
    });
  });

  describe('renderBox', () => {
    const box = overrides => ({
      type: CalloutType.BOX, bounds: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 }, label: '',
      labelPosition: 'top', color: '#FF6B6B', pulse: false, ...overrides
    });

    it('should draw an outline rect in pixel space', () => {
      const svg = renderer.renderBox(box(), 1, 0);

      expect(svg).toContain('<rect x="100" y="100" width="300" height="200"');
      expect(svg).toContain('fill="none"');
    });

    it('should draw a wider glow rect behind it', () => {
      expect(renderer.renderBox(box(), 1, 0)).toContain('<rect x="96" y="96" width="308" height="208"');
    });

    it('should scale and fade in with progress', () => {
      const svg = renderer.renderBox(box(), 0.5, 0);
      expect(svg).toContain('scale(0.5)');
      expect(svg).toContain('opacity="0.5"');
    });

    it('should vary scale over time only when pulsing', () => {
      const still = renderer.renderBox(box(), 1, 0.2);
      const pulsing = renderer.renderBox(box({ pulse: true }), 1, 0.2);

      expect(still).toContain('scale(1)');
      expect(pulsing).not.toContain('scale(1)');
    });

    it('should place the label above by default and below for labelPosition bottom', () => {
      // the label background is the only rect filled with the style backgroundColor
      const labelY = svg => Number(svg.match(/<rect x="[^"]+" y="([^"]+)"[^>]*fill="rgba\(0, 0, 0, 0\.8\)"/)[1]);
      const top = renderer.renderBox(box({ label: 'Hi' }), 1, 0);
      const bottom = renderer.renderBox(box({ label: 'Hi', labelPosition: 'bottom' }), 1, 0);

      expect(labelY(top)).toBeLessThan(labelY(bottom));
    });
  });

  describe('renderCircle', () => {
    const circle = overrides => ({
      type: CalloutType.CIRCLE, center: { x: 0.5, y: 0.5 }, radius: 40, label: '', color: '#FF6B6B',
      pulse: false, ...overrides
    });

    it('should draw a stroke-only circle at the pixel center', () => {
      const svg = renderer.renderCircle(circle(), 1, 0);

      expect(svg).toContain('cx="500" cy="250" r="40"');
      expect(svg).toContain('fill="none"');
    });

    it('should grow the radius with progress', () => {
      expect(renderer.renderCircle(circle(), 0.5, 0)).toContain('r="20"');
    });

    it('should oscillate the radius over time when pulsing', () => {
      const a = renderer.renderCircle(circle({ pulse: true }), 1, 0);
      const b = renderer.renderCircle(circle({ pulse: true }), 1, Math.PI / 12);

      expect(a).toContain('r="40"');
      expect(b).not.toContain('cx="500" cy="250" r="40"');
    });

    it('should draw a label when given', () => {
      expect(renderer.renderCircle(circle({ label: 'Pick me' }), 1, 0)).toContain('Pick me');
    });
  });

  describe('renderBadge', () => {
    const badge = overrides => ({
      type: CalloutType.BADGE, position: { x: 0.2, y: 0.4 }, number: 1, label: '', color: '#FF6B6B',
      ...overrides
    });

    it('should draw a filled circle sized from the font with the number inside', () => {
      const svg = renderer.renderBadge(badge({ number: 7 }), 1);

      expect(svg).toContain('cx="200" cy="200" r="18"');
      expect(svg).toContain('fill="#FF6B6B"');
      expect(svg).toMatch(/>\s*7\s*<\/text>/);
    });

    it('should handle multi-digit numbers', () => {
      expect(renderer.renderBadge(badge({ number: 12 }), 1)).toMatch(/>\s*12\s*<\/text>/);
    });

    it('should draw the label to the right of the badge', () => {
      const svg = renderer.renderBadge(badge({ label: 'Open menu' }), 1);
      expect(svg).toContain('Open menu');
    });
  });

  describe('renderSpotlight', () => {
    const spotlight = overrides => ({
      type: CalloutType.SPOTLIGHT, bounds: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 },
      padding: 20, borderRadius: 12, darkness: 0.7, ...overrides
    });

    it('should cut a padded hole out of a full-frame dark overlay', () => {
      const svg = renderer.renderSpotlight(spotlight(), 0);

      expect(svg).toContain('<mask id="spotlight-mask">');
      expect(svg).toContain('x="80" y="80" width="340" height="240"');
      expect(svg).toContain('rx="12"');
    });

    it('should dim by the configured darkness', () => {
      expect(renderer.renderSpotlight(spotlight({ darkness: 0.4 }), 0)).toContain('fill-opacity="0.4"');
    });
  });

  describe('renderLabel', () => {
    it('should size the background from the text length and style', () => {
      // 4 chars * 20px * 0.55 = 44 + 2 * 12 padding = 68 wide; 20 + 12 * 1.5 = 38 tall
      const svg = renderer.renderLabel('Test', 100, 100, '#fff', 1);
      expect(svg).toContain('width="68" height="38"');
      expect(svg).toContain('x="66" y="81"');
    });

    it('should escape label markup', () => {
      const svg = renderer.renderLabel('<img src=x>', 0, 0, '#fff');
      expect(svg).not.toContain('<img');
      expect(svg).toContain('&lt;img');
    });
  });

  describe('generateSVG', () => {
    it('should render defs and only the annotation types supplied', () => {
      renderer.addBadge({ position: { x: 0.5, y: 0.5 }, number: 1 });
      const svg = renderer.generateSVG(renderer.annotations, 1);

      expect(svg).toContain('width="1000" height="500"');
      expect(svg).toContain('<filter id="glow"');
      expect(svg).toContain('<circle');
      expect(svg).not.toContain('spotlight-mask');
    });

    it('should render spotlights before other annotations so they sit underneath', () => {
      renderer.addBadge({ position: { x: 0.5, y: 0.5 }, number: 1 });
      renderer.addSpotlight({ bounds: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 } });
      const svg = renderer.generateSVG(renderer.annotations, 1);

      expect(svg.indexOf('spotlight-mask')).toBeLessThan(svg.indexOf('<circle'));
    });
  });

  describe('frame rendering', () => {
    let dir;

    beforeEach(async () => {
      dir = await mkdtemp(join(tmpdir(), 'look-callouts-'));
    });

    afterEach(async () => {
      await rm(dir, { recursive: true, force: true });
    });

    it('should write a transparent frame when nothing is active', async () => {
      renderer.addBadge({ position: { x: 0.5, y: 0.5 }, number: 1, startTime: 10 });
      const out = join(dir, 'empty.png');

      await renderer.renderFrame(0, out);
      expect((await stat(out)).size).toBeGreaterThan(0);
    });

    it('should write a frame with the active annotation', async () => {
      renderer.addBox({ bounds: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 }, label: 'Box' });
      const out = join(dir, 'box.png');

      await renderer.renderFrame(1, out);
      expect((await stat(out)).size).toBeGreaterThan(0);
    });

    it('should generate one numbered PNG per frame of the duration', async () => {
      const paths = await renderer.generateFrames(dir, 0.3);

      expect(paths).toHaveLength(3);
      expect((await readdir(dir)).sort()).toEqual([
        'annotation_000000.png', 'annotation_000001.png', 'annotation_000002.png'
      ]);
    });
  });
});
