/**
 * Tests for lower-thirds.js - name/title overlays
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readdir, stat } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  LowerThirdRenderer,
  LowerThirdStyle,
  LowerThirdTheme,
  createSpeakerIntro,
  createChapterMarker,
  createSocialCTA
} from '../../src/v2/lower-thirds.js';

describe('LowerThirdStyle', () => {
  it('should define all animation styles', () => {
    expect(LowerThirdStyle.SLIDE_LEFT).toBe('slide_left');
    expect(LowerThirdStyle.SLIDE_RIGHT).toBe('slide_right');
    expect(LowerThirdStyle.SLIDE_UP).toBe('slide_up');
    expect(LowerThirdStyle.FADE).toBe('fade');
    expect(LowerThirdStyle.REVEAL).toBe('reveal');
    expect(LowerThirdStyle.TYPEWRITER).toBe('typewriter');
    expect(LowerThirdStyle.SPLIT).toBe('split');
    expect(LowerThirdStyle.MINIMAL).toBe('minimal');
  });
});

describe('LowerThirdTheme', () => {
  it('should define the preset themes', () => {
    for (const name of ['MODERN', 'CORPORATE', 'CREATIVE', 'TECH', 'MINIMAL']) {
      expect(LowerThirdTheme[name]).toBeDefined();
    }
  });

  it('should give every theme the properties the renderer reads', () => {
    for (const theme of Object.values(LowerThirdTheme)) {
      for (const key of ['primaryColor', 'textColor', 'subtitleColor', 'backgroundColor', 'accentColor', 'fontFamily']) {
        expect(typeof theme[key]).toBe('string');
      }
      expect(typeof theme.borderRadius).toBe('number');
    }
  });
});

describe('LowerThirdRenderer', () => {
  let renderer;

  beforeEach(() => {
    renderer = new LowerThirdRenderer({ width: 640, height: 360, fps: 10 });
  });

  describe('constructor', () => {
    it('should initialize with default options', () => {
      const r = new LowerThirdRenderer();
      expect(r.width).toBe(1920);
      expect(r.height).toBe(1080);
      expect(r.fps).toBe(30);
      expect(r.theme).toBe(LowerThirdTheme.MODERN);
      expect(r.position).toBe('bottom-left');
      expect(r.margin).toEqual({ x: 60, y: 100 });
      expect(r.lowerThirds).toEqual([]);
    });

    it('should accept a theme, position and margin', () => {
      const r = new LowerThirdRenderer({
        theme: LowerThirdTheme.TECH, position: 'bottom-right', margin: { x: 10, y: 20 }
      });
      expect(r.theme).toBe(LowerThirdTheme.TECH);
      expect(r.position).toBe('bottom-right');
      expect(r.margin).toEqual({ x: 10, y: 20 });
    });
  });

  describe('add', () => {
    it('should store a lower third with defaults filled in', () => {
      renderer.add({ name: 'Ada Lovelace' });

      expect(renderer.lowerThirds).toHaveLength(1);
      expect(renderer.lowerThirds[0]).toMatchObject({
        name: 'Ada Lovelace',
        title: '',
        subtitle: '',
        social: null,
        logo: null,
        style: LowerThirdStyle.SLIDE_LEFT,
        startTime: 0,
        duration: 5,
        fadeIn: 0.5,
        fadeOut: 0.5,
        holdTime: null
      });
    });

    it('should keep explicit options', () => {
      renderer.add({
        name: 'Grace', title: 'Admiral', subtitle: 'US Navy', social: '@grace',
        style: LowerThirdStyle.REVEAL, startTime: 3, duration: 8, fadeIn: 1, fadeOut: 2, holdTime: 4
      });

      expect(renderer.lowerThirds[0]).toMatchObject({
        title: 'Admiral', subtitle: 'US Navy', social: '@grace', style: LowerThirdStyle.REVEAL,
        startTime: 3, duration: 8, fadeIn: 1, fadeOut: 2, holdTime: 4
      });
    });
  });

  describe('getActiveLowerThirds', () => {
    beforeEach(() => {
      renderer.add({ name: 'Ada', startTime: 2, duration: 5, fadeIn: 1, fadeOut: 1 });
    });

    it('should return nothing before the start and after the end', () => {
      expect(renderer.getActiveLowerThirds(1)).toEqual([]);
      expect(renderer.getActiveLowerThirds(7.5)).toEqual([]);
    });

    it('should drop the item at the instant it starts, while it is still fully transparent', () => {
      expect(renderer.getActiveLowerThirds(2)).toEqual([]);
    });

    it('should ramp progress and opacity during fade-in', () => {
      const [lt] = renderer.getActiveLowerThirds(2.5);
      expect(lt.progress).toBeCloseTo(0.5);
      expect(lt.opacity).toBeCloseTo(0.5);
      expect(lt.localTime).toBeCloseTo(0.5);
    });

    it('should hold at full progress and opacity between fades', () => {
      const [lt] = renderer.getActiveLowerThirds(4);
      expect(lt.progress).toBe(1);
      expect(lt.opacity).toBe(1);
    });

    it('should fade out opacity while keeping progress at 1', () => {
      // duration 5, fadeIn 1, hold 3, fade-out spans localTime 4..5
      const [lt] = renderer.getActiveLowerThirds(6.5);
      expect(lt.progress).toBe(1);
      expect(lt.opacity).toBeCloseTo(0.5);
    });

    it('should use an explicit holdTime to start the fade-out earlier', () => {
      const r = new LowerThirdRenderer();
      r.add({ name: 'Ada', startTime: 0, duration: 10, fadeIn: 1, fadeOut: 1, holdTime: 2 });

      expect(r.getActiveLowerThirds(2)[0].opacity).toBe(1);
      expect(r.getActiveLowerThirds(3.5)[0].opacity).toBeCloseTo(0.5);
    });

    it('should return several overlapping items', () => {
      renderer.add({ name: 'Grace', startTime: 3, duration: 5 });
      expect(renderer.getActiveLowerThirds(4).map(lt => lt.name)).toEqual(['Ada', 'Grace']);
    });
  });

  describe('renderLowerThird', () => {
    const lt = (overrides = {}) => ({
      name: 'Ada Lovelace', title: '', subtitle: '', social: null,
      style: LowerThirdStyle.FADE, progress: 1, opacity: 1, ...overrides
    });

    it('should render the name and only the optional lines that are set', () => {
      const svg = renderer.renderLowerThird(lt({ title: 'Mathematician', social: '@ada' }));

      expect(svg).toContain('Ada Lovelace');
      expect(svg).toContain('Mathematician');
      expect(svg).toContain('@ada');
      expect(svg).not.toContain('font-size="16px" font-weight="400"');
    });

    it('should render the subtitle line when provided', () => {
      expect(renderer.renderLowerThird(lt({ subtitle: 'Analytical Engines' }))).toContain('Analytical Engines');
    });

    it('should escape markup in every text field', () => {
      const svg = renderer.renderLowerThird(lt({ name: '<b>x</b>', title: 'A & B', subtitle: '"q"', social: '<@h>' }));

      expect(svg).not.toContain('<b>');
      expect(svg).toContain('&lt;b&gt;');
      expect(svg).toContain('A &amp; B');
    });

    it('should apply the group opacity', () => {
      expect(renderer.renderLowerThird(lt({ opacity: 0.25 }))).toContain('<g opacity="0.25"');
    });

    it('should slide SLIDE_LEFT in from the left and SLIDE_RIGHT in from the right', () => {
      const left = renderer.renderLowerThird(lt({ style: LowerThirdStyle.SLIDE_LEFT, progress: 0 }));
      const right = renderer.renderLowerThird(lt({ style: LowerThirdStyle.SLIDE_RIGHT, progress: 0 }));

      expect(left).toMatch(/translate\(-\d/);
      expect(right).toMatch(/translate\(\d/);
      expect(right).not.toMatch(/translate\(-/);
    });

    it('should not translate a fully shown slide', () => {
      expect(renderer.renderLowerThird(lt({ style: LowerThirdStyle.SLIDE_LEFT, progress: 1 })))
        .toMatch(/translate\(-?0, 0\)/);
    });

    it('should slide SLIDE_UP vertically', () => {
      expect(renderer.renderLowerThird(lt({ style: LowerThirdStyle.SLIDE_UP, progress: 0 })))
        .toMatch(/translate\(0, [1-9]/);
    });

    it('should clip REVEAL from the right until fully revealed', () => {
      expect(renderer.renderLowerThird(lt({ style: LowerThirdStyle.REVEAL, progress: 0.25 })))
        .toContain('clip-path="inset(0 75% 0 0)"');
    });

    it('should anchor the box by position', () => {
      const xOf = svg => Number(svg.match(/<rect x="([^"]+)"/)[1]);
      const at = position => xOf(new LowerThirdRenderer({ width: 640, height: 360, position }).renderLowerThird(lt()));

      expect(at('bottom-left')).toBe(60);
      expect(at('bottom-center')).toBeGreaterThan(60);
      expect(at('bottom-right')).toBeGreaterThan(at('bottom-center'));
    });

    it('should use the theme colors', () => {
      const tech = new LowerThirdRenderer({ theme: LowerThirdTheme.TECH });
      const svg = tech.renderLowerThird(lt());

      expect(svg).toContain(LowerThirdTheme.TECH.backgroundColor);
      expect(svg).toContain(LowerThirdTheme.TECH.primaryColor);
      expect(svg).toContain('JetBrains Mono');
    });
  });

  describe('generateSVG', () => {
    it('should render an empty frame-sized SVG when nothing is active', () => {
      expect(renderer.generateSVG([], 0)).toBe(
        '<svg width="640" height="360" xmlns="http://www.w3.org/2000/svg"></svg>'
      );
    });

    it('should include every active lower third', () => {
      renderer.add({ name: 'Ada', startTime: 0, duration: 5, fadeIn: 0.1 });
      renderer.add({ name: 'Grace', startTime: 0, duration: 5, fadeIn: 0.1 });

      const svg = renderer.generateSVG(renderer.getActiveLowerThirds(2), 2);
      expect(svg).toContain('Ada');
      expect(svg).toContain('Grace');
    });
  });

  describe('frame rendering', () => {
    let dir;

    beforeEach(async () => {
      dir = await mkdtemp(join(tmpdir(), 'look-lt-'));
    });

    afterEach(async () => {
      await rm(dir, { recursive: true, force: true });
    });

    it('should write a PNG for a frame with an active lower third', async () => {
      renderer.add({ name: 'Ada', startTime: 0, duration: 5, fadeIn: 0.1 });
      const out = join(dir, 'frame.png');

      await renderer.renderFrame(2, out);
      expect((await stat(out)).size).toBeGreaterThan(0);
    });

    it('should generate one numbered PNG per frame', async () => {
      renderer.add({ name: 'Ada', startTime: 0, duration: 1, fadeIn: 0.1 });

      const paths = await renderer.generateFrames(dir, 0.5);

      expect(paths).toHaveLength(5);
      expect((await readdir(dir)).sort()).toEqual([
        'lt_000000.png', 'lt_000001.png', 'lt_000002.png', 'lt_000003.png', 'lt_000004.png'
      ]);
    });
  });
});

describe('createSpeakerIntro', () => {
  it('should build a lower third with defaults', () => {
    expect(createSpeakerIntro('Ada', 'Engineer')).toEqual({
      name: 'Ada', title: 'Engineer', subtitle: '', social: '',
      style: LowerThirdStyle.SLIDE_LEFT, startTime: 2, duration: 6
    });
  });

  it('should map company and twitter options', () => {
    const intro = createSpeakerIntro('Ada', 'Engineer', {
      company: 'Analytical', twitter: '@ada', startTime: 4, duration: 3, style: LowerThirdStyle.FADE
    });

    expect(intro).toMatchObject({ subtitle: 'Analytical', social: '@ada', startTime: 4, duration: 3, style: LowerThirdStyle.FADE });
  });

  it('should fall back to the social option when twitter is absent', () => {
    expect(createSpeakerIntro('Ada', 'Engineer', { social: '@ada_ig' }).social).toBe('@ada_ig');
  });
});

describe('createChapterMarker', () => {
  it('should label the chapter and reveal it', () => {
    expect(createChapterMarker('Setup', 2, 15)).toEqual({
      name: 'Setup', title: 'Chapter 2', style: LowerThirdStyle.REVEAL, startTime: 15, duration: 4
    });
  });

  it('should accept a custom duration', () => {
    expect(createChapterMarker('Setup', 1, 0, { duration: 7 }).duration).toBe(7);
  });
});

describe('createSocialCTA', () => {
  it.each([
    ['twitter', 'Follow on Twitter'],
    ['youtube', 'Subscribe on YouTube'],
    ['github', 'Star on GitHub'],
    ['linkedin', 'Connect on LinkedIn']
  ])('should word the %s call to action', (platform, text) => {
    expect(createSocialCTA(platform, '@look', 10)).toMatchObject({
      name: text, social: '@look', style: LowerThirdStyle.SLIDE_UP, startTime: 10, duration: 5
    });
  });

  it('should fall back to a generic message for unknown platforms', () => {
    expect(createSocialCTA('mastodon', '@look', 0).name).toBe('Follow us');
  });
});
