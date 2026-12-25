import type { ClientEngineAPI, MenuPage, VoiceMicrophone } from '../../../shared/GameInterfaces.ts';

import { voiceStatus } from '../../../shared/Defs.ts';

/** The menu space is 320 units wide, a character 8. */
const ROW_HEIGHT = 8;
const START_Y = 32;
const VALUE_X = 220;
/** Between a label and its value, as `VerticalLayout` has it. */
const LABEL_GAP = 28;
const TEXT_X = 16;
const TEXT_CHARACTERS = 36;

const METER_LABEL = 'Your voice';

/** What Chromium calls the microphone it takes by itself. That is what an empty setting stands for already. */
const BROWSER_CHOICE_ID = 'default';

/**
 * The page with the settings of the voice chat, `voice`: volumes, voice activation with a meter to set it by, and the microphone.
 */
export default class VoiceMenu {
  static #microphones: readonly VoiceMicrophone[] = [];

  /**
   * Builds and registers the page.
   */
  static build(engineAPI: ClientEngineAPI): void {
    const { Menu } = engineAPI;
    const { Action, Slider, Toggle, MenuPage: MenuPageClass, VerticalLayout } = Menu;

    VoiceMenu.#microphones = [];

    Menu.RegisterPage('voice', new MenuPageClass({
      title: 'Voice chat',
      layout: new VerticalLayout({ startY: START_Y, spacing: 0, valueX: VALUE_X, cursorX: VALUE_X - 20 }),
      items: [
        new Action({ label: 'Next microphone', action: () => VoiceMenu.#takeNextMicrophone(engineAPI) }),
        new Toggle({ label: 'Hear yourself', cvar: 'cl_voip_test' }),
        new Slider({ label: 'Volume of others', cvar: 'cl_voip_play', step: 0.1 }),
        new Slider({ label: 'Game while talking', cvar: 'cl_voip_ducking', step: 0.1 }),
        new Slider({ label: 'Microphone volume', cvar: 'cl_voip_micamp', step: 0.5 }),
        new Toggle({ label: 'Talk without a key', cvar: 'cl_voip_send' }),
        // the meter is drawn right below, on the same scale
        new Slider({ label: 'from a volume of', cvar: 'cl_voip_vad_threshold', step: 5 }),
      ],
      onEnter: () => { void VoiceMenu.#findMicrophones(engineAPI); },
      onExit: () => {
        // nobody else hears the player during the test, it must not go on unnoticed
        if (engineAPI.GetCvar('cl_voip_test')?.value !== 0) {
          engineAPI.SetCvar('cl_voip_test', '0');
        }
      },
      onEscape: () => { Menu.Pop(); },
      customDraw: (page) => { VoiceMenu.#draw(engineAPI, page); },
    }));
  }

  static async #findMicrophones(engineAPI: ClientEngineAPI): Promise<void> {
    const microphones = await engineAPI.Voice.GetMicrophones();

    // before the player has allowed the microphone, browsers list it without an id
    VoiceMenu.#microphones = microphones.filter(({ id }) => id !== '' && id !== BROWSER_CHOICE_ID);
  }

  /**
   * Goes on to the next microphone, after the last one to the browser's choice.
   */
  static async #takeNextMicrophone(engineAPI: ClientEngineAPI): Promise<void> {
    if (!await engineAPI.Voice.OpenMicrophone()) {
      return;
    }

    await VoiceMenu.#findMicrophones(engineAPI);

    const ids = ['', ...VoiceMenu.#microphones.map(({ id }) => id)];
    const index = ids.indexOf(engineAPI.GetCvar('cl_voip_capturedevice')?.string ?? '');

    engineAPI.SetCvar('cl_voip_capturedevice', ids[(index + 1) % ids.length]);
  }

  static #draw(engineAPI: ClientEngineAPI, page: MenuPage): void {
    const { Menu, Voice } = engineAPI;
    let y = START_Y + page.items.length * ROW_HEIGHT;

    page.layout?.draw(page.items, page.cursor);

    Menu.Print(VALUE_X - LABEL_GAP - METER_LABEL.length * 8, y, METER_LABEL);
    Menu.DrawSlider(VALUE_X, y, Voice.inputLevel / 100);

    y += 2 * ROW_HEIGHT;

    for (const line of VoiceMenu.#describe(engineAPI)) {
      Menu.PrintWhite(TEXT_X, y, line);
      y += ROW_HEIGHT;
    }
  }

  /**
   * @returns The lines that say why the player cannot talk, or which microphone is taken.
   */
  static #describe(engineAPI: ClientEngineAPI): string[] {
    const { status, unavailableReason } = engineAPI.Voice;

    if (status === voiceStatus.unavailable) {
      return VoiceMenu.#wrap(`You cannot talk: ${unavailableReason}`);
    }

    const id = engineAPI.GetCvar('cl_voip_capturedevice')?.string ?? '';

    if (id === '') {
      return VoiceMenu.#wrap('Microphone: the browser\'s choice');
    }

    const name = VoiceMenu.#microphones.find((microphone) => microphone.id === id)?.name ?? '';

    return VoiceMenu.#wrap(`Microphone: ${name === '' ? 'the one you have chosen' : name}`);
  }

  static #wrap(text: string): string[] {
    const lines: string[] = [''];

    for (const word of text.split(' ')) {
      const line = lines[lines.length - 1];

      if (line === '') {
        lines[lines.length - 1] = word;
      } else if (line.length + 1 + word.length <= TEXT_CHARACTERS) {
        lines[lines.length - 1] = `${line} ${word}`;
      } else {
        lines.push(word);
      }
    }

    return lines;
  }
}
