import type { ReactNode } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';

export const input = 'w-full min-w-0 rounded-lg border border-border-muted bg-bg-sidebar px-3 py-2 text-[13px] leading-5 text-text-primary outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20';
export const button = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-muted px-3 py-2 text-xs font-medium text-text-primary hover:bg-bg-item-active disabled:opacity-40';
export const primary = 'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-40';
export const quiet = 'inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-medium text-text-secondary hover:text-text-primary hover:bg-bg-item-active disabled:opacity-40';
export const muted = 'text-xs leading-relaxed text-text-secondary';

export function Disclosure({icon: Icon, label, children, info}: {
    icon: LucideIcon; label: string; children: ReactNode; info?: string;
}) {
    return <details className="group border-t border-border-muted">
        <summary className="flex cursor-pointer list-none items-center gap-2.5 py-3.5 text-[13px] font-medium">
            <Icon size={15} className="shrink-0 text-text-secondary" />{label}
            <span className="ml-auto truncate text-xs font-normal text-text-secondary">{info}</span>
            <ChevronDown size={15} className="shrink-0 text-text-secondary transition-transform group-open:rotate-180" />
        </summary>
        <div className="space-y-3 pb-4 text-[13px]">{children}</div>
    </details>;
}

export function Switch({label, checked, change, compact}: {
    label: string; checked: boolean; change: (next: boolean) => void; compact?: boolean;
}) {
    return <button type="button" role="switch" aria-checked={checked} aria-label={label}
        onClick={() => change(!checked)}
        className={'flex items-center justify-between gap-2 text-[13px] font-medium disabled:opacity-50 ' + (compact ? '' : 'w-full py-1')}>
        <span className={compact ? muted : 'text-left'}>{compact ? checked ? 'On' : 'Off' : label}</span>
        <span className={'flex h-5 w-9 shrink-0 rounded-full p-0.5 transition-colors ' + (checked ? 'bg-blue-600' : 'bg-bg-toggle-switch')}>
            <span className={'size-4 rounded-full bg-white shadow transition-transform ' + (checked ? 'translate-x-4' : '')} />
        </span>
    </button>;
}
