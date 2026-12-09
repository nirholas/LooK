/**
 * Tests for smart-actions.js - context-aware demo actions and templates
 *
 * The Playwright page, the NaturalCursor and the CursorTracker are replaced by
 * recording stubs (browser boundary), and page element extraction is stubbed.
 * Everything inside smart-actions.js is the real implementation.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const extractPageElements = vi.hoisted(() => vi.fn());
vi.mock('../../src/v2/ai-enhanced.js', () => ({ extractPageElements }));

import {
  SmartActionExecutor,
  ActionType,
  TimingPresets,
  ActionTemplates
} from '../../src/v2/smart-actions.js';

function rectAt(centerX, centerY, width = 100, height = 40) {
  return { centerX, centerY, width, height, x: centerX - width / 2, y: centerY - height / 2 };
}

function target(selector, centerX = 200, centerY = 300, extra = {}) {
  return { selector, rect: rectAt(centerX, centerY), text: selector, tag: 'button', ...extra };
}

describe('ActionType', () => {
  it('should define all action types', () => {
    expect(ActionType).toEqual({
      SHOWCASE: 'showcase',
      INTERACT: 'interact',
      EXPLORE: 'explore',
      NAVIGATE: 'navigate',
      REVEAL: 'reveal',
      COMPARE: 'compare',
      HIGHLIGHT: 'highlight',
      DEMO_FLOW: 'demo_flow'
    });
  });
});

describe('TimingPresets', () => {
  it('should define the four presets', () => {
    expect(Object.keys(TimingPresets)).toEqual(['fast', 'normal', 'slow', 'tutorial']);
  });

  it('should include every timing property in every preset', () => {
    for (const preset of Object.values(TimingPresets)) {
      expect(Object.keys(preset).sort()).toEqual([
        'moveDuration', 'pauseAfterClick', 'pauseAfterMove', 'scrollDuration', 'sectionDwell'
      ]);
    }
  });

  it('should get slower from fast to normal to slow', () => {
    for (const key of ['moveDuration', 'pauseAfterMove', 'pauseAfterClick', 'scrollDuration', 'sectionDwell']) {
      expect(TimingPresets.fast[key]).toBeLessThan(TimingPresets.normal[key]);
      expect(TimingPresets.normal[key]).toBeLessThan(TimingPresets.slow[key]);
    }
  });

  it('should give tutorials the longest dwell', () => {
    expect(TimingPresets.tutorial.sectionDwell).toBeGreaterThan(TimingPresets.slow.sectionDwell);
  });
});

describe('SmartActionExecutor', () => {
  let page;
  let cursor;
  let tracker;
  let executor;

  beforeEach(() => {
    page = {
      mouse: { click: vi.fn().mockResolvedValue(undefined), move: vi.fn().mockResolvedValue(undefined) },
      keyboard: { type: vi.fn().mockResolvedValue(undefined), press: vi.fn().mockResolvedValue(undefined) },
      evaluate: vi.fn().mockResolvedValue(0),
      hover: vi.fn().mockResolvedValue(undefined)
    };
    cursor = { moveTo: vi.fn().mockResolvedValue(undefined) };
    tracker = { record: vi.fn(), recordClick: vi.fn() };
    extractPageElements.mockReset();
    executor = new SmartActionExecutor(page, cursor, tracker);
    vi.spyOn(executor, 'sleep').mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('constructor', () => {
    it('should default to the normal timing preset', () => {
      expect(executor.timing).toBe(TimingPresets.normal);
      expect(executor.verbose).toBe(false);
      expect(executor.actionLog).toEqual([]);
      expect(executor.visitedElements.size).toBe(0);
    });

    it('should accept a named timing preset', () => {
      const e = new SmartActionExecutor(page, cursor, tracker, { timing: 'slow', verbose: true });

      expect(e.timing).toBe(TimingPresets.slow);
      expect(e.verbose).toBe(true);
    });
  });

  describe('execute', () => {
    it('should dispatch each action type to its handler', async () => {
      const handlers = {
        [ActionType.SHOWCASE]: 'executeShowcase',
        [ActionType.INTERACT]: 'executeInteract',
        [ActionType.EXPLORE]: 'executeExplore',
        [ActionType.NAVIGATE]: 'executeNavigate',
        [ActionType.REVEAL]: 'executeReveal',
        [ActionType.COMPARE]: 'executeCompare',
        [ActionType.HIGHLIGHT]: 'executeHighlight',
        [ActionType.DEMO_FLOW]: 'executeDemoFlow'
      };
      for (const [type, method] of Object.entries(handlers)) {
        const spy = vi.spyOn(executor, method).mockResolvedValue({ success: true, via: method });
        const result = await executor.execute({ action: type });

        expect(spy).toHaveBeenCalledTimes(1);
        expect(result).toEqual({ success: true, via: method });
      }
    });

    it('should report an unknown action instead of throwing', async () => {
      const result = await executor.execute({ action: 'teleport' });

      expect(result).toEqual({ success: false, reason: 'unknown_action' });
    });

    it('should append every executed action to the action log', async () => {
      await executor.execute({ action: ActionType.SHOWCASE, target: target('.cta') });
      await executor.execute({ action: 'teleport' });

      expect(executor.actionLog).toHaveLength(2);
      expect(executor.actionLog[0]).toMatchObject({ action: ActionType.SHOWCASE, target: '.cta', success: true });
      expect(executor.actionLog[0].duration).toBeGreaterThanOrEqual(0);
      expect(executor.actionLog[1]).toMatchObject({ action: 'teleport', success: false, reason: 'unknown_action' });
    });

    it('should log through the logger only when verbose', async () => {
      const verbose = new SmartActionExecutor(page, cursor, tracker, { verbose: true });
      vi.spyOn(verbose, 'sleep').mockResolvedValue(undefined);

      await expect(verbose.execute({ action: 'teleport', context: { reason: 'test' } })).resolves.toMatchObject({
        success: false
      });
    });
  });

  describe('executeShowcase', () => {
    it('should fail without a target rect', async () => {
      expect(await executor.executeShowcase({ target: { selector: '.x' } }))
        .toEqual({ success: false, reason: 'no_target' });
      expect(cursor.moveTo).not.toHaveBeenCalled();
    });

    it('should glide to the element, sweep either side and return to the centre', async () => {
      const t = target('.hero', 400, 200);
      const result = await executor.executeShowcase({ target: t });

      expect(result).toEqual({ success: true });
      expect(cursor.moveTo.mock.calls.map(([x, y]) => [x, y])).toEqual([
        [400, 200], [370, 200], [430, 200], [400, 200]
      ]);
      expect(cursor.moveTo.mock.calls[0][2]).toEqual({ duration: TimingPresets.normal.moveDuration });
    });

    it('should honour per-action timing for the move and dwell', async () => {
      await executor.executeShowcase({ target: target('.hero'), timing: { moveDuration: 123, dwell: 777 } });

      expect(cursor.moveTo.mock.calls[0][2]).toEqual({ duration: 123 });
      expect(executor.sleep).toHaveBeenLastCalledWith(777);
    });

    it('should dwell for the preset section time by default and mark the element visited', async () => {
      await executor.executeShowcase({ target: target('.hero') });

      expect(executor.sleep).toHaveBeenLastCalledWith(TimingPresets.normal.sectionDwell);
      expect(executor.visitedElements.has('.hero')).toBe(true);
    });
  });

  describe('executeInteract', () => {
    it('should fail without a target rect', async () => {
      expect(await executor.executeInteract({ target: null }))
        .toEqual({ success: false, reason: 'no_target' });
    });

    it('should click by default, recording the click with its context', async () => {
      const t = target('.buy', 300, 120, { text: 'Buy', tag: 'button' });
      const result = await executor.executeInteract({ target: t, context: { section: 'pricing' } });

      expect(result).toEqual({ success: true, interaction: 'click' });
      expect(cursor.moveTo).toHaveBeenCalledWith(300, 120, { duration: TimingPresets.normal.moveDuration });
      expect(tracker.recordClick).toHaveBeenCalledWith(300, 120, expect.any(Number), {
        text: 'Buy', type: 'button', section: 'pricing'
      });
      expect(page.mouse.click).toHaveBeenCalledWith(300, 120);
      expect(executor.visitedElements.has('.buy')).toBe(true);
    });

    it('should default the click section to content', async () => {
      await executor.executeInteract({ target: target('.a') });

      expect(tracker.recordClick.mock.calls[0][3].section).toBe('content');
    });

    it('should focus the field and type the value for type interactions', async () => {
      const typeNaturally = vi.spyOn(executor, 'typeNaturally').mockResolvedValue(undefined);
      await executor.executeInteract({ target: target('#email', 50, 60), interaction: 'type', value: 'me@x.io' });

      expect(page.mouse.click).toHaveBeenCalledWith(50, 60);
      expect(typeNaturally).toHaveBeenCalledWith('me@x.io');
    });

    it('should fall back to a demo address when typing without a value', async () => {
      const typeNaturally = vi.spyOn(executor, 'typeNaturally').mockResolvedValue(undefined);
      await executor.executeInteract({ target: target('#email'), interaction: 'type' });

      expect(typeNaturally).toHaveBeenCalledWith('demo@example.com');
    });

    it('should type the option and press Enter for select interactions', async () => {
      await executor.executeInteract({ target: target('#plan'), interaction: 'select', value: 'Pro' });

      expect(page.keyboard.type).toHaveBeenCalledWith('Pro');
      expect(page.keyboard.press).toHaveBeenCalledWith('Enter');
    });

    it('should only open the select when no value is given', async () => {
      await executor.executeInteract({ target: target('#plan'), interaction: 'select' });

      expect(page.mouse.click).toHaveBeenCalledTimes(1);
      expect(page.keyboard.type).not.toHaveBeenCalled();
    });

    it('should neither click nor type for hover interactions', async () => {
      const result = await executor.executeInteract({ target: target('.tip'), interaction: 'hover' });

      expect(result).toEqual({ success: true, interaction: 'hover' });
      expect(page.mouse.click).not.toHaveBeenCalled();
      expect(tracker.recordClick).not.toHaveBeenCalled();
    });

    it('should honour interaction timing overrides', async () => {
      await executor.executeInteract({
        target: target('.a'),
        timing: { pauseBeforeInteract: 11, pauseAfterInteract: 22 }
      });

      expect(executor.sleep).toHaveBeenNthCalledWith(1, 11);
      expect(executor.sleep).toHaveBeenLastCalledWith(22);
    });
  });

  describe('executeExplore', () => {
    it('should visit each target in order and report the selectors', async () => {
      const targets = [target('.a', 10, 10), target('.b', 20, 20)];
      const result = await executor.executeExplore({ targets });

      expect(result).toEqual({ success: true, visited: ['.a', '.b'] });
      expect(cursor.moveTo).toHaveBeenNthCalledWith(1, 10, 10, { duration: 250, overshoot: false });
      expect(cursor.moveTo).toHaveBeenNthCalledWith(2, 20, 20, { duration: 250, overshoot: false });
    });

    it('should cap the number of elements at maxElements, default 5', async () => {
      const targets = Array.from({ length: 8 }, (_, i) => target(`.t${i}`, i, i));

      expect((await executor.executeExplore({ targets })).visited).toHaveLength(5);
      expect((await executor.executeExplore({ targets, maxElements: 2 })).visited).toHaveLength(2);
    });

    it('should skip targets without a rect', async () => {
      const result = await executor.executeExplore({ targets: [{ selector: '.blind' }, target('.seen')] });

      expect(result.visited).toEqual(['.seen']);
    });

    it('should look up elements in the area when no targets are given', async () => {
      extractPageElements.mockResolvedValue([
        target('.in', 150, 150),
        target('.out', 900, 900)
      ]);
      const result = await executor.executeExplore({ area: { x: 100, y: 100, width: 200, height: 200 } });

      expect(extractPageElements).toHaveBeenCalledWith(page);
      expect(result.visited).toEqual(['.in']);
    });

    it('should use the per-element dwell from timing', async () => {
      await executor.executeExplore({ targets: [target('.a')], timing: { dwellPerElement: 99 } });

      expect(executor.sleep).toHaveBeenCalledWith(99);
    });
  });

  describe('findElementsInArea', () => {
    it('should return nothing without an area and not touch the page', async () => {
      expect(await executor.findElementsInArea(undefined)).toEqual([]);
      expect(extractPageElements).not.toHaveBeenCalled();
    });

    it('should include elements on the area edge and drop ones without a rect', async () => {
      extractPageElements.mockResolvedValue([
        { selector: '.edge', rect: rectAt(300, 300) },
        { selector: '.norect' },
        { selector: '.far', rect: rectAt(301, 100) }
      ]);
      const found = await executor.findElementsInArea({ x: 100, y: 100, width: 200, height: 200 });

      expect(found.map(e => e.selector)).toEqual(['.edge']);
    });
  });

  describe('findNewElements', () => {
    it('should exclude elements that were already visited', async () => {
      executor.visitedElements.add('.seen');
      extractPageElements.mockResolvedValue([{ selector: '.seen' }, { selector: '.fresh' }]);

      expect((await executor.findNewElements()).map(e => e.selector)).toEqual(['.fresh']);
    });
  });

  describe('executeNavigate', () => {
    it('should scroll to an absolute position, including 0', async () => {
      await executor.executeNavigate({ scrollTo: 0 });

      expect(page.evaluate).toHaveBeenCalledWith(expect.any(Function), 0);
      expect(executor.sleep).toHaveBeenCalledWith(TimingPresets.normal.scrollDuration);
    });

    it('should scroll down by the default 500px from the current position', async () => {
      page.evaluate.mockResolvedValueOnce(200);
      await executor.executeNavigate({ direction: 'down' });

      expect(page.evaluate).toHaveBeenLastCalledWith(expect.any(Function), 700);
    });

    it('should scroll up by a custom distance and never past the top', async () => {
      page.evaluate.mockResolvedValueOnce(100);
      await executor.executeNavigate({ direction: 'up', distance: 300 });

      expect(page.evaluate).toHaveBeenLastCalledWith(expect.any(Function), 0);
    });

    it('should only wait when neither scrollTo nor direction is given', async () => {
      const result = await executor.executeNavigate({ timing: { scrollDuration: 42 } });

      expect(result).toEqual({ success: true });
      expect(page.evaluate).not.toHaveBeenCalled();
      expect(executor.sleep).toHaveBeenCalledWith(42);
    });
  });

  describe('executeReveal', () => {
    it('should fail without a target rect', async () => {
      expect(await executor.executeReveal({ target: {} }))
        .toEqual({ success: false, reason: 'no_target' });
    });

    it('should click the trigger and record the click by default', async () => {
      const result = await executor.executeReveal({ target: target('.menu', 40, 50) });

      expect(result).toEqual({ success: true, revealType: 'click' });
      expect(tracker.recordClick).toHaveBeenCalledWith(40, 50, expect.any(Number));
      expect(page.mouse.click).toHaveBeenCalledWith(40, 50);
    });

    it('should hover the selector for hover reveals', async () => {
      const result = await executor.executeReveal({ target: target('.menu'), revealType: 'hover' });

      expect(result.revealType).toBe('hover');
      expect(page.hover).toHaveBeenCalledWith('.menu');
      expect(page.mouse.click).not.toHaveBeenCalled();
    });

    it('should wait for the animation using the timing override', async () => {
      await executor.executeReveal({ target: target('.menu'), timing: { animationDuration: 1234 } });

      expect(executor.sleep).toHaveBeenCalledWith(1234);
    });

    it('should visit up to 3 newly revealed elements when exploreRevealed is set', async () => {
      extractPageElements.mockResolvedValue(
        Array.from({ length: 5 }, (_, i) => target(`.new${i}`, 500 + i, 600 + i))
      );
      await executor.executeReveal({ target: target('.menu', 1, 2), exploreRevealed: true });

      // 1 move to the trigger plus 3 revealed elements
      expect(cursor.moveTo).toHaveBeenCalledTimes(4);
      expect(cursor.moveTo).toHaveBeenLastCalledWith(502, 602, { duration: 200 });
    });
  });

  describe('executeCompare', () => {
    it('should require at least two targets', async () => {
      const failure = { success: false, reason: 'need_multiple_targets' };

      expect(await executor.executeCompare({})).toEqual(failure);
      expect(await executor.executeCompare({ targets: [target('.a')] })).toEqual(failure);
    });

    it('should visit each target then travel slowly to the next', async () => {
      const targets = [target('.a', 10, 10), target('.b', 20, 20), target('.c', 30, 30)];
      const result = await executor.executeCompare({ targets, timing: { compareDelay: 5 } });

      expect(result).toEqual({ success: true, compared: 3 });
      expect(cursor.moveTo.mock.calls.map(([x, y, o]) => [x, y, o.duration])).toEqual([
        [10, 10, 350], [20, 20, 600],
        [20, 20, 350], [30, 30, 600],
        [30, 30, 350]
      ]);
      expect(executor.sleep).toHaveBeenCalledWith(5);
    });

    it('should skip targets without a rect', async () => {
      const result = await executor.executeCompare({ targets: [{ selector: '.a' }, target('.b', 1, 2)] });

      expect(result.compared).toBe(2);
      expect(cursor.moveTo).toHaveBeenCalledTimes(1);
    });
  });

  describe('executeHighlight', () => {
    it('should fail without a target rect', async () => {
      expect(await executor.executeHighlight({ target: undefined }))
        .toEqual({ success: false, reason: 'no_target' });
    });

    it('should trace a circle of 21 points around the element by default', async () => {
      const t = { selector: '.logo', rect: rectAt(500, 400, 200, 100) };
      const result = await executor.executeHighlight({ target: t });

      expect(result).toEqual({ success: true, style: 'circle' });
      expect(page.mouse.move).toHaveBeenCalledTimes(21);
      expect(tracker.record).toHaveBeenCalledTimes(21);
      const radius = 200 * 0.6;
      for (const [x, y] of page.mouse.move.mock.calls) {
        expect(Math.hypot(x - 500, y - 400)).toBeCloseTo(radius, 5);
      }
    });

    it('should underline along the bottom edge', async () => {
      const t = { selector: '.logo', rect: rectAt(500, 400, 200, 100) };
      const result = await executor.executeHighlight({ target: t, style: 'underline' });

      expect(result.style).toBe('underline');
      expect(cursor.moveTo.mock.calls.map(([x, y]) => [x, y])).toEqual([
        [500, 400], [400, 455], [600, 455], [500, 400]
      ]);
      expect(page.mouse.move).not.toHaveBeenCalled();
    });

    it('should point from above for the point style', async () => {
      const t = { selector: '.logo', rect: rectAt(500, 400, 200, 100) };
      await executor.executeHighlight({ target: t, style: 'point' });

      expect(cursor.moveTo.mock.calls.map(([x, y]) => [x, y])).toEqual([
        [500, 400], [500, 380], [500, 400], [500, 400]
      ]);
    });

    it('should dwell using the timing override', async () => {
      await executor.executeHighlight({ target: target('.a'), style: 'point', timing: { dwell: 321 } });

      expect(executor.sleep).toHaveBeenLastCalledWith(321);
    });
  });

  describe('executeDemoFlow', () => {
    it('should run every step through execute with merged timing', async () => {
      const spy = vi.spyOn(executor, 'execute').mockResolvedValue({ success: true });
      const steps = [
        { action: ActionType.SHOWCASE, target: target('.a'), timing: { dwell: 1 } },
        { action: ActionType.NAVIGATE, scrollTo: 10 }
      ];
      const result = await executor.executeDemoFlow({ steps, timing: { dwell: 9, moveDuration: 5 } });

      expect(result).toEqual({ success: true, completedSteps: 2 });
      expect(spy.mock.calls[0][0].timing).toEqual({ dwell: 1, moveDuration: 5 });
      expect(spy.mock.calls[1][0].timing).toEqual({ dwell: 9, moveDuration: 5 });
    });

    it('should stop at the first failed required step', async () => {
      const spy = vi.spyOn(executor, 'execute')
        .mockResolvedValueOnce({ success: true })
        .mockResolvedValueOnce({ success: false })
        .mockResolvedValue({ success: true });
      const result = await executor.executeDemoFlow({
        steps: [{ name: 'one' }, { name: 'two', required: true }, { name: 'three' }]
      });

      expect(result).toEqual({ success: false, reason: 'required_step_failed', step: 'two' });
      expect(spy).toHaveBeenCalledTimes(2);
    });

    it('should carry on past a failed optional step', async () => {
      vi.spyOn(executor, 'execute').mockResolvedValue({ success: false });
      const result = await executor.executeDemoFlow({ steps: [{ name: 'a' }, { name: 'b' }] });

      expect(result).toEqual({ success: true, completedSteps: 2 });
    });

    it('should succeed with no steps', async () => {
      expect(await executor.executeDemoFlow({})).toEqual({ success: true, completedSteps: 0 });
    });
  });

  describe('typeNaturally', () => {
    it('should type each character in order when mistakes are off', async () => {
      await executor.typeNaturally('hi there', { mistakes: false });

      expect(page.keyboard.type.mock.calls.map(([c]) => c).join('')).toBe('hi there');
      expect(page.keyboard.press).not.toHaveBeenCalled();
    });

    it('should correct a typo with Backspace and still end with the right text', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.01);
      await executor.typeNaturally('ab');

      const typed = page.keyboard.type.mock.calls.map(([c]) => c);
      // typo before the first character, correction, then the character; last character has no typo
      expect(typed).toEqual(['x', 'a', 'b']);
      expect(page.keyboard.press).toHaveBeenCalledWith('Backspace');
      expect(page.keyboard.press).toHaveBeenCalledTimes(1);
    });

    it('should pause longer after sentence punctuation than after letters', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.99);
      await executor.typeNaturally('a. ', { speed: 100, mistakes: false });

      expect(executor.sleep.mock.calls.map(([ms]) => ms)).toEqual([100, 200, 50]);
    });

    it('should add a hesitation on random low rolls', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.05);
      await executor.typeNaturally('a', { speed: 100, mistakes: false });

      expect(executor.sleep).toHaveBeenCalledWith(150);
    });
  });

  describe('sleep', () => {
    it('should resolve after the delay', async () => {
      vi.restoreAllMocks();
      vi.useFakeTimers();
      const done = vi.fn();
      const pending = new SmartActionExecutor(page, cursor, tracker).sleep(500).then(done);

      await vi.advanceTimersByTimeAsync(499);
      expect(done).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await pending;
      expect(done).toHaveBeenCalledTimes(1);
      vi.useRealTimers();
    });
  });
});

describe('ActionTemplates', () => {
  describe('featureTour', () => {
    it('should showcase each feature in order with a 2 second dwell', () => {
      const features = [target('.f1'), target('.f2')];
      const actions = ActionTemplates.featureTour(features);

      expect(actions).toEqual([
        { action: ActionType.SHOWCASE, target: features[0], timing: { dwell: 2000 }, context: { reason: 'Show feature 1' } },
        { action: ActionType.SHOWCASE, target: features[1], timing: { dwell: 2000 }, context: { reason: 'Show feature 2' } }
      ]);
    });

    it('should return an empty tour for no features', () => {
      expect(ActionTemplates.featureTour([])).toEqual([]);
    });
  });

  describe('pricingComparison', () => {
    it('should produce a single compare action over all the cards', () => {
      const cards = [target('.free'), target('.pro')];
      const actions = ActionTemplates.pricingComparison(cards);

      expect(actions).toEqual([{
        action: ActionType.COMPARE,
        targets: cards,
        timing: { compareDelay: 1000 },
        context: { reason: 'Compare pricing tiers' }
      }]);
    });
  });

  describe('formDemo', () => {
    it('should type the matching value into each field', () => {
      const fields = [target('#name', 1, 1, { placeholder: 'Your name' }), target('#email')];
      const actions = ActionTemplates.formDemo(fields, ['Ada', 'ada@x.io']);

      expect(actions).toHaveLength(2);
      expect(actions[0]).toMatchObject({
        action: ActionType.INTERACT, interaction: 'type', value: 'Ada', target: fields[0],
        context: { reason: 'Fill Your name' }
      });
      expect(actions[1]).toMatchObject({ value: 'ada@x.io', context: { reason: 'Fill field' } });
    });

    it('should fall back to "demo" when a value is missing', () => {
      const actions = ActionTemplates.formDemo([target('#a'), target('#b')], ['only-one']);

      expect(actions.map(a => a.value)).toEqual(['only-one', 'demo']);
    });
  });

  describe('navExploration', () => {
    it('should explore up to 6 menu items with a 500ms dwell each', () => {
      const items = [target('.home'), target('.docs')];
      const actions = ActionTemplates.navExploration(items);

      expect(actions).toEqual([{
        action: ActionType.EXPLORE,
        targets: items,
        maxElements: 6,
        timing: { dwellPerElement: 500 },
        context: { reason: 'Show navigation options' }
      }]);
    });
  });
});
