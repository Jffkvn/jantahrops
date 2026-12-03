import { getSupabase } from '@/lib/supabase';
import { normalizeUgandanPhone } from '@/lib/phone';
import type {
  VacancyRow,
  CandidateRow,
  ApplicationRow,
  InterviewRow,
  ContactRow,
  OrganisationRow,
  ActivityRow,
  VacancyStatus,
  EmploymentType,
  ApplicationStage,
  ApplicationMatchTier,
  ScreeningQuestionRow,
  TalentPoolMatchRow,
} from '@/types/database';
import {
  applyHumanAssessmentOverride,
  applicationAiAssessmentSchema,
  parseApplicationNotes,
  type ApplicationAiAssessment,
  type InterviewPrepQuestion,
  type OverrideAssessmentInput,
} from './ai-matching-schema';
import type { TalentSourceFilter } from './talent-pool-time';

// --- vacancies --------------------------------------------------------------

export interface VacancyWithRelations extends VacancyRow {
  organisation: Pick<OrganisationRow, 'id' | 'name'> | null;
  owner: { id: string; full_name: string } | null;
  applications: { count: number }[];
}

/** Number of applications on a vacancy, or 0 when not populated. */
export function applicantCount(vacancy: VacancyWithRelations): number {
  return vacancy.applications?.[0]?.count ?? 0;
}

const VACANCY_SELECT = `
  *,
  organisation:organisations!vacancies_organisation_id_fkey ( id, name ),
  owner:profiles!vacancies_owner_id_fkey ( id, full_name ),
  applications:applications!applications_vacancy_id_fkey ( count )
`;

export interface ListVacanciesParams {
  search?: string;
  status?: VacancyStatus | 'all';
  page?: number;
  pageSize?: number;
}

export interface ListVacanciesResult {
  rows: VacancyWithRelations[];
  total: number;
}

export async function listVacancies(params: ListVacanciesParams = {}): Promise<ListVacanciesResult> {
  const supabase = getSupabase();
  const { search = '', status = 'all', page = 0, pageSize = 25 } = params;

  let query = supabase.from('vacancies').select(VACANCY_SELECT, { count: 'exact' });

  if (status !== 'all') query = query.eq('status', status);

  const term = search.trim();
  if (term) {
    const like = `%${term}%`;
    const [{ data: contacts }, { data: orgs }] = await Promise.all([
      supabase.from('contacts').select('id').or(`full_name.ilike.${like},email.ilike.${like}`),
      supabase.from('organisations').select('id').ilike('name', like),
    ]);
    const contactIds = (contacts ?? []).map((c) => c.id);
    const orgIds = (orgs ?? []).map((o) => o.id);
    const filters: string[] = [];
    if (contactIds.length) filters.push(`contact_id.in.(${contactIds.join(',')})`);
    if (orgIds.length) filters.push(`organisation_id.in.(${orgIds.join(',')})`);
    if (filters.length === 0) return { rows: [], total: 0 };
    query = query.or(filters.join(','));
  }

  const from = page * pageSize;
  query = query.order('created_at', { ascending: false }).range(from, from + pageSize - 1);

  const { data, error, count } = await query;
  if (error) throw error;
  return { rows: (data ?? []) as unknown as VacancyWithRelations[], total: count ?? 0 };
}

export async function getVacancy(idOrSlug: string): Promise<VacancyWithRelations | null> {
  const supabase = getSupabase();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSlug);
  let query = supabase.from('vacancies').select(VACANCY_SELECT);
  query = isUuid ? query.eq('id', idOrSlug) : query.eq('slug', idOrSlug);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  return (data as unknown as VacancyWithRelations) ?? null;
}

export interface CreateVacancyInput {
  title: string;
  slug?: string;
  organisationId?: string | null;
  summary?: string | null;
  description?: string | null;
  requirements?: string | null;
  recruiterContext?: string | null;
  forwardingEmails?: string[];
  location?: string | null;
  employmentType?: EmploymentType | null;
  salaryMinUgx?: number | null;
  salaryMaxUgx?: number | null;
  closesAt?: string | null;
  ownerId?: string | null;
  screeningQuestions?: ScreeningQuestionRow[];
  status?: VacancyStatus | undefined;
  isPublic?: boolean | undefined;
}

function slugify(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export async function createVacancy(input: CreateVacancyInput): Promise<VacancyRow> {
  const supabase = getSupabase();
  const baseSlug = input.slug?.trim() || slugify(input.title);
  // Guarantee uniqueness: append a short suffix on collision.
  let slug = baseSlug;
  const { data: existing } = await supabase.from('vacancies').select('id').eq('slug', slug).maybeSingle();
  if (existing) slug = `${baseSlug}-${Date.now().toString(36)}`;

  const status = input.status ?? 'draft';
  const isPublic = input.isPublic ?? (status === 'open');
  const publishedAt = status === 'open' ? new Date().toISOString() : null;

  const { data, error } = await supabase
    .from('vacancies')
    .insert({
      title: input.title.trim(),
      slug,
      organisation_id: input.organisationId ?? null,
      summary: input.summary ?? null,
      description: input.description ?? null,
      requirements: input.requirements ?? null,
      recruiter_context: input.recruiterContext ?? null,
      forwarding_emails: input.forwardingEmails ?? [],
      location: input.location ?? null,
      employment_type: input.employmentType ?? null,
      salary_min_ugx: input.salaryMinUgx ?? null,
      salary_max_ugx: input.salaryMaxUgx ?? null,
      closes_at: input.closesAt ?? null,
      owner_id: input.ownerId ?? null,
      screening_questions: input.screeningQuestions ?? [],
      status,
      is_public: isPublic,
      published_at: publishedAt,
    })
    .select('*')
    .single();
  if (error) throw error;
  return data;
}

export interface UpdateVacancyInput {
  title?: string;
  summary?: string | null;
  description?: string | null;
  requirements?: string | null;
  recruiter_context?: string | null;
  recruiterContext?: string | null;
  forwarding_emails?: string[];
  forwardingEmails?: string[];
  location?: string | null;
  employment_type?: EmploymentType | null;
  employmentType?: EmploymentType | null;
  salary_min_ugx?: number | null;
  salaryMinUgx?: number | null;
  salary_max_ugx?: number | null;
  salaryMaxUgx?: number | null;
  closes_at?: string | null;
  closesAt?: string | null;
  organisation_id?: string | null;
  organisationId?: string | null;
  owner_id?: string | null;
  ownerId?: string | null;
  screening_questions?: ScreeningQuestionRow[];
  screeningQuestions?: ScreeningQuestionRow[];
  status?: VacancyStatus;
  is_public?: boolean;
  isPublic?: boolean;
  published_at?: string | null;
  publishedAt?: string | null;
}

export async function updateVacancy(id: string, patch: UpdateVacancyInput): Promise<void> {
  const supabase = getSupabase();
  const dbPatch: Partial<Omit<VacancyRow, 'id' | 'created_at'>> = {};

  if (patch.title !== undefined) dbPatch.title = patch.title;
  if (patch.summary !== undefined) dbPatch.summary = patch.summary;
  if (patch.description !== undefined) dbPatch.description = patch.description;
  if (patch.requirements !== undefined) dbPatch.requirements = patch.requirements;
  if (patch.recruiter_context !== undefined) dbPatch.recruiter_context = patch.recruiter_context;
  else if (patch.recruiterContext !== undefined) dbPatch.recruiter_context = patch.recruiterContext;
  if (patch.forwarding_emails !== undefined) dbPatch.forwarding_emails = patch.forwarding_emails;
  else if (patch.forwardingEmails !== undefined) dbPatch.forwarding_emails = patch.forwardingEmails;
  if (patch.location !== undefined) dbPatch.location = patch.location;
  if (patch.employment_type !== undefined) dbPatch.employment_type = patch.employment_type;
  else if (patch.employmentType !== undefined) dbPatch.employment_type = patch.employmentType;
  if (patch.salary_min_ugx !== undefined) dbPatch.salary_min_ugx = patch.salary_min_ugx;
  else if (patch.salaryMinUgx !== undefined) dbPatch.salary_min_ugx = patch.salaryMinUgx;
  if (patch.salary_max_ugx !== undefined) dbPatch.salary_max_ugx = patch.salary_max_ugx;
  else if (patch.salaryMaxUgx !== undefined) dbPatch.salary_max_ugx = patch.salaryMaxUgx;
  if (patch.closes_at !== undefined) dbPatch.closes_at = patch.closes_at;
  else if (patch.closesAt !== undefined) dbPatch.closes_at = patch.closesAt;
  if (patch.organisation_id !== undefined) dbPatch.organisation_id = patch.organisation_id;
  else if (patch.organisationId !== undefined) dbPatch.organisation_id = patch.organisationId;
  if (patch.owner_id !== undefined) dbPatch.owner_id = patch.owner_id;
  else if (patch.ownerId !== undefined) dbPatch.owner_id = patch.ownerId;
  if (patch.screening_questions !== undefined) dbPatch.screening_questions = patch.screening_questions;
  else if (patch.screeningQuestions !== undefined) dbPatch.screening_questions = patch.screeningQuestions;
  if (patch.status !== undefined) dbPatch.status = patch.status;
  if (patch.is_public !== undefined) dbPatch.is_public = patch.is_public;
  else if (patch.isPublic !== undefined) dbPatch.is_public = patch.isPublic;
  if (patch.published_at !== undefined) dbPatch.published_at = patch.published_at;
  else if (patch.publishedAt !== undefined) dbPatch.published_at = patch.publishedAt;

  const { error } = await supabase.from('vacancies').update(dbPatch).eq('id', id);
  if (error) throw error;
}

/** Publish: makes the vacancy visible on the public job board. */
export async function publishVacancy(id: string): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase
    .from('vacancies')
    .update({ is_public: true, status: 'open', published_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw error;
}

export async function closeVacancy(id: string): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase.from('vacancies').update({ status: 'closed' }).eq('id', id);
  if (error) throw error;
}

// --- candidates -------------------------------------------------------------

export interface CandidateWithRelations extends CandidateRow {
  contact: Pick<ContactRow, 'id' | 'full_name' | 'email' | 'phone_e164' | 'location'> | null;
  owner: { id: string; full_name: string } | null;
}

const CANDIDATE_SELECT = `
  *,
  contact:contacts!candidates_contact_id_fkey ( id, full_name, email, phone_e164, location ),
  owner:profiles!candidates_owner_id_fkey ( id, full_name )
`;

export interface ListCandidatesParams {
  search?: string;
  skills?: string[];
  available?: boolean;
  sourceFilter?: TalentSourceFilter;
  createdAfter?: string;
  createdBefore?: string;
  page?: number;
  pageSize?: number;
}

export interface ListCandidatesResult {
  rows: CandidateWithRelations[];
  total: number;
}

function candidateMatchesTerm(row: CandidateWithRelations, needleLower: string): boolean {
  const cv = row.cv_parsed;
  const cvSummary =
    cv && typeof cv === 'object' && 'summary' in cv && typeof cv.summary === 'string'
      ? cv.summary
      : '';
  const cvIndustries =
    cv &&
    typeof cv === 'object' &&
    'industries_text' in cv &&
    typeof cv.industries_text === 'string'
      ? cv.industries_text
      : '';

  const haystack = [
    row.contact?.full_name ?? '',
    row.contact?.email ?? '',
    row.contact?.phone_e164 ?? '',
    row.headline ?? '',
    (row.skills ?? []).join(' '),
    cvSummary,
    cvIndustries,
  ]
    .join(' ')
    .toLowerCase();

  return haystack.includes(needleLower);
}

/**
 * Server-side list, filtered/counted/paged in Postgres via `v_candidate_search`
 * (or directly on `candidates` when scoped by `sourceFilter`).
 *
 * The filtering cannot happen only on all 2,000+ rows in the client: PostgREST
 * caps every response at 1,000 rows and `v_candidate_search` keeps full-pool
 * search fast and paginated without building huge `in.(...)` URLs.
 */
export async function listCandidates(
  params: ListCandidatesParams = {},
): Promise<ListCandidatesResult> {
  const supabase = getSupabase();
  const {
    search = '',
    skills = [],
    available,
    sourceFilter = 'all',
    createdAfter,
    createdBefore,
    page = 0,
    pageSize = 25,
  } = params;

  const term = search.trim().toLowerCase();
  const from = page * pageSize;

  // Source-scoped listing directly via `candidates` when no search term is active.
  if (sourceFilter !== 'all' && !term) {
    let directQuery = supabase.from('candidates').select(CANDIDATE_SELECT, { count: 'exact' });
    if (sourceFilter === 'website') directQuery = directQuery.ilike('source', '%website%');
    else if (sourceFilter === 'legacy') directQuery = directQuery.ilike('source', 'CV import%');
    else directQuery = directQuery.in('source', ['email', 'manual']);

    if (available !== undefined) directQuery = directQuery.eq('is_available', available);
    if (skills.length > 0) directQuery = directQuery.contains('skills', skills);
    if (createdAfter) directQuery = directQuery.gte('created_at', createdAfter);
    if (createdBefore) directQuery = directQuery.lt('created_at', createdBefore);

    const { data, error, count } = await directQuery
      .order('created_at', { ascending: false })
      .range(from, from + pageSize - 1);
    if (error) throw error;

    return {
      rows: (data ?? []) as unknown as CandidateWithRelations[],
      total: count ?? 0,
    };
  }

  // Website / Direct source with a search term: subset is compact (< ~200 rows),
  // so fetch matching source rows + filter client-side across contact & CV text.
  if ((sourceFilter === 'website' || sourceFilter === 'direct') && term) {
    let scopedQuery = supabase.from('candidates').select(CANDIDATE_SELECT);
    if (sourceFilter === 'website') scopedQuery = scopedQuery.ilike('source', '%website%');
    else scopedQuery = scopedQuery.in('source', ['email', 'manual']);

    if (available !== undefined) scopedQuery = scopedQuery.eq('is_available', available);
    if (skills.length > 0) scopedQuery = scopedQuery.contains('skills', skills);
    if (createdAfter) scopedQuery = scopedQuery.gte('created_at', createdAfter);
    if (createdBefore) scopedQuery = scopedQuery.lt('created_at', createdBefore);

    const { data, error } = await scopedQuery.order('created_at', { ascending: false }).limit(500);
    if (error) throw error;

    const allRows = (data ?? []) as unknown as CandidateWithRelations[];
    const matched = allRows.filter((row) => candidateMatchesTerm(row, term));
    return {
      rows: matched.slice(from, from + pageSize),
      total: matched.length,
    };
  }

  // Legacy source with a search term: search via v_candidate_search, then intersect with CV imports.
  if (sourceFilter === 'legacy' && term) {
    let legacyIdQuery = supabase
      .from('v_candidate_search')
      .select('id')
      .ilike('search_text', `%${term}%`);

    if (available !== undefined) legacyIdQuery = legacyIdQuery.eq('is_available', available);
    if (skills.length > 0) legacyIdQuery = legacyIdQuery.contains('skills', skills);
    if (createdAfter) legacyIdQuery = legacyIdQuery.gte('created_at', createdAfter);
    if (createdBefore) legacyIdQuery = legacyIdQuery.lt('created_at', createdBefore);

    const { data: idRows, error: idError } = await legacyIdQuery
      .order('created_at', { ascending: false })
      .limit(200);
    if (idError) throw idError;

    const ids = (idRows ?? []).map((r) => r.id);
    if (ids.length === 0) return { rows: [], total: 0 };

    const { data, error } = await supabase
      .from('candidates')
      .select(CANDIDATE_SELECT)
      .in('id', ids)
      .ilike('source', 'CV import%');
    if (error) throw error;

    const byId = new Map((data ?? []).map((row) => [(row as { id: string }).id, row]));
    const ordered = ids
      .map((id) => byId.get(id))
      .filter((row): row is NonNullable<typeof row> => row !== undefined) as unknown as CandidateWithRelations[];

    return {
      rows: ordered.slice(from, from + pageSize),
      total: ordered.length,
    };
  }

  // Default ('all' sources): full-pool server-side search & date filtering via v_candidate_search.
  let idQuery = supabase.from('v_candidate_search').select('id', { count: 'exact' });

  if (available !== undefined) idQuery = idQuery.eq('is_available', available);
  if (skills.length > 0) idQuery = idQuery.contains('skills', skills);
  if (createdAfter) idQuery = idQuery.gte('created_at', createdAfter);
  if (createdBefore) idQuery = idQuery.lt('created_at', createdBefore);

  if (term) {
    // search_text is already lowercased in the view; lowercase the needle so an
    // ILIKE on an indexed lower(...) expression stays sargable.
    idQuery = idQuery.ilike('search_text', `%${term}%`);
  }

  const {
    data: idRows,
    error: idError,
    count,
  } = await idQuery.order('created_at', { ascending: false }).range(from, from + pageSize - 1);
  if (idError) throw idError;

  const ids = (idRows ?? []).map((r) => r.id);
  if (ids.length === 0) return { rows: [], total: count ?? 0 };

  const { data, error } = await supabase.from('candidates').select(CANDIDATE_SELECT).in('id', ids);
  if (error) throw error;

  // `in` does not preserve order, and the page's ordering is the view's.
  const byId = new Map((data ?? []).map((row) => [(row as { id: string }).id, row]));
  const rows = ids
    .map((id) => byId.get(id))
    .filter((row): row is NonNullable<typeof row> => row !== undefined);

  return { rows: rows as unknown as CandidateWithRelations[], total: count ?? 0 };
}

export async function getCandidate(id: string): Promise<CandidateWithRelations | null> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('candidates')
    .select(CANDIDATE_SELECT)
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return (data as unknown as CandidateWithRelations) ?? null;
}

export interface UpdateCandidateInput {
  headline?: string | null;
  years_experience?: number | null;
  skills?: string[];
  education?: unknown[];
  work_history?: unknown[];
  salary_expectation_ugx?: number | null;
  availability?: CandidateRow['availability'];
  rating?: number | null;
  is_available?: boolean;
  notes?: string | null;
  owner_id?: string | null;
}

export async function updateCandidate(id: string, patch: UpdateCandidateInput): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase.from('candidates').update(patch).eq('id', id);
  if (error) throw error;
}

/** Signed URL for the candidate's CV (private bucket — signed-URL only). */
export async function cvSignedUrl(
  candidateId: string,
  expiresInSeconds = 60 * 60,
): Promise<string | null> {
  const supabase = getSupabase();
  const { data: candidate } = await supabase
    .from('candidates')
    .select('cv_file_id')
    .eq('id', candidateId)
    .maybeSingle();
  if (!candidate?.cv_file_id) return null;
  const { data: meta } = await supabase
    .from('candidate_files')
    .select('bucket, path')
    .eq('id', candidate.cv_file_id)
    .maybeSingle();
  if (!meta) return null;
  const { data } = await supabase.storage
    .from(meta.bucket)
    .createSignedUrl(meta.path, expiresInSeconds);
  return data?.signedUrl ?? null;
}

const CANDIDATE_CV_MAX_BYTES = 10 * 1024 * 1024; // 10 MB, matches bucket limit
const CANDIDATE_CV_MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};
const CANDIDATE_CV_EXT_BY_MIME: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
};

/** Upload a candidate CV (PDF or Word, max 10 MB) to the private `candidates` bucket and record metadata. */
export async function uploadCandidateCvFile(file: File): Promise<string> {
  if (file.size > CANDIDATE_CV_MAX_BYTES) {
    throw new Error('CV files must be 10 MB or smaller.');
  }

  const nameExt = file.name.split('.').pop()?.toLowerCase() ?? '';
  const mime =
    CANDIDATE_CV_EXT_BY_MIME[file.type]
      ? file.type
      : (CANDIDATE_CV_MIME_BY_EXT[nameExt] ?? '');
  const ext = CANDIDATE_CV_EXT_BY_MIME[mime] ?? nameExt;

  if (!mime || !CANDIDATE_CV_MIME_BY_EXT[ext]) {
    throw new Error('Only PDF or Word (.doc, .docx) CV files are supported.');
  }

  const supabase = getSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const path = `manual/${crypto.randomUUID()}.${ext}`;

  const { error: uploadErr } = await supabase.storage.from('candidates').upload(path, file, {
    contentType: mime,
    upsert: false,
  });
  if (uploadErr) throw new Error(uploadErr.message);

  const { data: meta, error: metaErr } = await supabase
    .from('candidate_files')
    .insert({
      bucket: 'candidates',
      path,
      filename: file.name || `cv.${ext}`,
      mime,
      size_bytes: file.size,
      uploaded_by: user?.id ?? null,
    })
    .select('id')
    .single();
  if (metaErr) {
    await supabase.storage.from('candidates').remove([path]);
    throw new Error(metaErr.message);
  }
  return meta.id;
}

export interface ExtractedCvProfile {
  readability: 'clear' | 'partial' | 'unreadable';
  readability_note: string | null;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  location: string | null;
  headline: string | null;
  skills: string[];
  years_experience: number | null;
  summary: string | null;
}

type ExtractCvProfileResponse = {
  ok?: boolean;
  error?: string;
  profile?: ExtractedCvProfile;
};

/** Parse an uploaded CV file (`candidate_files.id`) to auto-fill Add Candidate form fields. */
export async function extractCvProfile(fileId: string): Promise<ExtractedCvProfile> {
  const supabase = getSupabase();
  const res = await supabase.functions.invoke<ExtractCvProfileResponse>('evaluate-candidate', {
    body: { action: 'extract_cv_profile', fileId },
  });
  if (res.error) {
    throw new Error(extractFunctionErrorMessage(res.error, 'Could not read the CV automatically.'));
  }
  const payload = res.data;
  if (!payload?.ok || !payload.profile) {
    throw new Error(payload?.error ?? 'Could not read the CV automatically.');
  }
  return payload.profile;
}

/** Signed URL for an uploaded document path in the private `candidates` bucket (e.g. cover letter PDF). */
export async function candidateStorageSignedUrl(
  path: string,
  expiresInSeconds = 60 * 60,
): Promise<string | null> {
  const clean = path.trim();
  if (!clean) return null;
  const supabase = getSupabase();
  const { data } = await supabase.storage
    .from('candidates')
    .createSignedUrl(clean, expiresInSeconds);
  return data?.signedUrl ?? null;
}

// --- applications -----------------------------------------------------------

export interface ApplicationWithRelations extends ApplicationRow {
  vacancy: Pick<VacancyRow, 'id' | 'title' | 'slug' | 'status'> | null;
  candidate:
    | (Pick<
        CandidateRow,
        'id' | 'headline' | 'skills' | 'rating' | 'years_experience' | 'salary_expectation_ugx' | 'availability'
      > & {
        cv_file_id?: string | null;
        cv_parsed?: unknown;
        work_history?: unknown[];
        education?: unknown[];
      })
    | null;
  candidateContact:
    | (Pick<ContactRow, 'id' | 'full_name' | 'email' | 'phone_e164'> & {
        location?: string | null;
      })
    | null;
}

const APPLICATION_SELECT = `
  *,
  vacancy:vacancies!applications_vacancy_id_fkey ( id, title, slug, status ),
  candidate:candidates!applications_candidate_id_fkey ( id, headline, skills, rating, years_experience, salary_expectation_ugx, availability, cv_file_id, cv_parsed, work_history, education ),
  candidateContact:candidates!applications_candidate_id_fkey ( contact:contacts!candidates_contact_id_fkey ( id, full_name, email, phone_e164, location ) )
`;

export interface ResolvedDocumentLink {
  url: string;
  path: string;
  filename: string;
  mime: string;
  isPdf: boolean;
}

export interface ResolvedApplicationDocuments {
  cvByCandidateId: Record<string, ResolvedDocumentLink>;
  coverByApplicationId: Record<string, ResolvedDocumentLink>;
}

function isPdfFilename(filenameOrPath: string, mime?: string | null): boolean {
  if (mime && mime.toLowerCase().includes('pdf')) return true;
  return filenameOrPath.toLowerCase().endsWith('.pdf');
}

function guessMimeFromPath(path: string, explicitMime?: string | null): string {
  if (explicitMime && explicitMime.trim()) return explicitMime.trim();
  const lower = path.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.doc')) return 'application/msword';
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  return 'application/octet-stream';
}

/**
 * Batch-resolves signed download URLs for all candidate CVs and uploaded
 * cover letters across a vacancy's applications in minimal round trips.
 */
export async function resolveApplicationDocumentUrls(
  applications: ApplicationWithRelations[],
  expiresInSeconds = 14 * 24 * 60 * 60,
): Promise<ResolvedApplicationDocuments> {
  const cvByCandidateId: Record<string, ResolvedDocumentLink> = {};
  const coverByApplicationId: Record<string, ResolvedDocumentLink> = {};
  if (applications.length === 0) return { cvByCandidateId, coverByApplicationId };

  const supabase = getSupabase();

  const cvFileIds = Array.from(
    new Set(
      applications
        .map((a) => a.candidate?.cv_file_id)
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0),
    ),
  );

  const fileMetaById = new Map<string, { bucket: string; path: string; filename: string; mime: string }>();
  if (cvFileIds.length > 0) {
    const chunkSize = 100;
    for (let i = 0; i < cvFileIds.length; i += chunkSize) {
      const slice = cvFileIds.slice(i, i + chunkSize);
      const { data, error } = await supabase
        .from('candidate_files')
        .select('id, bucket, path, filename, mime')
        .in('id', slice);
      if (error) throw error;
      for (const row of data ?? []) {
        fileMetaById.set(row.id, {
          bucket: row.bucket || 'candidates',
          path: row.path,
          filename: row.filename,
          mime: row.mime,
        });
      }
    }
  }

  const pathsByBucket = new Map<string, Set<string>>();
  const addPath = (bucket: string, path: string) => {
    let set = pathsByBucket.get(bucket);
    if (!set) {
      set = new Set<string>();
      pathsByBucket.set(bucket, set);
    }
    set.add(path);
  };

  for (const app of applications) {
    const cvFileId = app.candidate?.cv_file_id;
    if (cvFileId) {
      const meta = fileMetaById.get(cvFileId);
      if (meta?.path) addPath(meta.bucket, meta.path);
    }
    const parsedNotes = parseApplicationNotes(app.notes);
    if (parsedNotes.coverLetterPath) {
      addPath('candidates', parsedNotes.coverLetterPath);
    }
  }

  const signedByBucketAndPath = new Map<string, string>();
  for (const [bucket, pathSet] of pathsByBucket.entries()) {
    const allPaths = Array.from(pathSet);
    const chunkSize = 100;
    for (let i = 0; i < allPaths.length; i += chunkSize) {
      const chunk = allPaths.slice(i, i + chunkSize);
      const { data, error } = await supabase.storage
        .from(bucket)
        .createSignedUrls(chunk, expiresInSeconds);
      if (error) throw error;
      for (const item of data ?? []) {
        if (item.path && item.signedUrl) {
          signedByBucketAndPath.set(`${bucket}::${item.path}`, item.signedUrl);
        }
      }
    }
  }

  for (const app of applications) {
    const candId = app.candidate?.id ?? app.candidate_id;
    const cvFileId = app.candidate?.cv_file_id;
    if (candId && cvFileId) {
      const meta = fileMetaById.get(cvFileId);
      if (meta?.path) {
        const signedUrl = signedByBucketAndPath.get(`${meta.bucket}::${meta.path}`);
        if (signedUrl) {
          const filename = meta.filename || meta.path.split('/').pop() || 'CV';
          const mime = guessMimeFromPath(meta.path, meta.mime);
          cvByCandidateId[candId] = {
            url: signedUrl,
            path: meta.path,
            filename,
            mime,
            isPdf: isPdfFilename(filename, mime),
          };
        }
      }
    }

    const parsedNotes = parseApplicationNotes(app.notes);
    if (parsedNotes.coverLetterPath) {
      const signedUrl = signedByBucketAndPath.get(`candidates::${parsedNotes.coverLetterPath}`);
      if (signedUrl) {
        const filename =
          parsedNotes.coverLetterFilename ||
          parsedNotes.coverLetterPath.split('/').pop() ||
          'Cover_Letter';
        const mime = guessMimeFromPath(parsedNotes.coverLetterPath);
        coverByApplicationId[app.id] = {
          url: signedUrl,
          path: parsedNotes.coverLetterPath,
          filename,
          mime,
          isPdf: isPdfFilename(filename, mime),
        };
      }
    }
  }

  return { cvByCandidateId, coverByApplicationId };
}

export interface ListApplicationsResult {
  rows: ApplicationWithRelations[];
  total: number;
}

/**
 * PostgREST cannot alias a two-hop relation flat, so `candidateContact` comes
 * back nested as `{ contact: {...} }`. Every consumer (board card, detail
 * sheet, shortlist pack) reads `candidateContact.full_name` directly, per the
 * declared type — so flatten it here, once, at the boundary.
 *
 * Without this every candidate renders as "Unnamed candidate", including on the
 * client-facing shortlist pack. The casts below hid it from the compiler.
 */
export function flattenCandidateContact<T>(rows: unknown[]): T[] {
  return rows.map((row) => {
    const r = row as { candidateContact?: { contact?: unknown } | null };
    const nested = r.candidateContact;
    return {
      ...(row as object),
      candidateContact:
        nested && typeof nested === 'object' && 'contact' in nested ? (nested.contact ?? null) : (nested ?? null),
    } as T;
  });
}

export async function listApplications(vacancyId: string): Promise<ApplicationWithRelations[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('applications')
    .select(APPLICATION_SELECT)
    .eq('vacancy_id', vacancyId)
    .order('applied_at', { ascending: false });
  if (error) throw error;
  return flattenCandidateContact<ApplicationWithRelations>(data ?? []);
}

/** Move an application to a new stage. The DB trigger logs the 'application' activity. */
export async function moveStage(
  id: string,
  stage: ApplicationStage,
  reason?: string,
): Promise<void> {
  const supabase = getSupabase();
  const patch: { stage: ApplicationStage; rejected_reason?: string | null } = { stage };
  if (stage === 'rejected') patch.rejected_reason = reason ?? null;
  const { error } = await supabase.from('applications').update(patch).eq('id', id);
  if (error) throw error;
}

export async function addApplicationNote(id: string, body: string): Promise<void> {
  const supabase = getSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { error } = await supabase.from('activities').insert({
    subject_type: 'application',
    subject_id: id,
    type: 'note',
    body,
    user_id: user?.id ?? null,
  });
  if (error) throw error;
}

/** Create an application; a duplicate (vacancy, candidate) is a no-op. */
export async function createApplication(
  vacancyId: string,
  candidateId: string,
  options: { source?: string | undefined; notes?: string | null | undefined } = {},
): Promise<ApplicationRow | null> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('applications')
    .insert({
      vacancy_id: vacancyId,
      candidate_id: candidateId,
      source: options.source ?? 'manual',
      ...(options.notes ? { notes: options.notes } : {}),
    })
    .select('*')
    .single();
  if (error) {
    if (error.code === '23505') return null;
    throw error;
  }
  return data;
}

/**
 * Ensure a contact has a candidate profile and add them to a vacancy
 * (works for open, draft, paused, and closed vacancies).
 */
export async function addContactToVacancy(input: {
  contactId: string;
  vacancyId: string;
  source?: string | undefined;
  notes?: string | null | undefined;
}): Promise<{ application: ApplicationRow | null; candidateId: string }> {
  const supabase = getSupabase();

  await supabase.from('contact_roles').upsert({ contact_id: input.contactId, role: 'candidate' });

  const { data: existingCandidate, error: lookupErr } = await supabase
    .from('candidates')
    .select('id')
    .eq('contact_id', input.contactId)
    .maybeSingle();
  if (lookupErr) throw lookupErr;

  let candidateId = existingCandidate?.id ?? null;
  if (!candidateId) {
    const { data: createdCandidate, error: createErr } = await supabase
      .from('candidates')
      .insert({
        contact_id: input.contactId,
        is_available: true,
        source: input.source ?? 'manual',
        notes: input.notes ?? null,
      })
      .select('id')
      .single();
    if (createErr) throw createErr;
    candidateId = createdCandidate.id;
  }

  const application = await createApplication(input.vacancyId, candidateId, {
    source: input.source,
    notes: input.notes,
  });

  if (application) {
    void evaluateApplicationWithAi(application.id).catch(() => {});
  }

  return { application, candidateId };
}

export async function getApplicationTimeline(id: string): Promise<ActivityRow[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('activities')
    .select('*')
    .eq('subject_type', 'application')
    .eq('subject_id', id)
    .order('occurred_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

/** The candidate's own timeline: website registrations, notes, mismatches. */
export async function getCandidateTimeline(id: string): Promise<ActivityRow[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('activities')
    .select('*')
    .eq('subject_type', 'candidate')
    .eq('subject_id', id)
    .order('occurred_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return data ?? [];
}

// --- interviews -------------------------------------------------------------

export interface ScheduleInterviewInput {
  applicationId: string;
  scheduledAt?: string | null;
  mode?: string | null;
  panel?: string[];
}

export async function scheduleInterview(input: ScheduleInterviewInput): Promise<InterviewRow> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('interviews')
    .insert({
      application_id: input.applicationId,
      scheduled_at: input.scheduledAt ?? null,
      mode: input.mode ?? null,
      panel: input.panel ?? [],
    })
    .select('*')
    .single();
  if (error) throw error;
  return data;
}

export interface RecordInterviewFeedbackInput {
  interviewId: string;
  feedback?: string | null;
  rating?: number | null;
  outcome?: string | null;
}

export async function recordInterviewFeedback(
  input: RecordInterviewFeedbackInput,
): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase
    .from('interviews')
    .update({
      feedback: input.feedback ?? null,
      rating: input.rating ?? null,
      outcome: input.outcome ?? null,
    })
    .eq('id', input.interviewId);
  if (error) throw error;
}

// --- contacts helper (find-or-create used by tests and future UI) -----------

/** Find-or-create a contact by email then phone; ensure the 'candidate' role. */
export async function findOrCreateCandidateContact(input: {
  fullName: string;
  email?: string | null;
  phone?: string | null;
}): Promise<string> {
  const supabase = getSupabase();
  const email = input.email?.trim()?.toLowerCase() || null;
  const phone = input.phone ? normalizeUgandanPhone(input.phone) : null;

  let contactId: string | null = null;
  if (email) {
    const { data } = await supabase.from('contacts').select('id').ilike('email', email).maybeSingle();
    contactId = data?.id ?? null;
  }
  if (!contactId && phone) {
    const { data } = await supabase
      .from('contacts')
      .select('id')
      .eq('phone_e164', phone)
      .maybeSingle();
    contactId = data?.id ?? null;
  }
  if (!contactId) {
    const { data, error } = await supabase
      .from('contacts')
      .insert({ full_name: input.fullName.trim(), email, phone_e164: phone })
      .select('id')
      .single();
    if (error) throw error;
    contactId = data.id;
  }
  await supabase.from('contact_roles').upsert({ contact_id: contactId, role: 'candidate' });
  return contactId;
}

// --- talent pool & shortlist helpers ----------------------------------------

/** Distinct skills across all candidates, ordered by frequency. */
export async function listDistinctSkills(limit = 60): Promise<string[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase.from('candidates').select('skills');
  if (error) throw error;
  const counts = new Map<string, number>();
  for (const row of data ?? []) {
    for (const skill of row.skills ?? []) {
      counts.set(skill, (counts.get(skill) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([skill]) => skill);
}

export interface ApplicationWithCandidate extends ApplicationRow {
  candidate:
    | Pick<
        CandidateRow,
        | 'id'
        | 'headline'
        | 'skills'
        | 'rating'
        | 'years_experience'
        | 'salary_expectation_ugx'
        | 'availability'
        | 'notes'
      >
    | null;
  candidateContact: Pick<ContactRow, 'id' | 'full_name' | 'email' | 'phone_e164'> | null;
}

// Client-facing pack: fetch ONLY what the client may see. `rating`, `notes`,
// `match_tier`, `match_score`, and `ai_assessment` are internal assessments —
// never pull them into a document meant to leave the building, even if the view
// doesn't render them today.
export const SHORTLIST_SELECT = `
  id, vacancy_id, candidate_id, source, stage, screening_answers, applied_at, owner_id, created_at, updated_at,
  candidate:candidates!applications_candidate_id_fkey ( id, headline, skills, years_experience, salary_expectation_ugx, availability ),
  candidateContact:candidates!applications_candidate_id_fkey ( contact:contacts!candidates_contact_id_fkey ( id, full_name, email, phone_e164 ) )
`;

/** Applications in a given stage — powers the shortlist pack. */
export async function listApplicationsByStage(
  vacancyId: string,
  stage: ApplicationStage,
): Promise<ApplicationWithCandidate[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('applications')
    .select(SHORTLIST_SELECT)
    .eq('vacancy_id', vacancyId)
    .eq('stage', stage)
    .order('applied_at', { ascending: false });
  if (error) throw error;
  return flattenCandidateContact<ApplicationWithCandidate>(data ?? []);
}

/** Every application a candidate has ever made, with the vacancy they target. */
export async function listApplicationsByCandidate(
  candidateId: string,
): Promise<
  {
    id: string;
    vacancy_id: string;
    stage: ApplicationStage;
    vacancy_title: string | null;
    match_tier: ApplicationMatchTier | null;
    match_score: number | null;
  }[]
> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('applications')
    .select(
      'id, vacancy_id, stage, match_tier, match_score, vacancy:vacancies!applications_vacancy_id_fkey ( title )',
    )
    .eq('candidate_id', candidateId)
    .order('applied_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((row) => {
    const r = row as unknown as {
      id: string;
      vacancy_id: string;
      stage: ApplicationStage;
      match_tier: ApplicationMatchTier | null;
      match_score: number | null;
      vacancy: { title: string } | null;
    };
    return {
      id: r.id,
      vacancy_id: r.vacancy_id,
      stage: r.stage,
      vacancy_title: r.vacancy?.title ?? null,
      match_tier: r.match_tier ?? null,
      match_score: r.match_score ?? null,
    };
  });
}

// --- AI evaluation, human overrides & Talent Pool matching ------------------

type EvaluateApplicationResponse = {
  ok?: boolean;
  error?: string;
  match_tier?: ApplicationMatchTier;
  match_score?: number | null;
  ai_assessment?: ApplicationAiAssessment;
};

type ParseCandidateCvResponse = {
  ok?: boolean;
  error?: string;
};

function extractFunctionErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg) return msg;
  }
  return fallback;
}

export async function evaluateApplicationWithAi(
  applicationId: string,
  forceReparseCv = false,
): Promise<{
  match_tier: ApplicationMatchTier;
  match_score: number | null;
  ai_assessment: ApplicationAiAssessment;
}> {
  const supabase = getSupabase();
  const res = await supabase.functions.invoke<EvaluateApplicationResponse>('evaluate-candidate', {
    body: { action: 'evaluate_application', applicationId, forceReparseCv },
  });
  if (res.error) {
    throw new Error(extractFunctionErrorMessage(res.error, 'Could not evaluate application.'));
  }
  const payload = res.data;
  if (!payload?.ok || !payload.match_tier || !payload.ai_assessment) {
    throw new Error(payload?.error || 'AI evaluation did not complete.');
  }
  return {
    match_tier: payload.match_tier,
    match_score: payload.match_score ?? null,
    ai_assessment: payload.ai_assessment,
  };
}

export async function parseCandidateCvWithAi(
  candidateId: string,
  forceReparseCv = true,
): Promise<void> {
  const supabase = getSupabase();
  const res = await supabase.functions.invoke<ParseCandidateCvResponse>('evaluate-candidate', {
    body: { action: 'parse_candidate_cv', candidateId, forceReparseCv },
  });
  if (res.error) {
    throw new Error(extractFunctionErrorMessage(res.error, 'Could not parse CV.'));
  }
  const payload = res.data;
  if (!payload?.ok) {
    throw new Error(payload?.error || 'CV parsing did not complete.');
  }
}

export async function saveApplicationAssessmentOverride(
  applicationId: string,
  input: Omit<OverrideAssessmentInput, 'userId' | 'userName'>,
): Promise<void> {
  const supabase = getSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let userName: string | null = null;
  if (user?.id) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('full_name')
      .eq('id', user.id)
      .maybeSingle();
    userName = profile?.full_name ?? user.email ?? null;
  }

  const overridden = applyHumanAssessmentOverride({
    ...input,
    userId: user?.id ?? null,
    userName,
  });

  const { error } = await supabase
    .from('applications')
    .update({
      match_tier: overridden.match_tier,
      match_score: overridden.match_score,
      ai_assessment: overridden.ai_assessment,
    })
    .eq('id', applicationId);

  if (error) throw error;

  await supabase.from('activities').insert({
    subject_type: 'application',
    subject_id: applicationId,
    type: 'note',
    body: `Adjusted match assessment to ${overridden.match_tier}${
      overridden.match_score != null ? ` (${overridden.match_score}%)` : ''
    }.`,
    user_id: user?.id ?? null,
  });
}

export async function updateApplicationInterviewQuestions(
  applicationId: string,
  currentAssessment: ApplicationAiAssessment | null,
  questions: InterviewPrepQuestion[],
): Promise<void> {
  const supabase = getSupabase();
  const base =
    currentAssessment ??
    applicationAiAssessmentSchema.parse({
      version: 1,
      status: 'needs_manual_read',
      evaluated_at: new Date().toISOString(),
      model: 'human',
    });

  const cleaned = questions
    .map((q) => ({
      ...q,
      topic: q.topic.trim() || 'Follow-up',
      why_ask: q.why_ask.trim(),
      question: q.question.trim(),
    }))
    .filter((q) => q.question.length > 0);

  const { error } = await supabase
    .from('applications')
    .update({
      ai_assessment: {
        ...base,
        interview_questions: cleaned,
      },
    })
    .eq('id', applicationId);

  if (error) throw error;
}

export async function matchTalentPoolForVacancy(
  vacancyId: string,
  limit = 20,
): Promise<TalentPoolMatchRow[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase.rpc('match_talent_pool_for_vacancy', {
    p_vacancy_id: vacancyId,
    p_limit: limit,
  });
  if (error) throw error;
  return data ?? [];
}
