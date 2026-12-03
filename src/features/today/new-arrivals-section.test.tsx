import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { NewArrivalsSection } from './new-arrivals-section';
import { leadLabel, type Arrival } from './new-arrivals-api';

const { hooks } = vi.hoisted(() => ({
  hooks: { useNewArrivals: vi.fn(), useMarkReviewed: vi.fn() },
}));
vi.mock('./use-new-arrivals', () => hooks);
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const arrivals: Arrival[] = [
  {
    kind: 'lead',
    id: 'l1',
    name: 'Kev Odhis',
    detail: 'Enquiry · HR consulting',
    createdAt: new Date().toISOString(),
  },
  {
    kind: 'application',
    id: 'a1',
    name: 'Jane Namuli',
    detail: 'Application · Payroll Officer',
    createdAt: new Date().toISOString(),
    vacancyId: 'v1',
    candidateId: 'c1',
  },
  {
    kind: 'candidate',
    id: 'c2',
    name: 'Patricia Amongin',
    detail: 'Talent pool · Human Resource Officer',
    createdAt: new Date().toISOString(),
  },
];

function renderSection(onOpenLead = vi.fn(), onOpenCandidate = vi.fn()) {
  render(
    <MemoryRouter>
      <NewArrivalsSection onOpenCandidate={onOpenCandidate} onOpenLead={onOpenLead} />
    </MemoryRouter>,
  );
  return { onOpenLead, onOpenCandidate };
}

describe('NewArrivalsSection', () => {
  const mutateAsync = vi.fn(() => Promise.resolve());
  beforeEach(() => {
    vi.clearAllMocks();
    hooks.useMarkReviewed.mockReturnValue({ mutateAsync, isPending: false });
  });

  it('renders nothing when the queue is empty', () => {
    hooks.useNewArrivals.mockReturnValue({ data: [] });
    const { container } = render(
      <MemoryRouter>
        <NewArrivalsSection onOpenLead={vi.fn()} />
      </MemoryRouter>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('lists arrivals, opens a lead or candidate in place, and marks one or all reviewed', () => {
    hooks.useNewArrivals.mockReturnValue({ data: arrivals });
    const { onOpenLead, onOpenCandidate } = renderSection();

    expect(screen.getByText('New from the website')).toBeInTheDocument();
    expect(screen.getByText('Application · Payroll Officer', { exact: false })).toBeInTheDocument();

    fireEvent.click(screen.getByText('Kev Odhis'));
    expect(onOpenLead).toHaveBeenCalledWith('l1');

    fireEvent.click(screen.getByText('Patricia Amongin'));
    expect(onOpenCandidate).toHaveBeenCalledWith('c2', arrivals[2]);

    fireEvent.click(screen.getByLabelText('Mark Jane Namuli as reviewed'));
    expect(mutateAsync).toHaveBeenCalledWith([arrivals[1]]);

    fireEvent.click(screen.getByRole('button', { name: /Mark all reviewed/ }));
    expect(mutateAsync).toHaveBeenCalledWith(arrivals);
  });
});

describe('leadLabel', () => {
  it('names website lead types', () => {
    expect(leadLabel('Website (ai_training) /ai-training')).toBe('AI training registration');
    expect(leadLabel('Website (contact) /contact')).toBe('Enquiry');
    expect(leadLabel(null)).toBe('Lead');
  });
});
