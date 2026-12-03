import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Calendar, Plus, Search, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/cn';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { formatDate, formatRelative, formatUGX } from '@/lib/format';
import { formatPhoneDisplay } from '@/lib/phone';
import {
  AVAILABILITY_LABELS,
  assignableVacancies,
  formatAssignableVacancyLabel,
} from './recruitment-meta';
import {
  useCandidatesList,
  useCreateApplication,
  useDistinctSkills,
  useVacanciesList,
} from './use-recruitment';
import {
  classifyCandidateSource,
  classifyCandidateTimeBucket,
  getTimeRangeBounds,
  TIME_BUCKET_LABELS,
  TIME_BUCKET_ORDER,
  type TalentSourceFilter,
  type TalentTimeBucketKey,
  type TalentTimeRange,
} from './talent-pool-time';
import { CreateCandidateSheet } from './create-candidate-sheet';
import { CandidateDetailSheet } from './candidate-detail-sheet';
import type { CandidateWithRelations, ListCandidatesParams } from './recruitment-api';

const PAGE_SIZE = 25;

const SOURCE_OPTIONS: readonly { value: TalentSourceFilter; label: string }[] = [
  { value: 'all', label: 'All candidates' },
  { value: 'website', label: 'Fresh from Website' },
  { value: 'direct', label: 'Email & Manual' },
  { value: 'legacy', label: 'Legacy CVs' },
];

const TIME_OPTIONS: readonly { value: TalentTimeRange; label: string }[] = [
  { value: 'all', label: 'All time' },
  { value: 'this_week', label: 'This week' },
  { value: 'last_week', label: 'Last week' },
  { value: 'this_month', label: 'This month' },
  { value: 'older', label: 'Older' },
];

const SOURCE_BADGE_TONE: Record<'website' | 'email' | 'manual' | 'legacy', string> = {
  website: 'bg-primary-soft text-primary font-semibold',
  email: 'bg-info-soft text-info-ink font-medium',
  manual: 'bg-surface-sunken text-ink-secondary font-medium',
  legacy: 'bg-surface-sunken text-ink-muted',
};

export function TalentPoolPage() {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [skills, setSkills] = useState<string[]>([]);
  const [availableOnly, setAvailableOnly] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<TalentSourceFilter>('all');
  const [timeRange, setTimeRange] = useState<TalentTimeRange>('all');
  const [page, setPage] = useState(0);
  const [vacancyId, setVacancyId] = useState<string>('');
  const [addTarget, setAddTarget] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [openCandidateId, setOpenCandidateId] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  // ⌘K deep-links here: ?candidate=<id> opens a candidate profile.
  useEffect(() => {
    const candidateParam = searchParams.get('candidate');
    if (candidateParam) {
      setOpenCandidateId(candidateParam);
      searchParams.delete('candidate');
      setSearchParams(searchParams, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);
  const { data: skillsData } = useDistinctSkills();
  const {
    data: vacanciesData,
    isLoading: vacanciesLoading,
    isError: vacanciesError,
  } = useVacanciesList({ status: 'all', pageSize: 100 });
  const createApplication = useCreateApplication();

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(0);
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  const candidatesParams: ListCandidatesParams = useMemo(() => {
    const timeBounds = getTimeRangeBounds(timeRange);
    return {
      search: debouncedSearch,
      skills,
      page,
      pageSize: PAGE_SIZE,
      ...(availableOnly ? { available: true } : {}),
      ...(sourceFilter !== 'all' ? { sourceFilter } : {}),
      ...(timeBounds.createdAfter ? { createdAfter: timeBounds.createdAfter } : {}),
      ...(timeBounds.createdBefore ? { createdBefore: timeBounds.createdBefore } : {}),
    };
  }, [debouncedSearch, skills, availableOnly, sourceFilter, timeRange, page]);
  const { data, isLoading } = useCandidatesList(candidatesParams);

  const candidates = useMemo(() => data?.rows ?? [], [data]);
  const total = data?.total ?? 0;
  const pageCount = Math.ceil(total / PAGE_SIZE);

  const groupedCandidates = useMemo(() => {
    const map: Record<TalentTimeBucketKey, CandidateWithRelations[]> = {
      this_week: [],
      last_week: [],
      earlier_this_month: [],
      older: [],
    };
    for (const c of candidates) {
      map[classifyCandidateTimeBucket(c.created_at)].push(c);
    }
    return TIME_BUCKET_ORDER.map((bucket) => ({
      bucket,
      label: TIME_BUCKET_LABELS[bucket],
      rows: map[bucket],
    })).filter((g) => g.rows.length > 0);
  }, [candidates]);

  const hasActiveFilters = Boolean(
    debouncedSearch ||
      skills.length > 0 ||
      availableOnly ||
      sourceFilter !== 'all' ||
      timeRange !== 'all',
  );
  const vacancies = useMemo(
    () => assignableVacancies(vacanciesData?.rows ?? []),
    [vacanciesData],
  );

  const skillOptions = useMemo(() => {
    const set = new Set(skills);
    const pooled = [...set, ...(skillsData ?? [])];
    return [...new Set(pooled)].slice(0, 60);
  }, [skills, skillsData]);

  const addToVacancy = async (candidateId: string) => {
    if (!vacancyId) return;
    try {
      const result = await createApplication.mutateAsync({ vacancyId, candidateId });
      if (result === null) toast.info('Already applied to this vacancy');
      else toast.success('Added to vacancy');
      setAddTarget(null);
    } catch {
      toast.error('Could not add candidate to vacancy');
    }
  };

  return (
    <div>
      <PageHeader
        actions={
          <Button onClick={() => setCreateOpen(true)} variant="primary">
            <UserPlus className="mr-1.5 h-4 w-4" />
            Add candidate
          </Button>
        }
        description="Search everyone we have on file, across past and active applications."
        title="Talent Pool"
      />

      {/* Source & Time Filter Bar */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
        <div
          aria-label="Filter by source"
          className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-surface p-1 shadow-card"
          role="group"
        >
          {SOURCE_OPTIONS.map((opt) => (
            <button
              className={cn(
                'rounded-lg px-3 py-1 text-xs font-medium transition-colors',
                sourceFilter === opt.value
                  ? 'bg-primary text-primary-ink'
                  : 'text-ink-secondary hover:bg-surface-sunken hover:text-ink',
              )}
              key={opt.value}
              onClick={() => {
                setSourceFilter(opt.value);
                setPage(0);
              }}
              type="button"
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div
          aria-label="Filter by submission time"
          className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-surface p-1 shadow-card"
          role="group"
        >
          <Calendar className="ml-2 mr-1 h-3.5 w-3.5 text-ink-muted" />
          {TIME_OPTIONS.map((opt) => (
            <button
              className={cn(
                'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                timeRange === opt.value
                  ? 'bg-surface-sunken font-semibold text-ink'
                  : 'text-ink-secondary hover:bg-surface-sunken/60 hover:text-ink',
              )}
              key={opt.value}
              onClick={() => {
                setTimeRange(opt.value);
                setPage(0);
              }}
              type="button"
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
          <Input
            className="pl-9"
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, headline, skills…"
            value={search}
          />
        </div>

        {/* Every filter resets to page 1 — landing on page 40 of a 2-page
            result set shows an empty list and reads as "no matches". */}
        <Select
          onValueChange={(v) => {
            setSkills(v === 'all' ? [] : [v]);
            setPage(0);
          }}
          value={skills[0] ?? 'all'}
        >
          <SelectTrigger className="w-[180px]">
            <SelectValue placeholder="All skills" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All skills</SelectItem>
            {skillOptions.map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="flex items-center gap-2 rounded-control border border-border px-3 py-1.5">
          <Switch
            checked={availableOnly}
            onCheckedChange={(v) => {
              setAvailableOnly(v);
              setPage(0);
            }}
          />
          <span className="text-sm text-ink-secondary">Available</span>
        </div>

        <Select onValueChange={setVacancyId} value={vacancyId}>
          <SelectTrigger aria-label="Add to vacancy" className="w-[200px]">
            <SelectValue placeholder="Add to vacancy…" />
          </SelectTrigger>
          <SelectContent>
            {vacanciesLoading ? (
              <div className="px-2 py-3 text-center text-xs text-ink-muted">Loading vacancies…</div>
            ) : vacanciesError ? (
              <div className="px-2 py-3 text-center text-xs text-danger">
                Could not load vacancies.
              </div>
            ) : vacancies.length === 0 ? (
              <div className="px-2 py-3 text-center text-xs text-ink-muted">
                No vacancies available.
              </div>
            ) : (
              vacancies.map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  {formatAssignableVacancyLabel(v)}
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>
      </div>

      {/* Scale and position: with ~2,000 candidates you need to know how many
          matched and where in the pool you are. */}
      {!isLoading && total > 0 && (
        <p className="mb-3 text-xs text-ink-muted">
          <span className="num font-medium text-ink-secondary">{total.toLocaleString()}</span>{' '}
          {total === 1 ? 'candidate' : 'candidates'}
          {hasActiveFilters ? ' matching' : ' in the pool'}
          {pageCount > 1 && (
            <>
              {' · page '}
              <span className="num">{page + 1}</span> of{' '}
              <span className="num">{pageCount.toLocaleString()}</span>
            </>
          )}
        </p>
      )}

      {isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-16 w-full rounded-card" />
          <Skeleton className="h-16 w-full rounded-card" />
          <Skeleton className="h-16 w-full rounded-card" />
        </div>
      ) : candidates.length === 0 ? (
        <div className="rounded-card border border-border bg-surface p-12 text-center text-sm text-ink-secondary shadow-card">
          {hasActiveFilters
            ? 'No candidates match your filters.'
            : 'No candidates yet. Add one to start building your talent pool.'}
        </div>
      ) : (
        <>
          <div className="space-y-5">
            {groupedCandidates.map((group) => (
              <section key={group.bucket}>
                <div className="mb-2 flex items-center gap-2">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                    {group.label}
                  </h2>
                  <span className="num rounded-pill bg-surface-sunken px-2 py-0.5 text-[11px] font-semibold text-ink-secondary">
                    {group.rows.length}
                  </span>
                </div>
                <ul className="divide-y divide-border rounded-card border border-border bg-surface shadow-card">
                  {group.rows.map((candidate) => (
                    <CandidateRow
                      addTarget={addTarget}
                      candidate={candidate}
                      key={candidate.id}
                      onAdd={() => setAddTarget(candidate.id)}
                      onAddToVacancy={() => void addToVacancy(candidate.id)}
                      onCancel={() => setAddTarget(null)}
                      onOpen={() => setOpenCandidateId(candidate.id)}
                      vacancyId={vacancyId}
                    />
                  ))}
                </ul>
              </section>
            ))}
          </div>

          {pageCount > 1 && (
            <div className="mt-3 flex items-center justify-between text-sm text-ink-muted">
              <span className="num">
                {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} of{' '}
                {total.toLocaleString()}
              </span>
              <div className="flex gap-2">
                <Button
                  disabled={page === 0}
                  onClick={() => setPage((p) => p - 1)}
                  size="sm"
                  variant="secondary"
                >
                  Previous
                </Button>
                <Button
                  disabled={page >= pageCount - 1}
                  onClick={() => setPage((p) => p + 1)}
                  size="sm"
                  variant="secondary"
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      <CreateCandidateSheet onOpenChange={setCreateOpen} open={createOpen} />
      <CandidateDetailSheet
        candidateId={openCandidateId}
        onOpenChange={(o) => {
          if (!o) setOpenCandidateId(null);
        }}
        open={openCandidateId != null}
      />
    </div>
  );
}

function CandidateRow({
  candidate,
  vacancyId,
  addTarget,
  onAdd,
  onAddToVacancy,
  onCancel,
  onOpen,
}: {
  candidate: CandidateWithRelations;
  vacancyId: string;
  addTarget: string | null;
  onAdd: () => void;
  onAddToVacancy: () => void;
  onCancel: () => void;
  onOpen: () => void;
}) {
  const contact = candidate.contact;
  const name = contact?.full_name ?? 'Unnamed candidate';
  const skills = candidate.skills ?? [];
  const shown = skills.slice(0, 4);
  const extra = skills.length - shown.length;
  const sourceBadge = classifyCandidateSource(candidate.source);

  return (
    <li className="group px-5 py-4 transition-colors hover:bg-surface-sunken/35">
      <div className="flex items-center gap-3.5">
        {/* Avatar: the visual anchor that gives a long list rhythm. */}
        <span
          aria-hidden
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary"
        >
          {initials(name)}
        </span>

        <button className="min-w-0 flex-1 text-left" onClick={onOpen} type="button">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-[15.5px] font-semibold text-ink">{name}</p>
            <span
              className={cn(
                'rounded-pill px-2 py-0.5 text-[11px]',
                SOURCE_BADGE_TONE[sourceBadge.kind],
              )}
            >
              {sourceBadge.label}
            </span>
            {/* The 300-odd imports whose name could not be resolved. Visible so
                they can be fixed, quiet enough not to shout. */}
            {candidate.needs_review && (
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning"
                title={candidate.review_reason ?? 'Needs review'}
              />
            )}
          </div>

          {/* Role first — it is the most useful line for scanning. Skills are
              shown as chips below, never repeated here. */}
          <p className="mt-0.5 truncate text-sm text-ink-secondary">
            {candidate.headline ?? (skills.length > 0 ? `${skills.length} skills on file` : 'No profile yet')}
          </p>

          {skills.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {shown.map((s) => (
                <span
                  className="rounded-pill bg-surface-sunken px-2 py-0.5 text-xs text-ink-secondary"
                  key={s}
                >
                  {s}
                </span>
              ))}
              {extra > 0 && <span className="num text-xs text-ink-muted">+{extra}</span>}
            </div>
          )}

          {/* Contact details recede: micro-text, muted, one line. */}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 text-xs text-ink-muted">
            {contact?.email && <span className="truncate">{contact.email}</span>}
            {contact?.phone_e164 && <span className="num">{formatPhoneDisplay(contact.phone_e164)}</span>}
          </div>
        </button>

        {/* Right rail: submitted date first, then experience/availability facts. */}
        <div className="hidden shrink-0 flex-col items-end gap-0.5 text-xs sm:flex">
          <span className="font-medium text-ink">
            {formatDate(candidate.created_at)}{' '}
            <span className="font-normal text-ink-muted">
              · {formatRelative(candidate.created_at)}
            </span>
          </span>
          {candidate.years_experience != null && (
            <span className="num text-ink-secondary">{candidate.years_experience} yrs exp</span>
          )}
          {candidate.availability && (
            <span className="text-ink-muted">{AVAILABILITY_LABELS[candidate.availability]}</span>
          )}
          {candidate.salary_expectation_ugx != null && candidate.salary_expectation_ugx > 0 && (
            <span className="num text-ink-muted">
              {formatUGX(BigInt(candidate.salary_expectation_ugx))}
            </span>
          )}
        </div>

        {addTarget === candidate.id ? (
          <div className="flex items-center gap-2">
            {vacancyId ? (
              <>
                <Button onClick={() => onAddToVacancy()} size="sm" variant="primary">
                  <Plus className="mr-1 h-3.5 w-3.5" />
                  Confirm
                </Button>
                <Button onClick={onCancel} size="sm" variant="ghost">
                  Cancel
                </Button>
              </>
            ) : (
              <Button onClick={onCancel} size="sm" variant="ghost">
                Close
              </Button>
            )}
          </div>
        ) : (
          <Button
            className={
              vacancyId
                ? 'opacity-100 transition-opacity'
                : 'opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100'
            }
            disabled={!vacancyId}
            onClick={onAdd}
            size="sm"
            variant={vacancyId ? 'secondary' : 'ghost'}
            title={vacancyId ? undefined : 'Pick a vacancy first'}
          >
            <Plus className="mr-1 h-3.5 w-3.5" />
            Add
          </Button>
        )}
      </div>
    </li>
  );
}
/** Two-letter monogram for the avatar. Falls back to '?' for unresolved names. */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const a = parts[0]?.[0] ?? '';
  const b = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (a + b).toUpperCase() || '?';
}
