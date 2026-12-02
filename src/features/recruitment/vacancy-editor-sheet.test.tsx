import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { VacancyEditorForm } from './vacancy-editor-page';
import { formatForwardingEmails, parseForwardingEmails } from './recruitment-meta';
import type { VacancyWithRelations } from './recruitment-api';

const { api, hooks } = vi.hoisted(() => ({
  api: { listOrganisations: vi.fn(() => Promise.resolve([])) },
  hooks: {
    useVacancy: vi.fn(() => ({ data: null, isLoading: false })),
    useCreateVacancy: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
    useUpdateVacancy: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
  },
}));

vi.mock('@/features/finance/finance-api', () => ({
  listOrganisations: () => api.listOrganisations(),
}));

vi.mock('./use-recruitment', () => hooks);

function renderEditor(ui: React.ReactElement) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('slug generation and collision handling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hooks.useCreateVacancy.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
  });

  it('surfaces a clear error on a slug collision (unique violation from the api)', async () => {
    const mutateAsync = vi.fn(() =>
      Promise.reject(Object.assign(new Error('duplicate'), { code: '23505' })),
    );
    hooks.useCreateVacancy.mockReturnValue({ mutateAsync, isPending: false });

    renderEditor(<VacancyEditorForm />);

    fireEvent.change(screen.getByPlaceholderText('Senior React Engineer'), {
      target: { value: 'Frontend Engineer' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create vacancy/i }));

    await waitFor(() => {
      expect(screen.getByText(/already exists/i)).toBeInTheDocument();
    });
  });

  it('clears the collision error on the next successful submit', async () => {
    let failOnce = true;
    const mutateAsync = vi.fn(() => {
      if (failOnce) {
        failOnce = false;
        return Promise.reject(Object.assign(new Error('duplicate'), { code: '23505' }));
      }
      return Promise.resolve({ id: 'new-id' });
    });
    hooks.useCreateVacancy.mockReturnValue({ mutateAsync, isPending: false });

    renderEditor(<VacancyEditorForm />);

    fireEvent.change(screen.getByPlaceholderText('Senior React Engineer'), {
      target: { value: 'Frontend Engineer' },
    });
    const submit = screen.getByRole('button', { name: /create vacancy/i });

    fireEvent.click(submit);
    await waitFor(() => expect(screen.getByText(/already exists/i)).toBeInTheDocument());

    fireEvent.click(submit);
    await waitFor(() => expect(screen.queryByText(/already exists/i)).toBeNull());
  });
});

describe('vacancy application forwarding emails', () => {
  it('parses comma/semicolon-separated emails, deduplicates, and flags invalid entries', () => {
    const parsed = parseForwardingEmails(
      'HR.Lead@Egypro.com, ops@egypro.com; hr.lead@egypro.com, not-an-email',
    );
    expect(parsed.valid).toEqual(['hr.lead@egypro.com', 'ops@egypro.com']);
    expect(parsed.invalid).toEqual(['not-an-email']);
    expect(formatForwardingEmails(parsed.valid)).toBe('hr.lead@egypro.com, ops@egypro.com');
  });

  it('validates forwarding emails and submits normalized array on create', async () => {
    const mutateAsync = vi.fn(() => Promise.resolve({ id: 'new-id' }));
    hooks.useCreateVacancy.mockReturnValue({ mutateAsync, isPending: false });

    renderEditor(<VacancyEditorForm />);

    fireEvent.change(screen.getByPlaceholderText('Senior React Engineer'), {
      target: { value: 'HR Assistant' },
    });

    fireEvent.click(screen.getByRole('button', { name: /ai & forwarding/i }));

    const forwardingInput = screen.getByLabelText(/also deliver applications to/i);
    fireEvent.change(forwardingInput, { target: { value: 'bad-email, hr@client.com' } });
    fireEvent.click(screen.getByRole('button', { name: /create vacancy/i }));

    await waitFor(() => {
      expect(screen.getByText(/invalid email address/i)).toBeInTheDocument();
    });
    expect(mutateAsync).not.toHaveBeenCalled();

    fireEvent.change(forwardingInput, { target: { value: 'HR@Client.com, hiring@client.com' } });
    fireEvent.click(screen.getByRole('button', { name: /create vacancy/i }));

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'HR Assistant',
        forwardingEmails: ['hr@client.com', 'hiring@client.com'],
      }),
    );
  });
});

describe('VacancyEditorForm inline question edit, reorder, and status updates', () => {
  it('allows editing and reordering screening questions and changing status on an existing vacancy', async () => {
    const user = userEvent.setup();
    const updateMutateAsync = vi.fn(() => Promise.resolve());
    hooks.useUpdateVacancy.mockReturnValue({ mutateAsync: updateMutateAsync, isPending: false });

    const existingVacancy: VacancyWithRelations = {
      id: 'vac-1',
      title: 'HR Assistant',
      slug: 'hr-assistant',
      organisation_id: 'org-1',
      summary: 'Support HR operations.',
      description: 'Role description',
      requirements: 'Degree in HR',
      recruiter_context: '0-2 years experience',
      forwarding_emails: ['admin_ug@egypro.com'],
      location: 'Kampala, Uganda',
      employment_type: 'full_time',
      salary_min_ugx: 2000000,
      salary_max_ugx: 5000000,
      is_public: true,
      published_at: '2026-11-17T09:27:50Z',
      closes_at: '2026-11-23',
      status: 'closed',
      owner_id: null,
      created_by: null,
      created_at: '2026-11-17T09:27:50Z',
      updated_at: '2026-11-20T10:39:02Z',
      screening_questions: [
        { id: 'q1', question: 'Where are you located?', type: 'text', required: true },
        { id: 'q2', question: 'Years of HR experience?', type: 'number', required: true },
      ],
      organisation: { id: 'org-1', name: 'Egypro East Africa (Uganda)' },
      owner: null,
      applications: [{ count: 129 }],
    };

    const onSaved = vi.fn();
    renderEditor(<VacancyEditorForm onSaved={onSaved} vacancy={existingVacancy} />);

    // Displays client organisation immediately without waiting for search
    expect(screen.getByText('Egypro East Africa (Uganda)')).toBeInTheDocument();

    // Change status from Closed to Open
    await user.click(screen.getByRole('button', { name: /open \(live on jantahr\.com\)/i }));

    // Switch to Screening Questions tab, edit Q1, and move Q2 above Q1
    await user.click(screen.getByRole('button', { name: /screening questions/i }));
    await user.click(screen.getByRole('button', { name: 'Edit question 1' }));

    const editInput = screen.getByLabelText('Edit question 1 text');
    await user.clear(editInput);
    await user.type(editInput, 'Are you currently in Kampala?');
    await user.click(screen.getByRole('button', { name: 'Save question' }));

    await user.click(screen.getByRole('button', { name: 'Move question 2 up' }));

    await user.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() => expect(updateMutateAsync).toHaveBeenCalledTimes(1));
    expect(updateMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'open',
        isPublic: true,
        screeningQuestions: [
          expect.objectContaining({ id: 'q2', question: 'Years of HR experience?' }),
          expect.objectContaining({ id: 'q1', question: 'Are you currently in Kampala?' }),
        ],
      }),
    );
    expect(onSaved).toHaveBeenCalledWith('vac-1');
  });
});
