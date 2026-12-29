import { bn, en } from '../i18n/catalogue.js';
import type { ReadyWords } from './ready-sets.js';

type Wording = Record<string, string>;
const BN: Wording = bn.forms.builder.ready.wording;
const EN: Wording = en.forms.builder.ready.wording;

/**
 * The fixed questions' starting wording from the whole catalogue, for the server, the seed and
 * the tests; the builder reads the same keys through its own messages.
 */
export const catalogueReadyWords: ReadyWords = (name) => ({
  bn: BN[`${name}_bn`] ?? name,
  en: EN[`${name}_en`] ?? name,
});
