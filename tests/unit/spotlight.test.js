/**
 * Tests for spotlight.js - dimmed overlay with animated cutouts.
 * Covers the SpotlightRenderer contract: spotlights are added with normalized
 * bounds (0-1), activated by time window with fade transitions, and rendered
 * to an SVG overlay (dark mask rect, per-shape cutouts, glow borders, labels).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { SpotlightRenderer, SpotlightShape } from '../../src/v2/spotlight.js';

const bounds = { x: 0.25, y: 0.25, width: 0.5, height: 0.25 };

describe('SpotlightShape', () => {
  it('should define spotlight shapes', () => {
    expect(SpotlightShape.RECTANGLE).toBe('rectangle');
    expect(SpotlightShape.CIRCLE).toBe('circle');
    expect(SpotlightShape.PILL).toBe('pill');
    expect(SpotlightShape.ELLIPSE).toBe('ellipse');
  });
});

describe('SpotlightRenderer', () => {
  let renderer;

  beforeEach(() => {
    renderer = new SpotlightRenderer({ width: 1000, height: 800 });
  });

  describe('constructor', () => {
    it('should initialize with default options', () => {
      const r = new SpotlightRenderer();
      expect(r.width).toBe(1920);
      expect(r.height).toBe(1080);
      expect(r.fps).toBe(30);
      expect(r.darkness).toBe(0.7);
      expect(r.blur).toBe(0);
      expect(r.glowSize).toBe(20);
      expect(r.spotlights).toEqual([]);
    });

    it('should accept custom options', () => {
      const r = new SpotlightRenderer({ width: 640, height: 360, fps: 60, darkness: 0.5, glowSize: 8 });
      expect(r.width).toBe(640);
      expect(r.height).toBe(360);
      expect(r.fps).toBe(60);
      expect(r.darkness).toBe(0.5);
      expect(r.glowSize).toBe(8);
    });
  });

  describe('addSpotlight', () => {
    it('should store a spotlight with defaults', () => {
      renderer.addSpotlight({ bounds });

      expect(renderer.spotlights).toHaveLength(1);
      expect(renderer.spotlights[0]).toMatchObject({
        bounds,
        shape: SpotlightShape.RECTANGLE,
        padding: 20,
        borderRadius: 12,
        startTime: 0,
        endTime: 999,
        label: null,
        labelPosition: 'top',
        transition: 0.3
      });
    });

    it('should honor explicit options', () => {
      renderer.addSpotlight({
        bounds,
        shape: SpotlightShape.CIRCLE,
        padding: 5,
        startTime: 2,
        endTime: 4,
        label: 'Click here',
        labelPosition: 'bottom',
        transition: 0.5
      });

      expect(renderer.spotlights[0]).toMatchObject({
        shape: SpotlightShape.CIRCLE,
        padding: 5,
        startTime: 2,
        endTime: 4,
        label: 'Click here',
        labelPosition: 'bottom',
        transition: 0.5
      });
    });
  });

  describe('addFollowSpotlight', () => {
    it('should convert cursor points inside the window into centered spotlights', () => {
      renderer.addFollowSpotlight(
        [
          { t: 500, x: 500, y: 400 },
          { t: 1500, x: 250, y: 200 },
          { t: 9000, x: 100, y: 100 }
        ],
        { startTime: 0, endTime: 2, size: { width: 0.2, height: 0.1 } }
      );

      expect(renderer.spotlights).toHaveLength(2);
      const first = renderer.spotlights[0];
      expect(first.startTime).toBeCloseTo(0.5);
      expect(first.endTime).toBeCloseTo(0.6);
      expect(first.bounds.x).toBeCloseTo(0.5 - 0.1);
      expect(first.bounds.y).toBeCloseTo(0.5 - 0.05);
      expect(first.bounds.width).toBe(0.2);
      expect(first.bounds.height).toBe(0.1);
    });
  });

  describe('getActiveSpotlights', () => {
    beforeEach(() => {
      renderer.addSpotlight({ bounds, startTime: 5, endTime: 8, transition: 1 });
    });

    it('should be fully opaque inside the time window', () => {
      const active = renderer.getActiveSpotlights(6);
      expect(active).toHaveLength(1);
      expect(active[0].opacity).toBe(1);
    });

    it('should fade in before startTime', () => {
      const active = renderer.getActiveSpotlights(4.5);
      expect(active).toHaveLength(1);
      expect(active[0].opacity).toBeCloseTo(0.5);
    });

    it('should fade out after endTime', () => {
      const active = renderer.getActiveSpotlights(8.25);
      expect(active).toHaveLength(1);
      expect(active[0].opacity).toBeCloseTo(0.75);
    });

    it('should return nothing outside the fade range', () => {
      expect(renderer.getActiveSpotlights(3)).toHaveLength(0);
      expect(renderer.getActiveSpotlights(10)).toHaveLength(0);
    });

    it('should not mutate the stored spotlight', () => {
      renderer.getActiveSpotlights(4.5);
      expect(renderer.spotlights[0]).not.toHaveProperty('opacity');
    });
  });

  describe('generateSpotlightCutout', () => {
    // bounds * 1000x800 plus padding 10: x=240 y=190 w=520 h=220
    const base = { bounds, padding: 10, borderRadius: 6, opacity: 1 };

    it('should render a rounded rect for rectangle', () => {
      const out = renderer.generateSpotlightCutout({ ...base, shape: SpotlightShape.RECTANGLE });
      expect(out).toContain('<rect x="240" y="190" width="520" height="220" rx="6" ry="6"');
    });

    it('should render a circle sized to the larger side', () => {
      const out = renderer.generateSpotlightCutout({ ...base, shape: SpotlightShape.CIRCLE });
      expect(out).toContain('<circle cx="500" cy="300" r="260"');
    });

    it('should render an ellipse with half-extent radii', () => {
      const out = renderer.generateSpotlightCutout({ ...base, shape: SpotlightShape.ELLIPSE });
      expect(out).toContain('<ellipse cx="500" cy="300" rx="260" ry="110"');
    });

    it('should render a pill with radius of half the shorter side', () => {
      const out = renderer.generateSpotlightCutout({ ...base, shape: SpotlightShape.PILL });
      expect(out).toContain('rx="110" ry="110"');
    });

    it('should carry the fade opacity into the cutout', () => {
      const out = renderer.generateSpotlightCutout({ ...base, shape: SpotlightShape.RECTANGLE, opacity: 0.4 });
      expect(out).toContain('fill-opacity="0.4"');
    });
  });

  describe('generateSVG', () => {
    it('should return an empty transparent SVG when nothing is active', () => {
      const svg = renderer.generateSVG([], 0);
      expect(svg).toBe('<svg width="1000" height="800" xmlns="http://www.w3.org/2000/svg"></svg>');
    });

    it('should render a dark mask overlay with a cutout per spotlight', () => {
      renderer.addSpotlight({ bounds, shape: SpotlightShape.CIRCLE });
      renderer.addSpotlight({ bounds, shape: SpotlightShape.RECTANGLE });
      const svg = renderer.generateSVG(renderer.getActiveSpotlights(1), 1);

      expect(svg).toContain('<mask id="spotlight-mask-');
      expect(svg).toContain('fill="black" fill-opacity="0.7"');
      expect(svg).toContain('<circle');
      expect(svg).toContain('<rect x="230"');
    });

    it('should draw glow borders by default', () => {
      renderer.addSpotlight({ bounds });
      const svg = renderer.generateSVG(renderer.getActiveSpotlights(1), 1);
      expect(svg).toContain('feGaussianBlur');
      expect(svg).toContain(`stroke="${renderer.glowColor}"`);
    });

    it('should reference the glow filter id it defines', () => {
      renderer.addSpotlight({ bounds });
      const border = renderer.generateGlowBorder(renderer.getActiveSpotlights(1)[0]);
      const defined = /<filter id="(glow-[^"]+)"/.exec(border)[1];
      const referenced = /filter="url\(#(glow-[^)]+)\)"/.exec(border)[1];
      expect(referenced).toBe(defined);
    });

    it('should render labels, escaping markup', () => {
      renderer.addSpotlight({ bounds, label: 'Save <now> & go' });
      const svg = renderer.generateSVG(renderer.getActiveSpotlights(1), 1);
      expect(svg).toContain('Save &lt;now&gt; &amp; go');
      expect(svg).not.toContain('Save <now>');
    });
  });

  describe('generateLabel', () => {
    const spot = { bounds, padding: 10, label: 'Hi', opacity: 1 };

    it('should place the label above by default and below for bottom', () => {
      const top = renderer.generateLabel({ ...spot, labelPosition: 'top' });
      const bottom = renderer.generateLabel({ ...spot, labelPosition: 'bottom' });
      const textY = (s) => Number(/<text x="[\d.]+" y="([\d.]+)"/.exec(s)[1]);
      expect(textY(top)).toBeLessThan(textY(bottom));
    });

    it('should place left and right labels outside the horizontal extents', () => {
      const left = renderer.generateLabel({ ...spot, labelPosition: 'left' });
      const right = renderer.generateLabel({ ...spot, labelPosition: 'right' });
      const textX = (s) => Number(/<text x="([\d.-]+)"/.exec(s)[1]);
      expect(textX(left)).toBeLessThan(250);
      expect(textX(right)).toBeGreaterThan(750);
    });

    it('should apply the fade opacity to the label group', () => {
      const out = renderer.generateLabel({ ...spot, labelPosition: 'top', opacity: 0.3 });
      expect(out).toContain('<g opacity="0.3">');
    });
  });

  describe('escapeXml', () => {
    it('should escape XML special characters', () => {
      expect(renderer.escapeXml('<a href="x">&\'</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
    });

    it('should return an empty string for empty input', () => {
      expect(renderer.escapeXml('')).toBe('');
      expect(renderer.escapeXml(null)).toBe('');
    });
  });
});
