/**
 * Weave's own language packages (docs/localization.md): one JSON file per
 * language, data only. English is the fallback: a name a language lacks shows
 * in English. The check (scripts/check-texts.ts) keeps code and packages in step.
 */
import type { Language, TextPackage } from '@weave/core';
import de from './weave.texts.de.json' with { type: 'json' };
import en from './weave.texts.en.json' with { type: 'json' };
import phoneDe from './weave.texts.phone.de.json' with { type: 'json' };
import phoneEn from './weave.texts.phone.en.json' with { type: 'json' };

export const PACKAGES: Readonly<Record<Language, TextPackage>> = { en, de };

/**
 * What reads differently on a phone with a node of its own (weave.texts.phone.<lang>.json): the texts that say "this
 * computer" where the reader holds a phone. Only names the language's package has, asked before it.
 */
export const PHONE_PACKAGES: Readonly<Record<Language, TextPackage>> = { en: phoneEn, de: phoneDe };

/** The packages to ask for a language, in order: its own, then English; on a phone, the phone's wording of each first. */
export function packagesFor(lang: Language, on?: 'phone'): TextPackage[] {
  const packages = lang === 'en' ? [en] : [PACKAGES[lang], en];
  return on === 'phone' ? packages.flatMap((pkg) => [PHONE_PACKAGES[pkg.lang as Language], pkg]) : packages;
}
