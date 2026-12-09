/**
 * Tests for intelligent-recorder.js - context-aware recording with natural cursor movement
 *
 * The Playwright page is replaced by a recording stub (it is a browser boundary).
 * CursorTracker and every planner in the module are the real implementations.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  NaturalCursor,
  ElementPrioritizer,
  DemoFlowPlanner,
  IntelligentRecorder
} from '../../src/v2/intelligent-recorder.js';
import { CursorTracker } from '../../src/v2/cursor-tracker.js';

function createPage() {
  return {
    mouse: { move: vi.fn().mockResolvedValue(undefined), click: vi.fn().mockResolvedValue(undefined) },
    evaluate: vi.fn().mockResolvedValue(undefined),
    $: vi.fn().mockResolvedValue(null)
  };
}

function element(overrides = {}) {
  return {
    selector: 'div.item',
    text: 'Plain',
    tag: 'div',
    isButton: false,
    rect: { x: 100, y: 700, width: 100, height: 40, centerX: 150, centerY: 720 },
    ...overrides
  };
}

describe('NaturalCursor', () => {
  let page;
  let tracker;
  let cursor;

  beforeEach(() => {
    page = createPage();
    tracker = new CursorTracker({ fps: 60 });
    cursor = new NaturalCursor(page, tracker, 1000, 800);
    // Real timing is not what is under test: resolve sleeps immediately.
    vi.spyOn(cursor, 'sleep').mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should start at the centre of the viewport', () => {
    expect(cursor.currentX).toBe(500);
    expect(cursor.currentY).toBe(400);
  });

  describe('moveTo', () => {
    it('should end exactly on the target', async () => {
      await cursor.moveTo(800, 300);

      expect(cursor.currentX).toBe(800);
      expect(cursor.currentY).toBe(300);
    });

    it('should move the real mouse and record every point in the tracker', async () => {
      await cursor.moveTo(800, 300);

      expect(page.mouse.move.mock.calls.length).toBeGreaterThan(10);
      expect(tracker.positions.length).toBe(page.mouse.move.mock.calls.length);
    });

    it('should travel along a curve instead of a straight line', async () => {
      await cursor.moveTo(900, 400, { overshoot: false, wobble: false });

      // Start and target share y = 400; a straight path would never leave it.
      const offLine = page.mouse.move.mock.calls.some(([, y]) => Math.abs(y - 400) > 1);
      expect(offLine).toBe(true);
    });

    it('should follow a straight-in, steady path with overshoot and wobble off', async () => {
      await cursor.moveTo(900, 400, { overshoot: false, wobble: false });
      const [lastX, lastY] = page.mouse.move.mock.calls.at(-1);

      expect(lastX).toBeCloseTo(900, 5);
      expect(lastY).toBeCloseTo(400, 5);
    });

    it('should overshoot long moves and then correct back', async () => {
      await cursor.moveTo(900, 400, { wobble: false });
      const xs = page.mouse.move.mock.calls.map(([x]) => x);

      expect(Math.max(...xs)).toBeGreaterThan(900);
      expect(xs.at(-1)).toBeCloseTo(900, 5);
    });

    it('should not overshoot short moves', async () => {
      await cursor.moveTo(540, 400, { wobble: false });
      const xs = page.mouse.move.mock.calls.map(([x]) => x);

      expect(Math.max(...xs)).toBeLessThanOrEqual(540.0001);
    });

    it('should dwell at the end when pauseAtEnd is set', async () => {
      await cursor.moveTo(600, 400, { overshoot: false, pauseAtEnd: 250 });

      expect(cursor.sleep).toHaveBeenCalledWith(250);
    });

    it('should clamp movement time between 200ms and 800ms', async () => {
      await cursor.moveTo(990, 790, { duration: 5000, overshoot: false });
      const longSteps = page.mouse.move.mock.calls.length;
      page.mouse.move.mockClear();
      cursor.currentX = 500;
      cursor.currentY = 400;
      await cursor.moveTo(501, 400, { duration: 1, overshoot: false });
      const shortSteps = page.mouse.move.mock.calls.length;

      expect(longSteps).toBe(Math.ceil(800 / 16) + 1);
      expect(shortSteps).toBe(Math.ceil(200 / 16) + 1);
    });
  });

  describe('microCorrect', () => {
    it('should interpolate onto the target in 6 points', async () => {
      cursor.currentX = 100;
      cursor.currentY = 100;
      await cursor.microCorrect(110, 90);

      expect(page.mouse.move).toHaveBeenCalledTimes(6);
      expect(page.mouse.move).toHaveBeenNthCalledWith(1, 100, 100);
      expect(page.mouse.move).toHaveBeenLastCalledWith(110, 90);
      expect(cursor.currentX).toBe(110);
      expect(cursor.currentY).toBe(90);
    });
  });

  describe('scan', () => {
    it('should sweep across the area in one move per 200ms plus the start', async () => {
      const moveTo = vi.spyOn(cursor, 'moveTo').mockResolvedValue(undefined);
      await cursor.scan(0, 0, 500, 100, 1000);

      expect(moveTo).toHaveBeenCalledTimes(6);
      const [firstX] = moveTo.mock.calls[0];
      const [lastX] = moveTo.mock.calls.at(-1);
      expect(Math.abs(firstX - 0)).toBeLessThanOrEqual(10);
      expect(Math.abs(lastX - 500)).toBeLessThanOrEqual(10);
      expect(moveTo.mock.calls.every(([, , opts]) => opts.overshoot === false)).toBe(true);
    });
  });

  describe('idle', () => {
    it('should drift by a few pixels and keep recording until time is up', async () => {
      const startX = cursor.currentX;
      const startY = cursor.currentY;
      await cursor.idle(15);

      expect(page.mouse.move.mock.calls.length).toBeGreaterThan(0);
      expect(tracker.positions.length).toBe(page.mouse.move.mock.calls.length);
      for (const [x, y] of page.mouse.move.mock.calls) {
        expect(Math.abs(x - startX)).toBeLessThan(2.5 * page.mouse.move.mock.calls.length);
        expect(Math.abs(y - startY)).toBeLessThan(2.5 * page.mouse.move.mock.calls.length);
      }
    });
  });
});

describe('ElementPrioritizer', () => {
  let prioritizer;

  beforeEach(() => {
    prioritizer = new ElementPrioritizer();
  });

  describe('prioritize', () => {
    it('should sort by descending score', () => {
      const result = prioritizer.prioritize([
        element({ selector: 'p.plain', text: 'Paragraph of content' }),
        element({ selector: 'button.primary', text: 'Get started', isButton: true, tag: 'button' }),
        element({ selector: 'a.link', text: 'Docs' })
      ]);

      expect(result.map(e => e.selector)[0]).toBe('button.primary');
      const scores = result.map(e => e.score);
      expect(scores).toEqual([...scores].sort((a, b) => b - a));
    });

    it('should skip elements that were already visited', () => {
      const result = prioritizer.prioritize(
        [element({ selector: 'a' }), element({ selector: 'b' })],
        { visitedElements: new Set(['a']) }
      );

      expect(result.map(e => e.selector)).toEqual(['b']);
    });

    it('should not mutate the input elements', () => {
      const input = element();
      prioritizer.prioritize([input]);

      expect(input.score).toBeUndefined();
    });
  });

  describe('scoreElement', () => {
    const w = new ElementPrioritizer().weights;

    it('should score nothing for an empty element', () => {
      expect(prioritizer.scoreElement({}, {})).toBe(0);
    });

    it('should reward call-to-action text', () => {
      const cta = prioritizer.scoreElement({ text: 'Sign up' }, {});
      const plain = prioritizer.scoreElement({ text: 'Hello there' }, {});

      expect(cta - plain).toBe(w.isCTA);
    });

    it('should reward primary selectors and buttons', () => {
      expect(prioritizer.scoreElement({ selector: 'a.hero-link' }, {})).toBe(w.isPrimary);
      expect(prioritizer.scoreElement({ isButton: true }, {})).toBe(w.isButton);
      expect(prioritizer.scoreElement({ tag: 'button' }, {})).toBe(w.isButton);
    });

    it('should only count text between 3 and 49 characters', () => {
      expect(prioritizer.scoreElement({ text: 'ab' }, {})).toBe(0);
      expect(prioritizer.scoreElement({ text: 'abc' }, {})).toBe(w.hasText);
      expect(prioritizer.scoreElement({ text: 'x'.repeat(50) }, {})).toBe(0);
    });

    it('should cap the size bonus at 2 * the size weight', () => {
      const big = prioritizer.scoreElement({ rect: { y: 9999, width: 5000, height: 5000 } }, {});
      expect(big).toBe(2 * w.size);
    });

    it('should favour elements near the top of the page', () => {
      const top = prioritizer.scoreElement({ rect: { y: 0, width: 0, height: 0 } }, {});
      const mid = prioritizer.scoreElement({ rect: { y: 300, width: 0, height: 0 } }, {});
      const below = prioritizer.scoreElement({ rect: { y: 600, width: 0, height: 0 } }, {});

      expect(top).toBe(w.position);
      expect(mid).toBeCloseTo(w.position / 2, 5);
      expect(below).toBe(0);
    });

    it('should boost pricing content when focusing on pricing', () => {
      const el = { text: 'Pricing plans' };

      expect(prioritizer.scoreElement(el, { focus: 'pricing' }) - prioritizer.scoreElement(el, {})).toBe(3);
      expect(prioritizer.scoreElement(el, { focus: 'features' })).toBe(prioritizer.scoreElement(el, {}));
    });

    it('should boost feature content when focusing on features', () => {
      const el = { text: 'Feature list' };

      expect(prioritizer.scoreElement(el, { focus: 'features' }) - prioritizer.scoreElement(el, {})).toBe(3);
    });
  });
});

describe('DemoFlowPlanner', () => {
  let planner;

  beforeEach(() => {
    planner = new DemoFlowPlanner();
  });

  function pageInfo(overrides = {}) {
    return {
      viewportHeight: 1000,
      pageHeight: 3000,
      cta: { text: 'Get started', rect: { centerX: 100, centerY: 100 } },
      elements: [
        { text: 'Powerful features for teams', rect: { y: 100 } },
        { text: 'See how it works step by step', rect: { y: 900 } },
        { text: 'Simple pricing plans', rect: { y: 1700 } }
      ],
      ...overrides
    };
  }

  describe('identifySections', () => {
    it('should group elements by vertical position and classify each section', () => {
      const sections = planner.identifySections(pageInfo());

      expect(sections.map(s => s.type)).toEqual(['features', 'how_it_works', 'pricing']);
      expect(sections.map(s => s.index)).toEqual([0, 1, 2]);
      expect(sections.map(s => s.scrollY)).toEqual([0, 800, 1600]);
    });

    it('should skip sections without elements', () => {
      const sections = planner.identifySections(pageInfo({ elements: [{ text: 'Only here', rect: { y: 100 } }] }));

      expect(sections).toHaveLength(1);
      expect(sections[0].type).toBe('content');
    });

    it('should cap the page at 5 sections', () => {
      const elements = Array.from({ length: 12 }, (_, i) => ({ text: `Block ${i}`, rect: { y: i * 800 + 10 } }));
      const sections = planner.identifySections(pageInfo({ pageHeight: 20000, elements }));

      expect(sections.length).toBeLessThanOrEqual(5);
    });

    it('should return nothing when there are no elements', () => {
      expect(planner.identifySections({ viewportHeight: 1000, pageHeight: 1000 })).toEqual([]);
    });

    it('should truncate section text to 200 characters', () => {
      const long = 'word '.repeat(100);
      const sections = planner.identifySections(pageInfo({ elements: [{ text: long, rect: { y: 10 } }] }));

      expect(sections[0].text.length).toBe(200);
    });
  });

  describe('createFlow', () => {
    it('should open with a scan and close with scroll_top then final_cta', () => {
      const flow = planner.createFlow(pageInfo());

      expect(flow[0]).toMatchObject({ phase: 'intro', type: 'scan' });
      expect(flow.at(-2)).toMatchObject({ phase: 'outro', type: 'scroll_top' });
      expect(flow.at(-1)).toMatchObject({ phase: 'outro', type: 'final_cta' });
    });

    it('should highlight the CTA when the page has one', () => {
      const info = pageInfo();
      const flow = planner.createFlow(info);

      expect(flow[1]).toMatchObject({ phase: 'intro', type: 'highlight', target: info.cta, duration: 1500 });
    });

    it('should omit the highlight step when there is no CTA', () => {
      const flow = planner.createFlow(pageInfo({ cta: undefined }));

      expect(flow.some(s => s.type === 'highlight')).toBe(false);
    });

    it('should scroll to and explore each section in order', () => {
      const flow = planner.createFlow(pageInfo());
      const content = flow.filter(s => s.phase === 'content');

      expect(content.map(s => s.type)).toEqual([
        'scroll_to_section', 'explore_section',
        'scroll_to_section', 'explore_section',
        'scroll_to_section', 'explore_section'
      ]);
      expect(content.filter(s => s.type === 'explore_section').map(s => s.narration))
        .toEqual(['features', 'how_it_works', 'pricing']);
    });

    it('should split the duration across sections plus intro and outro', () => {
      const flow = planner.createFlow(pageInfo(), { duration: 50000 });
      const explore = flow.find(s => s.type === 'explore_section');
      const intro = flow[0];

      // 50000 / (3 sections + 2) = 10000 per section; explore gets that minus the 800ms scroll
      expect(explore.duration).toBe(9200);
      expect(intro.duration).toBe(4000);
    });

    it('should never give a section less than 2 seconds or the intro more than its share', () => {
      const flow = planner.createFlow(pageInfo(), { duration: 3000 });
      const explore = flow.find(s => s.type === 'explore_section');

      expect(explore.duration).toBe(2000);
      expect(flow[0].duration).toBeLessThanOrEqual(3000 / 5);
    });

    it('should default to a 25 second walkthrough', () => {
      const flow = planner.createFlow(pageInfo());
      const explore = flow.find(s => s.type === 'explore_section');

      expect(explore.duration).toBe(25000 / 5 - 800);
    });
  });
});

describe('IntelligentRecorder', () => {
  let recorder;

  beforeEach(() => {
    recorder = new IntelligentRecorder();
  });

  describe('constructor', () => {
    it('should initialise with default options', () => {
      expect(recorder).toMatchObject({
        width: 1920,
        height: 1080,
        fps: 60,
        duration: 25000,
        style: 'walkthrough',
        focus: 'features',
        interactive: true,
        verbose: false,
        browser: null,
        page: null
      });
      expect(recorder.tracker).toBeInstanceOf(CursorTracker);
      expect(recorder.prioritizer).toBeInstanceOf(ElementPrioritizer);
      expect(recorder.planner).toBeInstanceOf(DemoFlowPlanner);
      expect(recorder.visitedElements.size).toBe(0);
    });

    it('should accept custom options', () => {
      const r = new IntelligentRecorder({
        width: 1280, height: 720, fps: 30, duration: 60000,
        style: 'tour', focus: 'pricing', interactive: false, verbose: true
      });

      expect(r).toMatchObject({
        width: 1280, height: 720, fps: 30, duration: 60000,
        style: 'tour', focus: 'pricing', interactive: false, verbose: true
      });
      expect(r.tracker.fps).toBe(30);
    });
  });

  describe('log', () => {
    afterEach(() => vi.restoreAllMocks());

    it('should be silent unless verbose', () => {
      const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
      recorder.log('quiet');
      expect(spy).not.toHaveBeenCalled();

      new IntelligentRecorder({ verbose: true }).log('loud');
      expect(spy).toHaveBeenCalledWith('loud');
    });
  });

  describe('flow execution', () => {
    let page;

    beforeEach(() => {
      page = createPage();
      recorder.page = page;
      recorder.cursor = new NaturalCursor(page, recorder.tracker, recorder.width, recorder.height);
      vi.spyOn(recorder.cursor, 'moveTo').mockResolvedValue(undefined);
      vi.spyOn(recorder.cursor, 'scan').mockResolvedValue(undefined);
      vi.spyOn(recorder.cursor, 'idle').mockResolvedValue(undefined);
      vi.spyOn(recorder, 'sleep').mockResolvedValue(undefined);
      recorder.recordingStartTime = Date.now();
    });

    afterEach(() => vi.restoreAllMocks());

    it('should scale a scan area to pixel coordinates', async () => {
      await recorder.executeScan({ area: { x: 0.1, y: 0.1, w: 0.8, h: 0.4 }, duration: 3000 });

      expect(recorder.cursor.scan).toHaveBeenCalledWith(192, 108, 1728, 540, 3000);
    });

    it('should click the CTA and record the click when interactive', async () => {
      const target = { text: 'Get started', rect: { centerX: 400, centerY: 300 } };
      await recorder.executeHighlight({ target, duration: 1500 });

      expect(recorder.cursor.moveTo).toHaveBeenCalledWith(400, 300, { duration: 300 });
      expect(page.mouse.click).toHaveBeenCalledWith(400, 300);
      expect(recorder.tracker.clicks).toHaveLength(1);
      expect(recorder.sleep).toHaveBeenCalledWith(1200);
    });

    it('should only hover the CTA when not interactive', async () => {
      recorder.interactive = false;
      await recorder.executeHighlight({
        target: { text: 'Go', rect: { centerX: 1, centerY: 2 } },
        duration: 1500
      });

      expect(page.mouse.click).not.toHaveBeenCalled();
      expect(recorder.tracker.clicks).toHaveLength(0);
    });

    it('should ignore a highlight without a target rect', async () => {
      await recorder.executeHighlight({ target: null, duration: 1500 });

      expect(recorder.cursor.moveTo).not.toHaveBeenCalled();
    });

    it('should smooth-scroll to a section and wait for it', async () => {
      await recorder.executeScrollToSection({ target: { scrollY: 800 }, duration: 800 });

      expect(page.evaluate).toHaveBeenCalledWith(expect.any(Function), 800);
      expect(recorder.sleep).toHaveBeenCalledWith(800);
    });

    it('should skip scrolling when the section is at the top', async () => {
      await recorder.executeScrollToSection({ target: { scrollY: 0 }, duration: 800 });

      expect(page.evaluate).not.toHaveBeenCalled();
    });

    it('should visit at most 4 elements per section and remember them', async () => {
      recorder.interactive = false;
      const elements = Array.from({ length: 6 }, (_, i) => element({
        selector: `el-${i}`,
        text: `Element ${i}`,
        rect: { x: 0, y: 100 + i, width: 10, height: 10, centerX: 10 + i, centerY: 20 + i }
      }));
      await recorder.executeExploreSection({ elements, duration: 8000, target: { type: 'features' } }, {});

      expect(recorder.cursor.moveTo).toHaveBeenCalledTimes(4);
      expect(recorder.visitedElements.size).toBe(4);
    });

    it('should not revisit elements across sections', async () => {
      recorder.interactive = false;
      const el = element({ selector: 'same', rect: { centerX: 5, centerY: 5, y: 10, width: 1, height: 1 } });
      await recorder.executeExploreSection({ elements: [el], duration: 4000 }, {});
      await recorder.executeExploreSection({ elements: [el], duration: 4000 }, {});

      expect(recorder.cursor.moveTo).toHaveBeenCalledTimes(1);
    });

    it('should scan the page when a section has no elements', async () => {
      await recorder.executeExploreSection({ elements: [], duration: 3000 }, {});

      expect(recorder.cursor.scan).toHaveBeenCalledWith(384, 324, 1536, 648, 3000);
    });

    it('should scroll back to the top', async () => {
      await recorder.executeScrollTop();

      expect(page.evaluate).toHaveBeenCalledTimes(1);
      expect(recorder.sleep).toHaveBeenCalledWith(1000);
    });

    it('should settle on the CTA at the end, or the page centre without one', async () => {
      await recorder.executeFinalCTA({ target: { rect: { centerX: 700, centerY: 200 } }, duration: 2000 });
      expect(recorder.cursor.moveTo).toHaveBeenLastCalledWith(700, 200, { duration: 400 });
      expect(recorder.cursor.idle).toHaveBeenCalledWith(1600);

      await recorder.executeFinalCTA({ target: null, duration: 2000 });
      expect(recorder.cursor.moveTo).toHaveBeenLastCalledWith(960, 540, { duration: 400 });
    });

    it('should dispatch every flow step type', async () => {
      const spies = {
        scan: vi.spyOn(recorder, 'executeScan').mockResolvedValue(),
        highlight: vi.spyOn(recorder, 'executeHighlight').mockResolvedValue(),
        scrollTo: vi.spyOn(recorder, 'executeScrollToSection').mockResolvedValue(),
        explore: vi.spyOn(recorder, 'executeExploreSection').mockResolvedValue(),
        top: vi.spyOn(recorder, 'executeScrollTop').mockResolvedValue(),
        cta: vi.spyOn(recorder, 'executeFinalCTA').mockResolvedValue()
      };
      const flow = [
        { phase: 'intro', type: 'scan' },
        { phase: 'intro', type: 'highlight' },
        { phase: 'content', type: 'scroll_to_section' },
        { phase: 'content', type: 'explore_section' },
        { phase: 'outro', type: 'scroll_top' },
        { phase: 'outro', type: 'final_cta' }
      ];

      await recorder.executeFlow(flow, {});

      for (const spy of Object.values(spies)) expect(spy).toHaveBeenCalledTimes(1);
    });

    it('should stop executing once the time budget is nearly used up', async () => {
      const scan = vi.spyOn(recorder, 'executeScan').mockResolvedValue();
      recorder.recordingStartTime = Date.now() - (recorder.duration - 500);

      await recorder.executeFlow([{ phase: 'intro', type: 'scan' }], {});

      expect(scan).not.toHaveBeenCalled();
    });
  });

  describe('dismissBlockers', () => {
    afterEach(() => vi.restoreAllMocks());

    it('should click matching blockers and survive ones that fail', async () => {
      const click = vi.fn().mockResolvedValue(undefined);
      const detached = { click: vi.fn().mockRejectedValue(new Error('detached')) };
      recorder.page = {
        $: vi.fn(async selector => {
          if (selector === '[aria-label="Close"]') return { click };
          if (selector === '[class*="cookie"] button') return detached;
          return null;
        })
      };
      vi.spyOn(recorder, 'sleep').mockResolvedValue(undefined);

      await expect(recorder.dismissBlockers()).resolves.toBeUndefined();

      expect(detached.click).toHaveBeenCalledTimes(1);
      expect(click).toHaveBeenCalledTimes(1);
    });
  });

  describe('cleanup', () => {
    it('should close the browser', async () => {
      recorder.browser = { close: vi.fn().mockResolvedValue(undefined) };
      await recorder.cleanup();

      expect(recorder.browser.close).toHaveBeenCalledTimes(1);
    });

    it('should swallow a close failure and work without a browser', async () => {
      recorder.browser = { close: vi.fn().mockRejectedValue(new Error('already closed')) };
      await expect(recorder.cleanup()).resolves.toBeUndefined();

      recorder.browser = null;
      await expect(recorder.cleanup()).resolves.toBeUndefined();
    });
  });

  describe('elapsed time', () => {
    it('should measure from the recording start', () => {
      recorder.recordingStartTime = Date.now() - 1500;

      expect(recorder.getElapsedTime()).toBeGreaterThanOrEqual(1500);
      expect(recorder.getElapsedTime()).toBeLessThan(2500);
    });
  });
});
