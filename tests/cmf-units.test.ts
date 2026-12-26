// Minifig HQ: newest first, cars not figures for the race cars, the totals and the years from the data.
import { describe, it, expect } from 'vitest';
import { compareSeries, countWords, totalWords, unitOf, yearRange } from '../src/lib/cmf-units';

describe('order of series', () => {
  it('newest year first', () => {
    const list = [{ year: 2019, setNumber: '71020' }, { year: 2024, setNumber: '71001' }];
    expect([...list].sort(compareSeries).map((s) => s.year)).toEqual([2024, 2019]);
  });
  it('inside a year, the higher set number first (not by name)', () => {
    const list = [{ year: 2024, setNumber: '71001' }, { year: 2024, setNumber: '71049' }, { year: 2024, setNumber: '71010' }];
    expect([...list].sort(compareSeries).map((s) => s.setNumber)).toEqual(['71049', '71010', '71001']);
  });
});

describe('cars and figures', () => {
  it('the race cars series (71049) holds cars', () => {
    expect(unitOf('71049')).toBe('cars');
    expect(countWords(12, unitOf('71049'))).toBe('12 cars');
  });
  it('any other series holds figures', () => {
    expect(unitOf('71031')).toBe('figures');
    expect(countWords(12, unitOf('71031'))).toBe('12 figures');
  });
  it('one of anything is singular', () => {
    expect(countWords(1, 'cars')).toBe('1 car');
    expect(countWords(1, 'figures')).toBe('1 figure');
  });
  it('the total says "figures and cars" only when there are cars', () => {
    expect(totalWords(400, 0)).toBe('400 figures');
    expect(totalWords(400, 12)).toBe('400 figures and 12 cars');
  });
});

describe('years in the head line come from the data', () => {
  it('first to last year of the series list', () => {
    expect(yearRange([{ year: 2026 }, { year: 2010 }, { year: 2018 }])).toBe('2010–2026');
  });
  it('a single year', () => {
    expect(yearRange([{ year: 2021 }])).toBe('2021');
  });
  it('no series, no years', () => {
    expect(yearRange([])).toBe('');
  });
  it('a series with no year (0) does not pull the range down', () => {
    expect(yearRange([{ year: 0 }, { year: 2015 }])).toBe('2015');
  });
});
