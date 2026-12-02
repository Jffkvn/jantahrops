import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Check,
  ChevronDown,
  ChevronUp,
  FileText,
  ListChecks,
  Loader2,
  Mail,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useForm, type FieldErrors } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { useQuery } from '@tanstack/react-query';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusChip } from '@/components/status-chip';
import { Switch } from '@/components/ui/switch';
import { dateInputToISO, parseUGX, toDateInputValue } from '@/lib/format';
import { listOrganisations } from '@/features/finance/finance-api';
import type { VacancyWithRelations } from './recruitment-api';
import { useCreateVacancy, useUpdateVacancy, useVacancy } from './use-recruitment';
import {
  EMPLOYMENT_TYPE_LABELS,
  MAX_FORWARDING_EMAILS,
  VACANCY_CATEGORIES,
  VACANCY_STATUS_LABELS,
  VACANCY_STATUS_TONES,
  formatForwardingEmails,
  parseForwardingEmails,
  parseVacancyDescription,
  serializeVacancyDescription,
} from './recruitment-meta';
import type {
  EmploymentType,
  ScreeningQuestionRow,
  ScreeningQuestionType,
  VacancyStatus,
} from '@/types/database';

type EditorSection = 'basics' | 'description' | 'screening' | 'internal';

const SECTION_ORDER: EditorSection[] = ['basics', 'description', 'screening', 'internal'];

const STATUS_OPTIONS: { value: VacancyStatus; title: string; hint: string }[] = [
  {
    value: 'open',
    title: 'Open (Live on jantahr.com)',
    hint: 'Listed on the public job board and accepting website applications.',
  },
  {
    value: 'draft',
    title: 'Draft (Internal only)',
    hint: 'Saved in Ops only; hidden from the public website.',
  },
  {
    value: 'paused',
    title: 'Paused',
    hint: 'Temporarily hidden from the website while keeping existing applicants.',
  },
  {
    value: 'closed',
    title: 'Closed',
    hint: 'Position filled or closed on the website; still accessible in Ops.',
  },
];

const QUESTION_TYPE_LABELS: Record<ScreeningQuestionType, string> = {
  number: 'Numeric (e.g. Years)',
  text: 'Short text',
  boolean: 'Yes / No',
  select: 'Dropdown list',
};

const schema = z.object({
  title: z.string().min(1, 'A title is required.'),
  organisationId: z.string(),
  category: z.string(),
  clientLabel: z.string(),
  summary: z.string(),
  description: z.string(),
  responsibilities: z.string(),
  requirements: z.string(),
  recruiterContext: z.string(),
  forwardingEmails: z.string().superRefine((val, ctx) => {
    const { valid, invalid } = parseForwardingEmails(val);
    if (invalid.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Invalid email address${invalid.length > 1 ? 'es' : ''}: ${invalid.join(', ')}`,
      });
    } else if (valid.length > MAX_FORWARDING_EMAILS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Maximum ${MAX_FORWARDING_EMAILS} forwarding email addresses allowed.`,
      });
    }
  }),
  location: z.string(),
  employmentType: z.string(),
  salaryMin: z.string(),
  salaryMax: z.string(),
  closesDate: z.string(),
  status: z.enum(['draft', 'open', 'paused', 'closed']),
});

type FormValues = z.infer<typeof schema>;

function defaultValues(v?: VacancyWithRelations | null): FormValues {
  const parsedDesc = parseVacancyDescription(v?.description);
  return {
    title: v?.title ?? '',
    organisationId: v?.organisation_id ?? '',
    category: parsedDesc.category,
    clientLabel: parsedDesc.clientLabel,
    summary: v?.summary ?? '',
    description: parsedDesc.aboutRole,
    responsibilities: parsedDesc.responsibilities,
    requirements: v?.requirements ?? '',
    recruiterContext: v?.recruiter_context ?? '',
    forwardingEmails: formatForwardingEmails(v?.forwarding_emails),
    location: v?.location ?? '',
    employmentType: v?.employment_type ?? '',
    salaryMin: v?.salary_min_ugx != null ? v.salary_min_ugx.toString() : '',
    salaryMax: v?.salary_max_ugx != null ? v.salary_max_ugx.toString() : '',
    closesDate: toDateInputValue(v?.closes_at ?? null),
    status: v?.status ?? 'draft',
  };
}

/** Route entry point for creating or editing a vacancy in full-page workspace mode. */
export function VacancyEditorPage() {
  const { vacancyId } = useParams<{ vacancyId?: string }>();
  const navigate = useNavigate();
  const isEditing = Boolean(vacancyId);
  const { data: vacancy, isLoading } = useVacancy(vacancyId ?? '');

  if (isEditing && isLoading) {
    return (
      <div className="mx-auto max-w-6xl space-y-4 py-6">
        <Skeleton className="h-12 w-full rounded-card" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Skeleton className="h-64 rounded-card lg:col-span-3" />
          <Skeleton className="h-96 rounded-card lg:col-span-9" />
        </div>
      </div>
    );
  }

  if (isEditing && !vacancy) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 py-8">
        <p className="text-sm text-ink-secondary">Vacancy not found.</p>
        <Button onClick={() => void navigate('/recruitment')} type="button" variant="ghost">
          <ArrowLeft className="mr-1.5 h-4 w-4" />
          All vacancies
        </Button>
      </div>
    );
  }

  return (
    <VacancyEditorForm
      onCancel={() => void navigate(vacancy ? `/recruitment/${vacancy.id}` : '/recruitment')}
      onSaved={(savedId) => void navigate(`/recruitment/${savedId}`)}
      vacancy={vacancy ?? null}
    />
  );
}

/** Full-page tabbed Vacancy Editor shared by all signed-in team accounts. */
export function VacancyEditorForm({
  vacancy = null,
  onSaved,
  onCancel,
}: {
  vacancy?: VacancyWithRelations | null;
  onSaved?: ((vacancyId: string) => void) | undefined;
  onCancel?: (() => void) | undefined;
}) {
  const createVacancy = useCreateVacancy();
  const updateVacancy = useUpdateVacancy(vacancy?.id ?? '');

  const [activeSection, setActiveSection] = useState<EditorSection>('basics');
  const [serverError, setServerError] = useState<string | null>(null);
  const [questions, setQuestions] = useState<ScreeningQuestionRow[]>(
    vacancy?.screening_questions ?? [],
  );
  const [questionsDirty, setQuestionsDirty] = useState(false);

  // Add screening question state
  const [showAddQuestion, setShowAddQuestion] = useState(false);
  const [newQuestionText, setNewQuestionText] = useState('');
  const [newQuestionType, setNewQuestionType] = useState<ScreeningQuestionType>('number');
  const [newQuestionRequired, setNewQuestionRequired] = useState(true);
  const [newQuestionOptions, setNewQuestionOptions] = useState('');

  // Inline edit screening question state
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [editQuestionText, setEditQuestionText] = useState('');
  const [editQuestionType, setEditQuestionType] = useState<ScreeningQuestionType>('text');
  const [editQuestionRequired, setEditQuestionRequired] = useState(true);
  const [editQuestionOptions, setEditQuestionOptions] = useState('');

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaultValues(vacancy),
  });

  useEffect(() => {
    reset(defaultValues(vacancy));
    setQuestions(vacancy?.screening_questions ?? []);
    setQuestionsDirty(false);
    setServerError(null);
    setShowAddQuestion(false);
    setEditingQuestionId(null);
  }, [vacancy, reset]);

  const currentStatus = watch('status');
  const hasUnsavedChanges = isDirty || questionsDirty;

  const handleAddQuestion = () => {
    const prompt = newQuestionText.trim();
    if (!prompt) return;

    const newQ: ScreeningQuestionRow = {
      id: `sq_${Date.now()}`,
      question: prompt,
      type: newQuestionType,
      required: newQuestionRequired,
      ...(newQuestionType === 'select'
        ? {
            options: newQuestionOptions
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
          }
        : {}),
    };

    setQuestions((prev) => [...prev, newQ]);
    setQuestionsDirty(true);
    setNewQuestionText('');
    setNewQuestionOptions('');
    setShowAddQuestion(false);
  };

  const startEditQuestion = (q: ScreeningQuestionRow) => {
    setEditingQuestionId(q.id);
    setEditQuestionText(q.question);
    setEditQuestionType(q.type);
    setEditQuestionRequired(q.required);
    setEditQuestionOptions((q.options ?? []).join(', '));
  };

  const saveEditedQuestion = () => {
    const prompt = editQuestionText.trim();
    if (!editingQuestionId || !prompt) return;

    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== editingQuestionId) return q;
        return {
          id: q.id,
          question: prompt,
          type: editQuestionType,
          required: editQuestionRequired,
          ...(editQuestionType === 'select'
            ? {
                options: editQuestionOptions
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean),
              }
            : {}),
        };
      }),
    );
    setQuestionsDirty(true);
    setEditingQuestionId(null);
  };

  const moveQuestion = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= questions.length) return;
    setQuestions((prev) => {
      const next = [...prev];
      const currentItem = next[index];
      const targetItem = next[target];
      if (!currentItem || !targetItem) return prev;
      next[index] = targetItem;
      next[target] = currentItem;
      return next;
    });
    setQuestionsDirty(true);
  };

  const handleRemoveQuestion = (id: string) => {
    setQuestions((prev) => prev.filter((q) => q.id !== id));
    setQuestionsDirty(true);
    if (editingQuestionId === id) setEditingQuestionId(null);
  };

  const onInvalid = (fieldErrors: FieldErrors<FormValues>) => {
    if (fieldErrors.title) {
      setActiveSection('basics');
    } else if (fieldErrors.forwardingEmails) {
      setActiveSection('internal');
    }
  };

  const onSubmit = async (values: FormValues) => {
    setServerError(null);
    try {
      const combinedDescription = serializeVacancyDescription({
        category: values.category,
        clientLabel: values.clientLabel,
        aboutRole: values.description,
        responsibilities: values.responsibilities,
      });
      const { valid: parsedForwarding } = parseForwardingEmails(values.forwardingEmails);
      const salaryMinParsed = values.salaryMin ? parseUGX(values.salaryMin) : null;
      const salaryMaxParsed = values.salaryMax ? parseUGX(values.salaryMax) : null;

      const basePayload = {
        title: values.title,
        organisationId: values.organisationId || null,
        summary: values.summary || null,
        description: combinedDescription,
        requirements: values.requirements || null,
        recruiterContext: values.recruiterContext.trim() || null,
        forwardingEmails: parsedForwarding,
        location: values.location || null,
        employmentType: (values.employmentType as EmploymentType) || null,
        salaryMinUgx: salaryMinParsed != null ? Number(salaryMinParsed) : null,
        salaryMaxUgx: salaryMaxParsed != null ? Number(salaryMaxParsed) : null,
        closesAt: values.closesDate ? dateInputToISO(values.closesDate) : null,
        screeningQuestions: questions,
      };

      if (vacancy) {
        const nextIsPublic =
          values.status === 'open'
            ? true
            : values.status === 'draft'
              ? false
              : vacancy.is_public;
        await updateVacancy.mutateAsync({
          ...basePayload,
          status: values.status,
          isPublic: nextIsPublic,
          ...(values.status === 'open' && !vacancy.published_at
            ? { publishedAt: new Date().toISOString() }
            : {}),
        });
        toast.success('Vacancy updated');
        onSaved?.(vacancy.id);
      } else {
        const created = await createVacancy.mutateAsync({
          ...basePayload,
          status: values.status,
          isPublic: values.status === 'open',
        });
        toast.success('Vacancy created');
        onSaved?.(created.id);
      }
    } catch (e) {
      setServerError(
        e && typeof e === 'object' && 'code' in e && e.code === '23505'
          ? 'A vacancy with this name already exists.'
          : 'Could not save the vacancy. Please try again.',
      );
    }
  };

  const sectionItems: {
    id: EditorSection;
    label: string;
    subtitle: string;
    icon: typeof Briefcase;
    badge?: number;
    hasError?: boolean;
  }[] = [
    {
      id: 'basics',
      label: 'Role Basics',
      subtitle: 'Title, client, salary & status',
      icon: Briefcase,
      hasError: Boolean(errors.title),
    },
    {
      id: 'description',
      label: 'Job Description',
      subtitle: 'Summary, duties & requirements',
      icon: FileText,
    },
    {
      id: 'screening',
      label: 'Screening Questions',
      subtitle: 'Website applicant questions',
      icon: ListChecks,
      badge: questions.length,
    },
    {
      id: 'internal',
      label: 'AI & Forwarding',
      subtitle: 'Recruiter notes & CC emails',
      icon: Sparkles,
      hasError: Boolean(errors.forwardingEmails),
    },
  ];

  const currentIdx = SECTION_ORDER.indexOf(activeSection);
  const prevSection = currentIdx > 0 ? SECTION_ORDER[currentIdx - 1] : undefined;
  const nextSection =
    currentIdx >= 0 && currentIdx < SECTION_ORDER.length - 1
      ? SECTION_ORDER[currentIdx + 1]
      : undefined;

  return (
    <div className="mx-auto max-w-6xl pb-16">
      {/* Sticky Top Action Bar */}
      <div className="sticky top-0 z-20 -mx-4 mb-6 border-b border-border bg-bg/95 px-4 py-3 backdrop-blur-xs sm:-mx-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <Button onClick={onCancel} size="sm" type="button" variant="ghost">
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              {vacancy ? 'Back to vacancy' : 'All vacancies'}
            </Button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display truncate text-lg font-semibold text-ink sm:text-xl">
                  {vacancy ? `Edit vacancy · ${vacancy.title}` : 'New vacancy'}
                </h1>
                <StatusChip variant={VACANCY_STATUS_TONES[currentStatus]}>
                  {VACANCY_STATUS_LABELS[currentStatus]}
                </StatusChip>
                {hasUnsavedChanges && (
                  <span className="rounded-pill border border-warning/40 bg-warning-soft px-2 py-0.5 text-[11px] font-medium text-warning-ink">
                    Unsaved changes
                  </span>
                )}
              </div>
              <p className="text-xs text-ink-muted">
                The public job board mirrors public role details automatically through the vacancy slug.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button onClick={onCancel} type="button" variant="ghost">
              Cancel
            </Button>
            <Button
              disabled={isSubmitting || createVacancy.isPending || updateVacancy.isPending}
              form="vacancy-editor-form"
              type="submit"
              variant="primary"
            >
              {(isSubmitting || createVacancy.isPending || updateVacancy.isPending) && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              {vacancy ? 'Save changes' : 'Create vacancy'}
            </Button>
          </div>
        </div>
      </div>

      {serverError && (
        <div className="mb-5 rounded-card border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
          {serverError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Navigation */}
        <nav aria-label="Vacancy sections" className="lg:col-span-3 lg:sticky lg:top-24 lg:self-start">
          <div className="flex flex-wrap gap-2 lg:flex-col">
            {sectionItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;
              return (
                <button
                  aria-current={isActive ? 'step' : undefined}
                  className={cn(
                    'flex flex-1 items-center gap-3 rounded-card border px-3.5 py-2.5 text-left transition-colors lg:flex-none',
                    isActive
                      ? 'border-primary bg-primary-soft/50 text-ink'
                      : 'border-border bg-surface text-ink-secondary hover:bg-surface-sunken/50 hover:text-ink',
                  )}
                  key={item.id}
                  onClick={() => setActiveSection(item.id)}
                  type="button"
                >
                  <Icon
                    className={cn(
                      'h-4 w-4 shrink-0',
                      isActive ? 'text-primary' : 'text-ink-muted',
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-sm font-semibold">
                      <span className="truncate">{item.label}</span>
                      {item.hasError && (
                        <span
                          aria-label="Section has validation error"
                          className="h-2 w-2 shrink-0 rounded-full bg-danger"
                        />
                      )}
                    </span>
                    <span className="hidden truncate text-xs text-ink-muted lg:block">
                      {item.subtitle}
                    </span>
                  </span>
                  {item.badge !== undefined && (
                    <span className="rounded-pill bg-surface-sunken px-2 py-0.5 text-xs font-semibold tabular-nums text-ink-secondary">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>

        {/* Right Editor Workspace */}
        <div className="lg:col-span-9">
          <form
            className="rounded-card border border-border bg-surface p-6 shadow-xs"
            id="vacancy-editor-form"
            noValidate
            onSubmit={(e) => void handleSubmit(onSubmit, onInvalid)(e)}
          >
            {/* Section 1: Role Basics */}
            <div className={activeSection === 'basics' ? 'space-y-6' : 'hidden'}>
              <SectionHeading
                description="Core vacancy metadata, compensation range, and publication state."
                title="Role Basics"
              />

              <Field error={errors.title?.message} label="Title" required>
                <Input placeholder="Senior React Engineer" {...register('title')} />
              </Field>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Category / Department">
                  <Select
                    onValueChange={(v) => setValue('category', v, { shouldDirty: true })}
                    value={watch('category')}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select category" />
                    </SelectTrigger>
                    <SelectContent>
                      {VACANCY_CATEGORIES.map((cat) => (
                        <SelectItem key={cat} value={cat}>
                          {cat}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Public client / industry label">
                  <Input
                    placeholder="e.g. Telecom & Fibre-Network Client"
                    {...register('clientLabel')}
                  />
                </Field>
              </div>

              <OrganisationField
                initialOrganisation={vacancy?.organisation ?? null}
                onSelect={(id) =>
                  setValue('organisationId', id, { shouldValidate: true, shouldDirty: true })
                }
                value={watch('organisationId')}
              />

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Employment type">
                  <Select
                    onValueChange={(v) => setValue('employmentType', v, { shouldDirty: true })}
                    value={watch('employmentType')}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select type" />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(EMPLOYMENT_TYPE_LABELS) as EmploymentType[]).map((t) => (
                        <SelectItem key={t} value={t}>
                          {EMPLOYMENT_TYPE_LABELS[t]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Location">
                  <Input placeholder="Kampala, Uganda" {...register('location')} />
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Field label="Salary from (UGX)">
                  <Input inputMode="numeric" placeholder="2,000,000" {...register('salaryMin')} />
                </Field>
                <Field label="Salary to (UGX)">
                  <Input inputMode="numeric" placeholder="5,000,000" {...register('salaryMax')} />
                </Field>
                <Field label="Closing date">
                  <Input type="date" {...register('closesDate')} />
                </Field>
              </div>

              <div className="space-y-3 border-t border-border pt-5">
                <div>
                  <Label className="text-sm font-semibold text-ink">
                    Vacancy status &amp; public job board
                  </Label>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    Choose whether this role is live on jantahr.com, kept internal as a draft, paused, or closed.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {STATUS_OPTIONS.map((opt) => {
                    const selected = currentStatus === opt.value;
                    return (
                      <button
                        aria-pressed={selected}
                        className={cn(
                          'flex items-start gap-3 rounded-control border p-3.5 text-left transition-colors',
                          selected
                            ? 'border-primary bg-primary-soft/40'
                            : 'border-border bg-surface hover:bg-surface-sunken/40',
                        )}
                        key={opt.value}
                        onClick={() => setValue('status', opt.value, { shouldDirty: true })}
                        type="button"
                      >
                        <span
                          className={cn(
                            'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                            selected
                              ? 'border-primary bg-primary text-white'
                              : 'border-border-strong bg-surface',
                          )}
                        >
                          {selected && <Check className="h-3 w-3" />}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-ink">{opt.title}</span>
                          <span className="mt-0.5 block text-xs text-ink-secondary">{opt.hint}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Section 2: Job Description */}
            <div className={activeSection === 'description' ? 'space-y-6' : 'hidden'}>
              <SectionHeading
                description="Write clearly for candidates — generous space to review the entire job posting without cramped boxes."
                title="Job Description"
              />

              <Field label="Summary">
                <Textarea
                  className="min-h-0 resize-y"
                  placeholder="One or two sentences candidates see first."
                  rows={3}
                  {...register('summary')}
                />
              </Field>

              <Field label="About the role (Description)">
                <Textarea
                  className="min-h-0 resize-y"
                  placeholder="Role overview and purpose shown under 'About the Role'."
                  rows={7}
                  {...register('description')}
                />
              </Field>

              <Field label="What you'll do (Key responsibilities)">
                <Textarea
                  className="min-h-0 resize-y"
                  placeholder="One responsibility per line (shown under 'What You'll Do' on the job board)."
                  rows={9}
                  {...register('responsibilities')}
                />
              </Field>

              <Field label="What we need (Requirements)">
                <Textarea
                  className="min-h-0 resize-y"
                  placeholder="One requirement per line (shown under 'What We Need' on the job board)."
                  rows={8}
                  {...register('requirements')}
                />
              </Field>
            </div>

            {/* Section 3: Screening Questions */}
            <div className={activeSection === 'screening' ? 'space-y-5' : 'hidden'}>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-ink">
                    Screening Questions ({questions.length})
                  </h2>
                  <p className="mt-0.5 text-sm text-ink-secondary">
                    Custom role requirements candidates must answer when applying on jantahr.com.
                  </p>
                </div>
                {!showAddQuestion && (
                  <Button
                    onClick={() => {
                      setShowAddQuestion(true);
                      setEditingQuestionId(null);
                    }}
                    size="sm"
                    type="button"
                    variant="secondary"
                  >
                    <Plus className="mr-1.5 h-4 w-4" />
                    Add question
                  </Button>
                )}
              </div>

              {questions.length === 0 && !showAddQuestion && (
                <div className="rounded-control border border-dashed border-border bg-surface-sunken/30 p-8 text-center">
                  <p className="text-sm font-medium text-ink">No screening questions yet</p>
                  <p className="mt-1 text-xs text-ink-secondary">
                    Add location, experience years, or tool proficiency questions to help AI Sift rank applicants.
                  </p>
                </div>
              )}

              {questions.length > 0 && (
                <div className="space-y-3">
                  {questions.map((q, idx) => {
                    const isEditingThis = editingQuestionId === q.id;
                    return (
                      <div
                        className="rounded-control border border-border bg-surface-sunken/20 p-4"
                        key={q.id}
                      >
                        {isEditingThis ? (
                          <div className="space-y-3">
                            <div className="flex items-center justify-between">
                              <Label className="text-xs font-semibold text-ink">
                                Editing Q{idx + 1}
                              </Label>
                            </div>
                            <Input
                              aria-label={`Edit question ${idx + 1} text`}
                              onChange={(e) => setEditQuestionText(e.target.value)}
                              value={editQuestionText}
                            />
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <div>
                                <Label className="text-xs text-ink-muted">Answer type</Label>
                                <Select
                                  onValueChange={(v) =>
                                    setEditQuestionType(v as ScreeningQuestionType)
                                  }
                                  value={editQuestionType}
                                >
                                  <SelectTrigger className="mt-1">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {(
                                      Object.keys(QUESTION_TYPE_LABELS) as ScreeningQuestionType[]
                                    ).map((typeKey) => (
                                      <SelectItem key={typeKey} value={typeKey}>
                                        {QUESTION_TYPE_LABELS[typeKey]}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                              <div className="flex items-center justify-between rounded-control border border-border bg-surface px-3 py-2 sm:mt-5">
                                <span className="text-xs font-medium text-ink">Mandatory?</span>
                                <Switch
                                  aria-label={`Edit question ${idx + 1} required`}
                                  checked={editQuestionRequired}
                                  onCheckedChange={setEditQuestionRequired}
                                />
                              </div>
                            </div>

                            {editQuestionType === 'select' && (
                              <div>
                                <Label className="text-xs text-ink-muted">
                                  Options (comma-separated)
                                </Label>
                                <Input
                                  aria-label={`Edit question ${idx + 1} options`}
                                  className="mt-1"
                                  onChange={(e) => setEditQuestionOptions(e.target.value)}
                                  value={editQuestionOptions}
                                />
                              </div>
                            )}

                            <div className="flex justify-end gap-2 pt-1">
                              <Button
                                onClick={() => setEditingQuestionId(null)}
                                size="sm"
                                type="button"
                                variant="ghost"
                              >
                                Cancel
                              </Button>
                              <Button
                                disabled={!editQuestionText.trim()}
                                onClick={saveEditedQuestion}
                                size="sm"
                                type="button"
                                variant="primary"
                              >
                                Save question
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-start justify-between gap-4">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-baseline gap-2">
                                <span className="font-mono text-xs font-semibold text-primary">
                                  Q{idx + 1}
                                </span>
                                <p className="text-sm font-medium text-ink">{q.question}</p>
                              </div>
                              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-secondary">
                                <span className="rounded bg-surface px-2 py-0.5 font-medium uppercase tracking-wide border border-border">
                                  {q.type}
                                </span>
                                <span className="rounded bg-surface px-2 py-0.5 border border-border">
                                  {q.required ? 'Required' : 'Optional'}
                                </span>
                                {q.options && q.options.length > 0 && (
                                  <span className="text-ink-muted">
                                    Options: {q.options.join(' · ')}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                aria-label={`Move question ${idx + 1} up`}
                                className="rounded p-1.5 text-ink-muted transition-colors hover:bg-surface hover:text-ink disabled:opacity-35"
                                disabled={idx === 0}
                                onClick={() => moveQuestion(idx, -1)}
                                title="Move up"
                                type="button"
                              >
                                <ChevronUp className="h-4 w-4" />
                              </button>
                              <button
                                aria-label={`Move question ${idx + 1} down`}
                                className="rounded p-1.5 text-ink-muted transition-colors hover:bg-surface hover:text-ink disabled:opacity-35"
                                disabled={idx === questions.length - 1}
                                onClick={() => moveQuestion(idx, 1)}
                                title="Move down"
                                type="button"
                              >
                                <ChevronDown className="h-4 w-4" />
                              </button>
                              <button
                                aria-label={`Edit question ${idx + 1}`}
                                className="rounded p-1.5 text-ink-muted transition-colors hover:bg-surface hover:text-primary"
                                onClick={() => startEditQuestion(q)}
                                title="Edit question"
                                type="button"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                aria-label={`Remove question ${idx + 1}`}
                                className="rounded p-1.5 text-ink-muted transition-colors hover:bg-surface hover:text-danger"
                                onClick={() => handleRemoveQuestion(q.id)}
                                title="Remove question"
                                type="button"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {showAddQuestion && (
                <div className="space-y-3 rounded-control border border-primary/30 bg-surface-sunken/30 p-4">
                  <Label className="text-sm font-semibold text-ink">New screening question</Label>
                  <Input
                    onChange={(e) => setNewQuestionText(e.target.value)}
                    placeholder="e.g. How many years of commercial payroll experience do you have?"
                    value={newQuestionText}
                  />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <Label className="text-xs text-ink-muted">Answer type</Label>
                      <Select
                        onValueChange={(v) => setNewQuestionType(v as ScreeningQuestionType)}
                        value={newQuestionType}
                      >
                        <SelectTrigger className="mt-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {(Object.keys(QUESTION_TYPE_LABELS) as ScreeningQuestionType[]).map(
                            (typeKey) => (
                              <SelectItem key={typeKey} value={typeKey}>
                                {QUESTION_TYPE_LABELS[typeKey]}
                              </SelectItem>
                            ),
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex items-center justify-between rounded-control border border-border bg-surface px-3 py-2 sm:mt-5">
                      <span className="text-xs font-medium text-ink">Mandatory?</span>
                      <Switch
                        checked={newQuestionRequired}
                        onCheckedChange={setNewQuestionRequired}
                      />
                    </div>
                  </div>

                  {newQuestionType === 'select' && (
                    <div>
                      <Label className="text-xs text-ink-muted">Options (comma-separated)</Label>
                      <Input
                        className="mt-1"
                        onChange={(e) => setNewQuestionOptions(e.target.value)}
                        placeholder="e.g. QuickBooks, SAP, Tally, Sage"
                        value={newQuestionOptions}
                      />
                    </div>
                  )}

                  <div className="flex justify-end gap-2 pt-1">
                    <Button
                      onClick={() => {
                        setShowAddQuestion(false);
                        setNewQuestionText('');
                      }}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      Cancel
                    </Button>
                    <Button
                      disabled={!newQuestionText.trim()}
                      onClick={handleAddQuestion}
                      size="sm"
                      type="button"
                      variant="primary"
                    >
                      Add to vacancy
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* Section 4: AI & Client Forwarding */}
            <div className={activeSection === 'internal' ? 'space-y-6' : 'hidden'}>
              <SectionHeading
                description="Internal settings used for AI candidate scoring and automatic client delivery — never displayed on the website."
                title="AI & Client Forwarding"
              />

              <div className="space-y-2 rounded-control border border-border bg-surface-sunken/30 p-4">
                <Label className="text-sm font-semibold text-ink" htmlFor="vacancy-recruiter-context">
                  Recruiter Context / What Really Matters (Internal Only)
                </Label>
                <p className="text-xs leading-relaxed text-ink-secondary">
                  Optional. Tell the AI what matters beyond the public JD (e.g. preferred industries,
                  experience ceiling, dealbreakers). If left blank, the AI evaluates using Uganda/East
                  Africa industry standards for this role.
                </p>
                <Textarea
                  className="mt-2 min-h-0 resize-y bg-surface"
                  id="vacancy-recruiter-context"
                  placeholder="e.g. Prefer candidates from fast-paced FMCG, logistics, or telecom environments; hands-on URA EFRIS experience is a big plus."
                  rows={7}
                  {...register('recruiterContext')}
                />
              </div>

              <div className="space-y-2 rounded-control border border-border bg-surface-sunken/30 p-4">
                <Label
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink"
                  htmlFor="vacancy-forwarding-emails"
                >
                  <Mail className="h-4 w-4 text-primary" />
                  Also deliver applications to (External client / CC emails)
                </Label>
                <p className="text-xs leading-relaxed text-ink-secondary">
                  Optional, internal only (never shown on the public website). Whenever a candidate
                  applies on jantahr.com, JantaHR will also send a client-ready copy (screening
                  answers, cover note, and CV attachment / download link) to these addresses.
                  Separate multiple emails with commas.
                </p>
                <Input
                  className="mt-2 bg-surface"
                  id="vacancy-forwarding-emails"
                  placeholder="e.g. hr.lead@clientcompany.com, hiring.manager@clientcompany.com"
                  {...register('forwardingEmails')}
                />
                {errors.forwardingEmails?.message && (
                  <p className="text-xs text-danger">{errors.forwardingEmails.message}</p>
                )}
              </div>
            </div>

            {/* Bottom Section Stepper */}
            <div className="mt-8 flex items-center justify-between border-t border-border pt-4">
              <div>
                {prevSection && (
                  <Button
                    onClick={() => setActiveSection(prevSection)}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    <ArrowLeft className="mr-1.5 h-4 w-4" />
                    Previous:{' '}
                    {sectionItems.find((s) => s.id === prevSection)?.label}
                  </Button>
                )}
              </div>
              <div>
                {nextSection && (
                  <Button
                    onClick={() => setActiveSection(nextSection)}
                    size="sm"
                    type="button"
                    variant="secondary"
                  >
                    Next: {sectionItems.find((s) => s.id === nextSection)?.label}
                    <ArrowRight className="ml-1.5 h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

function SectionHeading({ title, description }: { title: string; description: string }) {
  return (
    <div className="border-b border-border pb-4">
      <h2 className="font-display text-base font-semibold text-ink">{title}</h2>
      <p className="mt-0.5 text-sm text-ink-secondary">{description}</p>
    </div>
  );
}

function Field({
  label,
  required,
  error,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string | undefined;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label>
        {label}
        {required && <span className="text-danger"> *</span>}
      </Label>
      {children}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}

function OrganisationField({
  value,
  initialOrganisation = null,
  onSelect,
}: {
  value: string;
  initialOrganisation?: { id: string; name: string } | null;
  onSelect: (id: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const { data: organisations } = useQuery({
    queryKey: ['org-search', debounced],
    queryFn: () => listOrganisations(debounced, 8),
    enabled: debounced.length >= 2 || debounced === '',
  });

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  const selected = useMemo(() => {
    if (!value) return null;
    const fromSearch = (organisations ?? []).find((o) => o.id === value);
    if (fromSearch) return fromSearch;
    if (initialOrganisation && initialOrganisation.id === value) {
      return initialOrganisation;
    }
    return null;
  }, [organisations, value, initialOrganisation]);

  return (
    <Field label="Client organisation">
      {selected ? (
        <div className="flex items-center justify-between rounded-control border border-border px-3 py-2">
          <span className="text-sm text-ink">{selected.name}</span>
          <button
            className="text-xs text-ink-muted underline hover:text-ink"
            onClick={() => onSelect('')}
            type="button"
          >
            Change
          </button>
        </div>
      ) : (
        <>
          <Input
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search organisations…"
            value={search}
          />
          {(organisations ?? []).length > 0 && (
            <ul className="mt-1 max-h-40 divide-y divide-border overflow-y-auto rounded-control border border-border">
              {(organisations ?? []).map((o) => (
                <li key={o.id}>
                  <button
                    className="w-full px-3 py-2 text-left text-sm text-ink transition-colors hover:bg-surface-sunken"
                    onClick={() => onSelect(o.id)}
                    type="button"
                  >
                    {o.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {debounced && (organisations ?? []).length === 0 && (
            <p className="text-xs text-ink-muted">No organisations found. You can leave this blank.</p>
          )}
        </>
      )}
    </Field>
  );
}
