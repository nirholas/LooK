/**
 * Tests for animated-captions.js - word-by-word animated subtitles
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readdir, stat } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  AnimatedCaptionRenderer,
  CaptionStyle,
  CaptionPosition,
  generateWordTimings
} from '../../src/v2/animated-captions.js';

describe('CaptionStyle', () => {
  it('should define all caption animation styles', () => {
    expect(CaptionStyle.KARAOKE).toBe('karaoke');
    expect(CaptionStyle.POP).toBe('pop');
    expect(CaptionStyle.TYPEWRITER).toBe('typewriter');
    expect(CaptionStyle.FADE_WORD).toBe('fade-word');
    expect(CaptionStyle.BOUNCE).toBe('bounce');
    expect(CaptionStyle.SLIDE_UP).toBe('slide-up');
  });
});

describe('CaptionPosition', () => {
  it('should define normalized anchor points inside the frame', () => {
    for (const position of Object.values(CaptionPosition)) {
      expect(position.x).toBeGreaterThanOrEqual(0);
      expect(position.x).toBeLessThanOrEqual(1);
      expect(position.y).toBeGreaterThanOrEqual(0);
      expect(position.y).toBeLessThanOrEqual(1);
    }
  });

  it('should order TOP above CENTER above LOWER_THIRD above BOTTOM', () => {
    expect(CaptionPosition.TOP.y).toBeLessThan(CaptionPosition.CENTER.y);
    expect(CaptionPosition.CENTER.y).toBeLessThan(CaptionPosition.LOWER_THIRD.y);
    expect(CaptionPosition.LOWER_THIRD.y).toBeLessThan(CaptionPosition.BOTTOM.y);
  });
});

describe('AnimatedCaptionRenderer', () => {
  let renderer;

  beforeEach(() => {
    renderer = new AnimatedCaptionRenderer({ width: 640, height: 360, fps: 10 });
  });

  describe('constructor', () => {
    it('should initialize with default options', () => {
      const r = new AnimatedCaptionRenderer();
      expect(r.width).toBe(1920);
      expect(r.height).toBe(1080);
      expect(r.fps).toBe(30);
      expect(r.animationStyle).toBe(CaptionStyle.KARAOKE);
      expect(r.position).toBe(CaptionPosition.BOTTOM);
      expect(r.style.fontSize).toBe(48);
      expect(r.style.highlightColor).toBe('#FFD700');
    });

    it('should merge custom style over the defaults', () => {
      const r = new AnimatedCaptionRenderer({
        animationStyle: CaptionStyle.POP,
        position: CaptionPosition.TOP,
        style: { fontSize: 64, color: '#00FF00' }
      });
      expect(r.animationStyle).toBe(CaptionStyle.POP);
      expect(r.position).toBe(CaptionPosition.TOP);
      expect(r.style.fontSize).toBe(64);
      expect(r.style.color).toBe('#00FF00');
      expect(r.style.highlightColor).toBe('#FFD700');
    });
  });

  describe('parseTimestamp', () => {
    it('should convert SRT timestamps to seconds', () => {
      expect(renderer.parseTimestamp('00:00:00,000')).toBe(0);
      expect(renderer.parseTimestamp('00:00:02,500')).toBe(2.5);
      expect(renderer.parseTimestamp('01:30:00,500')).toBe(5400.5);
    });

    it('should accept a dot as the millisecond separator', () => {
      expect(renderer.parseTimestamp('00:01:05.250')).toBe(65.25);
    });
  });

  describe('parseTranscript', () => {
    it('should pass pre-parsed word timings through unchanged', () => {
      const words = [{ text: 'Hello', start: 0, end: 0.5 }];
      expect(renderer.parseTranscript(words)).toBe(words);
    });

    it('should place SRT words at the cue start with 0.3s per word', () => {
      const srt = `1
00:00:02,000 --> 00:00:04,000
Hello world`;

      const words = renderer.parseTranscript(srt);

      expect(words.map(w => w.text)).toEqual(['Hello', 'world']);
      expect(words[0].start).toBeCloseTo(2.0);
      expect(words[0].end).toBeCloseTo(2.3);
      expect(words[1].start).toBeCloseTo(2.3);
      expect(words[1].end).toBeCloseTo(2.6);
    });

    it('should skip sequence numbers and restart the clock at each cue', () => {
      const srt = `1
00:00:00,000 --> 00:00:01,000
One

2
00:00:10,000 --> 00:00:11,000
Two`;

      const words = renderer.parseTranscript(srt);

      expect(words.map(w => w.text)).toEqual(['One', 'Two']);
      expect(words[1].start).toBeCloseTo(10);
    });

    it('should lay out plain text sequentially from zero', () => {
      const words = renderer.parseTranscript('alpha beta gamma');

      expect(words).toHaveLength(3);
      expect(words[0].start).toBe(0);
      expect(words[2].start).toBeCloseTo(0.6);
    });
  });

  describe('getActiveWords', () => {
    const words = [
      { text: 'a', start: 0, end: 1 },
      { text: 'b', start: 5, end: 6 },
      { text: 'c', start: 20, end: 21 }
    ];

    it('should include words overlapping the window from t-0.5s to t+3s', () => {
      expect(renderer.getActiveWords(words, 0.5).map(w => w.text)).toEqual(['a']);
      expect(renderer.getActiveWords(words, 2.5).map(w => w.text)).toEqual(['b']);
    });

    it('should return nothing when no word is near the current time', () => {
      expect(renderer.getActiveWords(words, 12)).toEqual([]);
    });
  });

  describe('getWordAnimationState', () => {
    const word = { text: 'hi', start: 1, end: 2 };

    it('karaoke dims upcoming words and highlights the active one', () => {
      const r = new AnimatedCaptionRenderer({ animationStyle: CaptionStyle.KARAOKE });

      expect(r.getWordAnimationState(word, 0.5)).toMatchObject({ opacity: 0.4, highlighted: false, isActive: false });
      expect(r.getWordAnimationState(word, 1.5)).toMatchObject({ opacity: 1, highlighted: true, isActive: true });
      expect(r.getWordAnimationState(word, 3)).toMatchObject({ highlighted: false, isPast: true });
    });

    it('pop hides the word before it starts, overshoots, then settles at scale 1', () => {
      const r = new AnimatedCaptionRenderer({ animationStyle: CaptionStyle.POP });

      expect(r.getWordAnimationState(word, 0.9)).toMatchObject({ opacity: 0, scale: 0.5 });
      const mid = r.getWordAnimationState(word, 1.15);
      expect(mid.scale).toBeGreaterThan(1);
      expect(mid.scale).toBeLessThanOrEqual(1.1);
      expect(r.getWordAnimationState(word, 1.5).scale).toBe(1);
    });

    it('fade-word ramps opacity from 0 to 1 over 0.2s', () => {
      const r = new AnimatedCaptionRenderer({ animationStyle: CaptionStyle.FADE_WORD });

      expect(r.getWordAnimationState(word, 0.5).opacity).toBe(0);
      expect(r.getWordAnimationState(word, 1.1).opacity).toBeCloseTo(0.5);
      expect(r.getWordAnimationState(word, 1.5).opacity).toBe(1);
    });

    it('bounce starts at scale 0 and ends at scale 1', () => {
      const r = new AnimatedCaptionRenderer({ animationStyle: CaptionStyle.BOUNCE });

      expect(r.getWordAnimationState(word, 0.5)).toMatchObject({ opacity: 0, scale: 0 });
      expect(r.getWordAnimationState(word, 1.5).scale).toBe(1);
    });

    it('slide-up fades in the word as it starts', () => {
      const r = new AnimatedCaptionRenderer({ animationStyle: CaptionStyle.SLIDE_UP });

      expect(r.getWordAnimationState(word, 0.5).opacity).toBe(0);
      expect(r.getWordAnimationState(word, 1.5).opacity).toBe(1);
    });

    it('typewriter reveals the word when it starts', () => {
      const r = new AnimatedCaptionRenderer({ animationStyle: CaptionStyle.TYPEWRITER });

      expect(r.getWordAnimationState(word, 0.5).opacity).toBe(0);
      expect(r.getWordAnimationState(word, 1.0).opacity).toBe(1);
    });
  });

  describe('getWordTransform', () => {
    it('should emit nothing at scale 1 and a scale transform otherwise', () => {
      expect(renderer.getWordTransform({}, 0, { scale: 1 })).toBe('');
      expect(renderer.getWordTransform({}, 0, { scale: 1.1 })).toContain('scale(1.1)');
    });
  });

  describe('wrapWords', () => {
    const words = ['aaaa', 'bbbb', 'cccc', 'dddd'].map(text => ({ text }));

    it('should keep words on one line when they fit', () => {
      expect(renderer.wrapWords(words, 1000, 10)).toHaveLength(1);
    });

    it('should break to a new line when the width is exceeded', () => {
      // each word is (4 + 1) * 10 = 50 wide; 120 fits two per line
      const lines = renderer.wrapWords(words, 120, 10);
      expect(lines.map(l => l.length)).toEqual([2, 2]);
    });

    it('should never emit an empty line, even for a word wider than the box', () => {
      const lines = renderer.wrapWords([{ text: 'extraordinarily' }], 10, 10);
      expect(lines).toEqual([[{ text: 'extraordinarily' }]]);
    });
  });

  describe('escapeXml', () => {
    it('should escape markup so caption text cannot break the SVG', () => {
      const escaped = renderer.escapeXml('<b>"Tom & Jerry"</b>');
      expect(escaped).not.toContain('<b>');
      expect(escaped).toContain('&lt;');
      expect(escaped).toContain('&amp;');
    });
  });

  describe('generateCaptionSVG', () => {
    const words = [
      { text: 'Hello', start: 0, end: 1 },
      { text: 'world', start: 1, end: 2 }
    ];

    it('should render a frame-sized SVG containing each word', () => {
      const svg = renderer.generateCaptionSVG(words, 0.5);

      expect(svg).toContain('width="640" height="360"');
      expect(svg).toContain('Hello');
      expect(svg).toContain('world');
    });

    it('should highlight only the active karaoke word', () => {
      const svg = renderer.generateCaptionSVG(words, 0.5);

      expect(svg).toContain('fill="#FFD700"');
      expect(svg).toContain('fill="#FFFFFF"');
    });

    it('should omit the outline layer when outlineWidth is 0', () => {
      const plain = new AnimatedCaptionRenderer({ width: 640, height: 360, style: { outlineWidth: 0 } });
      expect(plain.generateCaptionSVG(words, 0.5)).not.toContain('stroke-width');
      expect(renderer.generateCaptionSVG(words, 0.5)).toContain('stroke-width');
    });

    it('should escape word text', () => {
      const svg = renderer.generateCaptionSVG([{ text: '<script>', start: 0, end: 1 }], 0.5);
      expect(svg).not.toContain('<script>');
      expect(svg).toContain('&lt;script&gt;');
    });

    it('should position the box higher for TOP than for BOTTOM', () => {
      const top = new AnimatedCaptionRenderer({ width: 640, height: 360, position: CaptionPosition.TOP });
      const bottom = new AnimatedCaptionRenderer({ width: 640, height: 360, position: CaptionPosition.BOTTOM });
      const yOf = svg => Number(svg.match(/<rect x="[^"]+" y="([^"]+)"/)[1]);

      expect(yOf(top.generateCaptionSVG(words, 0.5))).toBeLessThan(yOf(bottom.generateCaptionSVG(words, 0.5)));
    });
  });

  describe('frame rendering', () => {
    let dir;

    beforeEach(async () => {
      dir = await mkdtemp(join(tmpdir(), 'look-captions-'));
    });

    afterEach(async () => {
      await rm(dir, { recursive: true, force: true });
    });

    it('should write a transparent frame when no word is active', async () => {
      const out = join(dir, 'empty.png');
      await renderer.renderFrame([{ text: 'late', start: 50, end: 51 }], 0, out);
      expect((await stat(out)).size).toBeGreaterThan(0);
    });

    it('should write a caption frame when a word is active', async () => {
      const out = join(dir, 'frame.png');
      await renderer.renderFrame([{ text: 'Hello', start: 0, end: 1 }], 0.5, out);
      expect((await stat(out)).size).toBeGreaterThan(0);
    });

    it('should generate one numbered PNG per frame of the duration', async () => {
      const paths = await renderer.generateFrames([{ text: 'Hi', start: 0, end: 0.5 }], dir, 0.5);

      expect(paths).toHaveLength(5);
      expect(await readdir(dir)).toEqual([
        'caption_000000.png', 'caption_000001.png', 'caption_000002.png',
        'caption_000003.png', 'caption_000004.png'
      ]);
    });

    it('should return no frames for an empty transcript', async () => {
      expect(await renderer.generateFrames([], dir, 1)).toEqual([]);
    });
  });
});

describe('generateWordTimings', () => {
  it('should distribute plain words evenly across the duration', async () => {
    const timings = await generateWordTimings(null, { words: ['a', 'b', 'c', 'd'], duration: 4 });

    expect(timings).toHaveLength(4);
    expect(timings[0].start).toBe(0);
    expect(timings[1].start).toBeCloseTo(1);
    expect(timings[3].start).toBeCloseTo(3);
    // each word ends slightly before the next begins
    expect(timings[0].end).toBeCloseTo(0.9);
  });

  it('should return already-timed words untouched', async () => {
    const words = [{ text: 'x', start: 0, end: 1 }];
    expect(await generateWordTimings(null, { words })).toBe(words);
  });

  it('should return an empty list when given no words', async () => {
    expect(await generateWordTimings(null)).toEqual([]);
  });
});
