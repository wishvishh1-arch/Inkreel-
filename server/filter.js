// Text hygiene for names, chat and custom words.
import {
  RegExpMatcher, TextCensor, englishDataset, englishRecommendedTransformers, asteriskCensorStrategy,
} from 'obscenity';

const matcher = new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });
const censorer = new TextCensor().setStrategy(asteriskCensorStrategy());

// Control, zero-width and bidi characters that can hide or reorder text.
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f­​-‏‪-‮⁠-⁯﻿]/g;

/** Strip invisible characters, collapse whitespace, trim and cap the length. */
export function tidy(s, max) {
  return String(s ?? '').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** True when the text contains a swear word or slur (including disguised spellings). */
export function hasBad(s) {
  return matcher.hasMatch(String(s ?? ''));
}

/** Replace swear words with asterisks. */
export function censor(s) {
  const m = matcher.getAllMatches(s);
  return m.length ? censorer.applyTo(s, m) : s;
}
