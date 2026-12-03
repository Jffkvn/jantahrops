import { Building2 } from 'lucide-react';
import { Money } from '@/components/money';
import { NextActionDot } from './next-action-dot';
import type { LeadWithRelations } from './leads-api';

/** Compact card for the board column. Click opens the detail sheet. */
export function LeadCard({
  lead,
  onClick,
  draggable,
  onDragStart,
}: {
  lead: LeadWithRelations;
  onClick: () => void;
  draggable?: boolean;
  onDragStart?: (e: React.DragEvent) => void;
}) {
  return (
    <button
      className="w-full cursor-pointer rounded-xl border border-border bg-surface p-4 text-left shadow-card transition-all hover:border-border-strong hover:shadow-card-hover"
      draggable={draggable}
      onClick={onClick}
      onDragStart={onDragStart}
      type="button"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="truncate text-[15px] font-semibold text-ink">
          {lead.contact?.full_name ?? 'Unknown contact'}
        </span>
        <NextActionDot nextActionAt={lead.next_action_at} />
      </div>

      {lead.organisation && (
        <span className="mt-1 flex items-center gap-1.5 text-sm text-ink-secondary">
          <Building2 className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          <span className="truncate">{lead.organisation.name}</span>
        </span>
      )}

      <div className="mt-2.5 flex items-center justify-between">
        {lead.value_ugx > 0 ? (
          <Money className="text-sm font-semibold text-ink" compact value={BigInt(lead.value_ugx)} />
        ) : (
          <span className="text-xs text-ink-muted">No value</span>
        )}
        {lead.owner && (
          <span
            className="flex h-5 w-5 items-center justify-center rounded-full bg-primary-soft text-[10px] font-semibold text-primary"
            title={lead.owner.full_name}
          >
            {initials(lead.owner.full_name)}
          </span>
        )}
      </div>
    </button>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}
