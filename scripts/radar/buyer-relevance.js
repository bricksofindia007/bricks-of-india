'use strict';

// Buyer relevance rules (D-2026-12-18-05). A title that fails a rule is rejected and kept in pending_drafts with a
// discard_reason, the same way the filler rule works. Everything else passes: reveals, releases, set numbers,
// prices, sales, retirements, gifts with purchase, minifigure series, and anything that names India.
//
// (a) Corporate and careers stories (jobs, careers, hiring, appointments, general managers, executives, CEOs,
//     earnings, revenue, offices, relocations, headquarters, lawsuits), unless the title also names India.
// (b) Advent articles: at most one in any 7 days. The first is kept; a later one within 7 days is rejected.
//     Only a kept Advent article uses up the slot. The limit holds across runs: an Advent article in news_articles
//     or pending_drafts from the last 7 days (read by the classifier) also blocks; if that read fails, every Advent
//     title is rejected (G14).
// (c) Fan builds, MOCs and contest results: rejected unless the title names an official set (a set number) or
//     free official instructions, or the title names India, or the title names "LEGO Ideas" (an official product line).

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const CORPORATE_RE = /\b(careers?|jobs?|hiring|hires?|appointments?|appoints?|general manager|executives?|ceos?|earnings|revenue|offices?|relocat(?:e|es|ed|ing|ion|ions)|headquarters?|lawsuits?)\b/i;
const INDIA_RE = /\bindia\b/i;
const ADVENT_RE = /\badvent\b/i;
const FAN_RE = /\b(mocs?|fan[- ]built|fan[- ]made|fan builds?|contests?|competitions?|giveaways?|winners?)\b/i;
// A set number is 4 to 6 digits and is not a year (1930 to 2029), so "2027" is never taken as a set.
const SET_NUMBER_RE = /(?<!\d)(?!(?:19[3-9]\d|20[0-2]\d)(?!\d))\d{4,6}(?!\d)/;
const LEGO_IDEAS_RE = /\blego ideas\b/i;
const OFFICIAL_INSTRUCTIONS_RE = /\bofficial\b[^.]*\binstructions?\b|\binstructions?\b[^.]*\bofficial\b|\bfree\b[^.]*\binstructions?\b/i;

/**
 * A new context for one classify run. A kept Advent article's time is recorded in adventKeptAt.
 * opts.recentAdventFound: an Advent article from the last 7 days already exists (news_articles or pending_drafts).
 * opts.adventCheckFailed: the read of those tables failed, so no Advent title is kept.
 */
function newRelevanceContext(opts = {}) {
  return {
    adventKeptAt: [],
    recentAdventFound: !!opts.recentAdventFound,
    adventCheckFailed: !!opts.adventCheckFailed,
  };
}

/**
 * Returns { keep: true } or { keep: false, reason }. `sig` has `title` and optional `published_at` (ISO string).
 * `ctx` is from newRelevanceContext(). Titles are judged in the order given.
 */
function buyerRelevance(sig, ctx) {
  const title = (sig && sig.title) || '';
  const parsed = Date.parse((sig && sig.published_at) || '');
  const t = Number.isNaN(parsed) ? Date.now() : parsed;
  const namesIndia = INDIA_RE.test(title);

  if (!namesIndia && CORPORATE_RE.test(title)) {
    return { keep: false, reason: 'corporate_or_careers: title is about jobs, careers, appointments, finances, offices or a company move, and does not name India' };
  }

  if (!namesIndia && !LEGO_IDEAS_RE.test(title) && FAN_RE.test(title)) {
    const official = SET_NUMBER_RE.test(title) || OFFICIAL_INSTRUCTIONS_RE.test(title);
    if (!official) {
      return { keep: false, reason: 'fan_build_or_contest: fan build, MOC or contest result that names no official set or free official instructions' };
    }
  }

  if (ADVENT_RE.test(title)) {
    if (ctx.adventCheckFailed) {
      return { keep: false, reason: 'advent_check_failed: could not read recent Advent articles (news_articles, pending_drafts); rejected, not kept (G14)' };
    }
    if (ctx.recentAdventFound || ctx.adventKeptAt.some((k) => Math.abs(t - k) < WEEK_MS)) {
      return { keep: false, reason: 'advent_repeat: an Advent article was already kept within 7 days' };
    }
    ctx.adventKeptAt.push(t);
  }

  return { keep: true };
}

module.exports = { buyerRelevance, newRelevanceContext, SET_NUMBER_RE, WEEK_MS, LEGO_IDEAS_RE, ADVENT_RE };
