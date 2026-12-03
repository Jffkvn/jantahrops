export type TalentTimeRange = 'all' | 'this_week' | 'last_week' | 'this_month' | 'older';
export type TalentSourceFilter = 'all' | 'website' | 'direct' | 'legacy';
export type TalentTimeBucketKey = 'this_week' | 'last_week' | 'earlier_this_month' | 'older';

export const TIME_BUCKET_ORDER: readonly TalentTimeBucketKey[] = [
  'this_week',
  'last_week',
  'earlier_this_month',
  'older',
];

export const TIME_BUCKET_LABELS: Record<TalentTimeBucketKey, string> = {
  this_week: 'This week',
  last_week: 'Last week',
  earlier_this_month: 'Earlier this month',
  older: 'Older / Archive',
};

// East Africa Time (Africa/Kampala) is fixed UTC+3 with no daylight saving time.
const KAMPALA_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface KampalaBoundaries {
  startOfThisWeek: Date;
  startOfLastWeek: Date;
  startOfThisMonth: Date;
}

/**
 * Computes Monday-start week and 1st-of-month boundaries in Africa/Kampala
 * using pure UTC arithmetic so results are identical regardless of host TZ.
 */
export function getKampalaBoundaries(now = new Date()): KampalaBoundaries {
  const shifted = new Date(now.getTime() + KAMPALA_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth();
  const dayOfMonth = shifted.getUTCDate();
  const dayOfWeek = shifted.getUTCDay(); // 0 = Sun, 1 = Mon, ...

  const daysSinceMonday = (dayOfWeek + 6) % 7;
  const startOfThisWeekMs = Date.UTC(year, month, dayOfMonth - daysSinceMonday) - KAMPALA_OFFSET_MS;
  const startOfLastWeekMs = startOfThisWeekMs - 7 * DAY_MS;
  const startOfThisMonthMs = Date.UTC(year, month, 1) - KAMPALA_OFFSET_MS;

  return {
    startOfThisWeek: new Date(startOfThisWeekMs),
    startOfLastWeek: new Date(startOfLastWeekMs),
    startOfThisMonth: new Date(startOfThisMonthMs),
  };
}

export function getTimeRangeBounds(
  range: TalentTimeRange,
  now = new Date(),
): { createdAfter?: string; createdBefore?: string } {
  if (range === 'all') return {};
  const { startOfThisWeek, startOfLastWeek, startOfThisMonth } = getKampalaBoundaries(now);
  switch (range) {
    case 'this_week':
      return { createdAfter: startOfThisWeek.toISOString() };
    case 'last_week':
      return {
        createdAfter: startOfLastWeek.toISOString(),
        createdBefore: startOfThisWeek.toISOString(),
      };
    case 'this_month':
      return { createdAfter: startOfThisMonth.toISOString() };
    case 'older':
      return { createdBefore: startOfThisMonth.toISOString() };
  }
}

export function classifyCandidateTimeBucket(
  createdAt: string,
  now = new Date(),
): TalentTimeBucketKey {
  const ms = new Date(createdAt).getTime();
  if (Number.isNaN(ms)) return 'older';

  const { startOfThisWeek, startOfLastWeek, startOfThisMonth } = getKampalaBoundaries(now);
  if (ms >= startOfThisWeek.getTime()) return 'this_week';
  if (ms >= startOfLastWeek.getTime()) return 'last_week';
  if (ms >= startOfThisMonth.getTime()) return 'earlier_this_month';
  return 'older';
}

export function classifyCandidateSource(source: string | null): {
  label: string;
  kind: 'website' | 'email' | 'manual' | 'legacy';
} {
  const value = (source ?? '').trim();
  if (/website/i.test(value)) return { label: 'Website', kind: 'website' };
  if (/^cv import/i.test(value)) return { label: 'Legacy import', kind: 'legacy' };
  if (/^email$/i.test(value)) return { label: 'Email', kind: 'email' };
  return { label: 'Manual', kind: 'manual' };
}
