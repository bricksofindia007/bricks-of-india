import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { buyerRelevance, newRelevanceContext, SET_NUMBER_RE } = require('../buyer-relevance.js');

const keep = (title, ctx = newRelevanceContext(), published_at) => buyerRelevance({ title, published_at }, ctx).keep;

describe('buyerRelevance (a) corporate and careers', () => {
  it('rejects the careers-portal roles story', () => {
    expect(keep('BrickLink Copenhagen Moves: 15 New Roles Listed on LEGO Careers Portal')).toBe(false);
  });
  it('rejects a general manager appointment', () => {
    expect(keep('LEGO Italy Gets New General Manager as Marco Capone Departs')).toBe(false);
  });
  it('rejects a relocation and a headquarters story', () => {
    expect(keep('Bricklink to Relocate to Copenhagen in 2027')).toBe(false);
    expect(keep('LEGO Opens New Headquarters Office')).toBe(false);
  });
  it('rejects earnings, CEO and lawsuit titles', () => {
    expect(keep('LEGO CEO Speaks on Quarterly Earnings and Revenue')).toBe(false);
    expect(keep('LEGO Faces New Lawsuit Over Packaging')).toBe(false);
  });
  it('keeps a corporate title that names India', () => {
    expect(keep('LEGO Opens New Office in India')).toBe(true);
  });
  it('keeps product news that uses the word move as a verb', () => {
    expect(keep('LEGO Star Wars 75467 A New Hope Movie Poster: A 2027 Release Detailed')).toBe(true);
  });
});

describe('buyerRelevance (b) Advent cap', () => {
  it('keeps the first Advent article and rejects a second within 7 days', () => {
    const ctx = newRelevanceContext();
    expect(buyerRelevance({ title: 'LEGO Advent Calendar 2026 Day 1 reveal', published_at: '2026-12-01T09:00:00Z' }, ctx).keep).toBe(true);
    const second = buyerRelevance({ title: 'LEGO Advent Calendar 2026 Day 3 reveal', published_at: '2026-12-03T09:00:00Z' }, ctx);
    expect(second.keep).toBe(false);
    expect(second.reason).toMatch(/advent_repeat/);
  });
  it('keeps an Advent article 8 days after the first', () => {
    const ctx = newRelevanceContext();
    buyerRelevance({ title: 'LEGO Advent Calendar 2026 Day 1', published_at: '2026-12-01T09:00:00Z' }, ctx);
    expect(buyerRelevance({ title: 'LEGO Advent Calendar 2026 Day 9', published_at: '2026-12-09T09:00:00Z' }, ctx).keep).toBe(true);
  });
  it('does not let a rejected Advent article use up the slot', () => {
    const ctx = newRelevanceContext();
    // Rejected first as a fan build (no set, no instructions), so it must not count as the kept Advent.
    expect(buyerRelevance({ title: 'Fan MOC Advent Calendar Build', published_at: '2026-12-01T09:00:00Z' }, ctx).keep).toBe(false);
    expect(buyerRelevance({ title: 'LEGO Advent Calendar 2026 Day 2', published_at: '2026-12-02T09:00:00Z' }, ctx).keep).toBe(true);
  });
  it('does not treat "Adventure" as Advent', () => {
    const ctx = newRelevanceContext();
    buyerRelevance({ title: 'LEGO Advent Calendar Day 1', published_at: '2026-12-01T09:00:00Z' }, ctx);
    expect(keep('LEGO Adventure Sets Revealed for 2027', ctx, '2026-12-02T09:00:00Z')).toBe(true);
  });
});

describe('buyerRelevance (c) fan builds and contests', () => {
  it('rejects a fan MOC with no set number and no instructions', () => {
    expect(keep('LEGO Garden Layout Meets T-Gauge Trains: A Tiny MOC Adventure')).toBe(false);
  });
  it('rejects a contest result with no official set', () => {
    expect(keep('Fan Build Contest Winners Announced')).toBe(false);
  });
  it('keeps a fan build that names an official set', () => {
    expect(keep('Fan Build Turns LEGO 75367 Into a Diorama')).toBe(true);
  });
  it('keeps a fan build that names free official instructions', () => {
    expect(keep('LEGO Free Official Instructions for a Lighthouse MOC')).toBe(true);
  });
  it('keeps a fan build title that names India', () => {
    expect(keep('Fan Builds a Taj Mahal MOC in LEGO for India')).toBe(true);
  });
});

describe('buyerRelevance (d) keep list', () => {
  it('keeps a minifigure series reveal', () => {
    expect(keep("LEGO Collectable Minifigures Series 30 Revealed: Your Wallet's Dread or Delight?")).toBe(true);
  });
  it('keeps a sale, retirement and gift-with-purchase title', () => {
    expect(keep('LEGO Sale: 20% Off 75367 This Week')).toBe(true);
    expect(keep('LEGO Retires Icons Set 10281 Bonsai Tree')).toBe(true);
    expect(keep('Free Gift With Purchase Over Rs 5000 at LEGO India')).toBe(true);
  });
});

describe('SET_NUMBER_RE', () => {
  it('finds a set number but not a year', () => {
    expect(SET_NUMBER_RE.test('LEGO 75467 Poster')).toBe(true);
    expect(SET_NUMBER_RE.test('A 2027 Release')).toBe(false);
  });
});

describe('buyerRelevance: Advent limit across runs (recent rows in the database)', () => {
  it('rejects an Advent title when an Advent article from the last 7 days already exists', () => {
    const ctx = newRelevanceContext({ recentAdventFound: true });
    const r = buyerRelevance({ title: 'LEGO Advent Calendar 2026 Day 4', published_at: '2026-12-04T09:00:00Z' }, ctx);
    expect(r.keep).toBe(false);
    expect(r.reason).toMatch(/advent_repeat/);
  });
  it('keeps a non-Advent title when a recent Advent article exists', () => {
    const ctx = newRelevanceContext({ recentAdventFound: true });
    expect(buyerRelevance({ title: 'LEGO Star Wars 75467 Release Detailed', published_at: '2026-12-04T09:00:00Z' }, ctx).keep).toBe(true);
  });
  it('fails closed: rejects every Advent title when the recent-rows read failed (G14)', () => {
    const ctx = newRelevanceContext({ adventCheckFailed: true });
    const r = buyerRelevance({ title: 'LEGO Advent Calendar 2026 Day 1', published_at: '2026-12-01T09:00:00Z' }, ctx);
    expect(r.keep).toBe(false);
    expect(r.reason).toMatch(/advent_check_failed/);
    expect(buyerRelevance({ title: 'LEGO Star Wars 75467 Release Detailed' }, ctx).keep).toBe(true);
  });
});

describe('buyerRelevance: LEGO Ideas is not a fan build or contest', () => {
  it('keeps a LEGO Ideas winners title', () => {
    expect(keep('LEGO Ideas 21349 Winners Announced')).toBe(true);
  });
  it('keeps a LEGO Ideas fan-submitted set title', () => {
    expect(keep('Fan Idea Becomes LEGO Ideas Set Revealed')).toBe(true);
  });
  it('still rejects a fan contest that does not name LEGO Ideas', () => {
    expect(keep('Fan Build Contest Winners Announced')).toBe(false);
  });
});
