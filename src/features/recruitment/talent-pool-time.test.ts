import { describe, it, expect } from 'vitest';
import {
  classifyCandidateSource,
  classifyCandidateTimeBucket,
  getKampalaBoundaries,
  getTimeRangeBounds,
} from './talent-pool-time';

describe('getKampalaBoundaries', () => {
  it('computes Monday-start week and 1st-of-month boundaries in Africa/Kampala (UTC+3)', () => {
    // Thursday, 3 Dec 2026 at 09:00 EAT (06:00 UTC)
    const now = new Date('2026-12-03T06:00:00.000Z');
    const b = getKampalaBoundaries(now);

    // Monday 30 Nov 2026 00:00 EAT === Sunday 29 Nov 2026 21:00 UTC
    expect(b.startOfThisWeek.toISOString()).toBe('2026-11-29T21:00:00.000Z');
    // Monday 23 Nov 2026 00:00 EAT === Sunday 22 Nov 2026 21:00 UTC
    expect(b.startOfLastWeek.toISOString()).toBe('2026-11-22T21:00:00.000Z');
    // Tuesday 1 Dec 2026 00:00 EAT === Monday 30 Nov 2026 21:00 UTC
    expect(b.startOfThisMonth.toISOString()).toBe('2026-11-30T21:00:00.000Z');
  });

  it('handles Monday 01:00 EAT cleanly vs Sunday 23:30 EAT (UTC crossing)', () => {
    // Sunday 29 Nov 2026 22:00 UTC === Monday 30 Nov 2026 01:00 EAT
    const now = new Date('2026-11-29T22:00:00.000Z');
    const b = getKampalaBoundaries(now);
    expect(b.startOfThisWeek.toISOString()).toBe('2026-11-29T21:00:00.000Z');
  });
});

describe('getTimeRangeBounds', () => {
  const now = new Date('2026-12-16T10:00:00.000Z');

  it('returns open bounds for all', () => {
    expect(getTimeRangeBounds('all', now)).toEqual({});
  });

  it('returns bounded ranges for this_week, last_week, this_month, and older', () => {
    expect(getTimeRangeBounds('this_week', now)).toEqual({
      createdAfter: '2026-12-13T21:00:00.000Z',
    });
    expect(getTimeRangeBounds('last_week', now)).toEqual({
      createdAfter: '2026-12-06T21:00:00.000Z',
      createdBefore: '2026-12-13T21:00:00.000Z',
    });
    expect(getTimeRangeBounds('this_month', now)).toEqual({
      createdAfter: '2026-11-30T21:00:00.000Z',
    });
    expect(getTimeRangeBounds('older', now)).toEqual({
      createdBefore: '2026-11-30T21:00:00.000Z',
    });
  });
});

describe('classifyCandidateTimeBucket', () => {
  // Wednesday, 16 Dec 2026 13:00 EAT (10:00 UTC)
  const now = new Date('2026-12-16T10:00:00.000Z');

  it('groups timestamps into this_week, last_week, earlier_this_month, and older', () => {
    expect(classifyCandidateTimeBucket('2026-12-15T12:00:00.000Z', now)).toBe('this_week');
    expect(classifyCandidateTimeBucket('2026-12-10T12:00:00.000Z', now)).toBe('last_week');
    expect(classifyCandidateTimeBucket('2026-12-02T12:00:00.000Z', now)).toBe('earlier_this_month');
    expect(classifyCandidateTimeBucket('2026-08-09T13:36:13.000Z', now)).toBe('older');
    expect(classifyCandidateTimeBucket('invalid-date', now)).toBe('older');
  });
});

describe('classifyCandidateSource', () => {
  it('labels website, email, legacy CV import, and manual candidates', () => {
    expect(classifyCandidateSource('Website (candidate)')).toEqual({
      label: 'Website',
      kind: 'website',
    });
    expect(classifyCandidateSource('email')).toEqual({ label: 'Email', kind: 'email' });
    expect(classifyCandidateSource('CV import (Aug 2026)')).toEqual({
      label: 'Legacy import',
      kind: 'legacy',
    });
    expect(classifyCandidateSource('manual')).toEqual({ label: 'Manual', kind: 'manual' });
    expect(classifyCandidateSource(null)).toEqual({ label: 'Manual', kind: 'manual' });
  });
});
