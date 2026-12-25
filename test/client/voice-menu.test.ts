import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { voiceStatus } from '../../../../shared/Defs.ts';
import { asClientEngineAPI, captureRegisteredPages, createMockClientEngine, type MockClientEngine } from './fixtures.ts';

const { Action } = await import('../../../../engine/client/menu/MenuItem.ts');
const { default: VoiceMenu } = await import('../../client/VoiceMenu.ts');

const DEVICE = 'cl_voip_capturedevice';

/** @returns The page, built against a mock engine, and its action that goes to the next microphone. */
function buildPage(cvars: Record<string, string> = {}) {
  const engine = createMockClientEngine({}, { cvars });
  const pages = captureRegisteredPages(engine);

  VoiceMenu.build(asClientEngineAPI(engine));

  const page = pages.get('voice')!;
  const nextMicrophone = page.items.find((item) => item.label === 'Next microphone')!;
  assert.ok(nextMicrophone instanceof Action);

  return { engine, page, takeNext: async (): Promise<void> => { await nextMicrophone.action(); } };
}

/** @returns The lines below the settings. */
function drawText(engine: MockClientEngine, draw: () => void): string {
  const lines: string[] = [];

  engine.Menu.PrintWhite = (_x: number, _y: number, line: string): void => {
    assert.ok(line.length <= 36, line);
    lines.push(line);
  };
  draw();

  return lines.join(' ');
}

void describe('the voice chat page', () => {
  void test('goes through the microphones and back to the choice of the browser', async () => {
    const { engine, takeNext } = buildPage({ [DEVICE]: '' });
    engine.Voice.microphones = [{ id: 'default', name: 'Default - Desk' }, { id: 'desk', name: 'Desk' }, { id: 'headset', name: 'Headset' }];

    const chosen: string[] = [];

    for (let i = 0; i < 4; i++) {
      await takeNext();
      chosen.push(engine.GetCvar(DEVICE).string);
    }

    assert.deepEqual(chosen, ['desk', 'headset', '', 'desk']);
  });

  void test('leaves the browser\'s choice in place of a microphone that is gone', async () => {
    const { engine, takeNext } = buildPage({ [DEVICE]: 'unplugged' });
    engine.Voice.microphones = [{ id: 'desk', name: 'Desk' }];

    await takeNext();

    assert.equal(engine.GetCvar(DEVICE).string, '');
  });

  void test('changes nothing when the player does not allow the microphone', async () => {
    const { engine, takeNext } = buildPage({ [DEVICE]: 'desk' });
    engine.Voice.microphones = [{ id: '', name: '' }];
    engine.Voice.isAllowed = false;

    await takeNext();

    assert.equal(engine.GetCvar(DEVICE).string, 'desk');
  });

  void test('ends the test when the page is left, since nobody else hears the player during it', () => {
    const { engine, page } = buildPage({ cl_voip_test: '1' });

    page.onExit();

    assert.equal(engine.GetCvar('cl_voip_test').value, 0);
  });

  void test('says why the player cannot talk, or which microphone is taken', async () => {
    const { engine, page, takeNext } = buildPage({ [DEVICE]: '' });
    page.layout = null; // the widgets draw through the engine
    engine.Voice.microphones = [{ id: 'desk', name: 'Desk Microphone (0123:4567)' }];

    assert.equal(drawText(engine, () => { page.customDraw!(page); }), 'Microphone: the browser\'s choice');

    await takeNext();
    assert.equal(drawText(engine, () => { page.customDraw!(page); }), 'Microphone: Desk Microphone (0123:4567)');

    engine.Voice.status = voiceStatus.unavailable;
    engine.Voice.unavailableReason = 'the browser gives out the microphone on secure pages (https) only';
    assert.equal(drawText(engine, () => { page.customDraw!(page); }), 'You cannot talk: the browser gives out the microphone on secure pages (https) only');
  });
});
