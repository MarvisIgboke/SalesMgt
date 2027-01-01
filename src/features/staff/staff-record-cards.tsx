import type { ReactNode } from 'react'
import {
  Bell,
  Building2,
  CalendarDays,
  Eye,
  Hash,
  HelpCircle,
  IdCard,
  ListChecks,
  Mail,
  Megaphone,
  MessagesSquare,
  Package,
  Paperclip,
  Phone,
  User,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { CardActions, type CardAction } from '@/components/common/card-actions'
import { StatusBadge } from '@/components/common/status-badge'
import { EngagementDocumentList } from '@/features/staff/engagement-document-picker'
import type { EngagementDocument, StaffMember } from '@/lib/api/endpoints/staff'
import type { Department } from '@/lib/api/endpoints/departments'
import { cn, formatDateTime, formatNumber } from '@/lib/utils'

/* ------------------------------------------------------------------ */
/* Shared premium primitives                                            */
/* ------------------------------------------------------------------ */

type Tone = 'primary' | 'success' | 'info' | 'warning' | 'destructive'

const TONE_TILE: Record<Tone, string> = {
  primary: 'from-primary to-primary/55 text-primary-foreground shadow-primary/30',
  success: 'from-success to-success/55 text-success-foreground shadow-success/30',
  info: 'from-info to-info/55 text-info-foreground shadow-info/30',
  warning: 'from-warning to-warning/55 text-warning-foreground shadow-warning/30',
  destructive: 'from-destructive to-destructive/55 text-destructive-foreground shadow-destructive/30',
}

/** Elevated card surface with gradient hairline, ambient glow and hover lift. */
export function PremiumCardShell({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'group relative flex min-w-0 animate-slide-up flex-col overflow-hidden rounded-2xl border border-border/60 bg-card shadow-card transition-all duration-300 ease-out',
        'hover:-translate-y-1 hover:border-primary/40 hover:shadow-card-hover',
        className,
      )}
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-primary/10 to-transparent" />
      <div aria-hidden="true" className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-primary via-primary/50 to-transparent" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-16 -top-16 h-44 w-44 rounded-full bg-primary/15 opacity-0 blur-3xl transition-opacity duration-500 group-hover:opacity-100"
      />
      <div className="relative flex min-w-0 flex-1 flex-col">{children}</div>
    </div>
  )
}

/** Gradient icon tile used in card headers. */
export function PremiumIconTile({
  icon: Icon,
  tone = 'primary',
  size = 'md',
  className,
}: {
  icon: LucideIcon
  tone?: Tone
  size?: 'md' | 'lg'
  className?: string
}) {
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center bg-gradient-to-br shadow-lg',
        size === 'lg' ? 'h-12 w-12 rounded-2xl' : 'h-10 w-10 rounded-xl',
        TONE_TILE[tone],
        className,
      )}
    >
      <Icon className={size === 'lg' ? 'h-5 w-5' : 'h-4 w-4'} />
    </span>
  )
}

/** Compact labelled metric tile for counts and totals. */
export function PremiumMetricTile({
  icon: Icon,
  label,
  value,
  tone = 'text-foreground',
}: {
  icon: LucideIcon
  label: string
  value: ReactNode
  tone?: string
}) {
  return (
    <div className="relative overflow-hidden rounded-xl border border-border/50 bg-surface-sunken/50 px-3 py-2.5 transition-colors duration-300 group-hover:border-border/70">
      <Icon aria-hidden="true" className="pointer-events-none absolute -bottom-2 -right-2 h-11 w-11 text-primary/10" />
      <p className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
        <Icon className="h-3 w-3" />
        {label}
      </p>
      <p className={cn('relative mt-1.5 font-mono text-lg font-bold leading-none tracking-tight', tone)}>{value}</p>
    </div>
  )
}

/** Icon + label + value tile used for staff attributes. */
export function PremiumInfoTile({
  icon: Icon,
  label,
  value,
  mono = false,
  tone,
  className,
}: {
  icon: LucideIcon
  label: string
  value: ReactNode
  mono?: boolean
  tone?: string
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex min-w-0 items-center gap-2.5 rounded-xl border border-border/50 bg-surface-sunken/50 px-2.5 py-2 transition-colors duration-300 hover:border-primary/30 hover:bg-primary/5',
        className,
      )}
    >
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="h-3.5 w-3.5" />
      </span>
      <div className="min-w-0">
        <p className="font-mono text-[8.5px] uppercase leading-tight tracking-wider text-muted-foreground">{label}</p>
        <p
          className={cn('mt-0.5 truncate text-[11px] font-semibold leading-tight text-foreground', mono && 'font-mono', tone)}
          title={typeof value === 'string' ? value : undefined}
        >
          {value}
        </p>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Generic record card (Departments / Engagement / Tasks fallback)      */
/* ------------------------------------------------------------------ */

export interface PremiumRecordCardField {
  label: string
  value: ReactNode
  mono?: boolean
  tone?: string
  span?: 1 | 2
  icon?: LucideIcon
}

export interface PremiumRecordCardProps {
  title: ReactNode
  subtitle?: ReactNode
  meta?: ReactNode
  fields?: PremiumRecordCardField[]
  actions?: ReactNode
  avatar?: ReactNode
  leading?: ReactNode
  className?: string
}

/** Premium record card used by list card views across the Staff module. */
export function PremiumRecordCard({
  title,
  subtitle,
  meta,
  fields = [],
  actions,
  avatar,
  leading,
  className,
}: PremiumRecordCardProps) {
  return (
    <PremiumCardShell className={className}>
      <div className="flex items-start justify-between gap-2 px-4 pt-4">
        <div className="flex min-w-0 items-center gap-3">
          {avatar ?? leading}
          <div className="min-w-0">
            <div className="min-w-0 text-sm font-bold tracking-tight text-foreground">{title}</div>
            {subtitle ? <div className="mt-0.5 truncate text-[11px] text-muted-foreground">{subtitle}</div> : null}
          </div>
        </div>
        {meta ? <div className="shrink-0">{meta}</div> : null}
      </div>

      {fields.length > 0 && (
        <dl className="mt-3 grid grid-cols-2 gap-2 px-4">
          {fields.map((field, index) => (
            <div
              key={`${field.label}-${index}`}
              className={cn(
                'min-w-0 rounded-xl border border-border/50 bg-surface-sunken/50 px-2.5 py-2',
                field.span === 2 && 'col-span-2',
              )}
            >
              <dt className="font-mono text-[8.5px] uppercase tracking-wider text-muted-foreground">{field.label}</dt>
              <dd className={cn('mt-0.5 text-[11px] font-medium leading-relaxed text-foreground', field.mono && 'font-mono', field.tone)}>
                {field.value}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {actions ? (
        <div className="mt-auto px-4 pt-4">
          <div className="flex items-center justify-end gap-2 border-t border-border/60 py-3">{actions}</div>
        </div>
      ) : (
        <div className="h-4" aria-hidden="true" />
      )}
    </PremiumCardShell>
  )
}

/* ------------------------------------------------------------------ */
/* Staff directory card                                                 */
/* ------------------------------------------------------------------ */

export interface StaffDirectoryCardProps {
  member: StaffMember
  onOpen: () => void
  actions: CardAction[]
}

function staffInitials(name: string): string {
  const initials = name
    .split(' ')
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
  return (initials || '?').toUpperCase()
}

/** High-premium staff profile card for the Staff list tab. */
export function StaffDirectoryCard({ member, onOpen, actions }: StaffDirectoryCardProps) {
  const roles = member.roles.length > 0 ? member.roles : ['No role']
  const visibleRoles = roles.slice(0, 2)
  const extraRoles = roles.length - visibleRoles.length
  const sexLabel = member.sex ? member.sex.charAt(0).toUpperCase() + member.sex.slice(1) : '—'

  return (
    <PremiumCardShell>
      <div className="relative h-16 shrink-0 overflow-hidden bg-gradient-to-r from-primary/30 via-primary/10 to-transparent">
        <div aria-hidden="true" className="absolute inset-0 bg-grid-fade" />
        <div aria-hidden="true" className="absolute inset-0 bg-glass-shine" />
        <div className="absolute right-3 top-3">
          <StatusBadge status={member.is_active ? 'active' : 'inactive'} />
        </div>
      </div>

      <div className="flex flex-1 flex-col px-4 pb-4">
        <Avatar className="-mt-8 h-16 w-16 rounded-2xl border-4 border-card shadow-card">
          {member.avatar_url ? <AvatarImage src={member.avatar_url} alt={member.name} className="rounded-2xl" /> : null}
          <AvatarFallback className="rounded-2xl bg-gradient-to-br from-primary to-primary/60 text-base font-bold text-primary-foreground">
            {staffInitials(member.name)}
          </AvatarFallback>
        </Avatar>

        <button
          type="button"
          onClick={onOpen}
          className="mt-2 block max-w-full truncate text-left text-[15px] font-bold tracking-tight text-foreground underline-offset-2 transition-colors hover:text-primary hover:underline"
        >
          {member.name}
        </button>
        <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <Mail className="h-3 w-3 shrink-0" />
          <span className="truncate">{member.email}</span>
        </p>

        <div className="mt-2 flex flex-wrap gap-1">
          {visibleRoles.map((role) => (
            <span
              key={role}
              className="rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-primary"
            >
              {role}
            </span>
          ))}
          {extraRoles > 0 ? (
            <span className="rounded-full border border-border/60 bg-surface-sunken px-2 py-0.5 font-mono text-[9px] font-bold text-muted-foreground">
              +{extraRoles}
            </span>
          ) : null}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <PremiumInfoTile icon={Building2} label="Department" value={member.department ?? 'Unassigned'} />
          <PremiumInfoTile icon={Phone} label="Phone" value={member.phone ?? '—'} mono />
          <PremiumInfoTile icon={User} label="Sex" value={sexLabel} />
          <PremiumInfoTile
            icon={IdCard}
            label="Passport"
            value={member.avatar_url ? 'Uploaded' : 'Missing'}
            tone={member.avatar_url ? 'text-success' : 'text-warning'}
          />
        </div>

        <div className="mt-auto pt-4">
          <div className="flex items-center gap-2 border-t border-border/60 pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 flex-1 gap-1.5 rounded-xl text-xs font-semibold transition-colors hover:border-primary/50 hover:bg-primary/5 hover:text-primary"
              onClick={onOpen}
            >
              <Eye className="h-3.5 w-3.5" />
              View profile
            </Button>
            <CardActions iconOnly actions={actions} />
          </div>
        </div>
      </div>
    </PremiumCardShell>
  )
}

/* ------------------------------------------------------------------ */
/* Department card                                                      */
/* ------------------------------------------------------------------ */

export interface DepartmentRecordCardProps {
  department: Department
  onViewStaff: () => void
  actions: CardAction[]
}

/** High-premium department card with staff/product metric tiles. */
export function DepartmentRecordCard({ department, onViewStaff, actions }: DepartmentRecordCardProps) {
  return (
    <PremiumCardShell>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start gap-3">
          <PremiumIconTile icon={Building2} tone="primary" size="lg" />
          <div className="min-w-0 flex-1">
            <h4 className="truncate text-[15px] font-bold tracking-tight text-foreground">{department.name}</h4>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {department.code ? (
                <span className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-surface-sunken/70 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
                  <Hash className="h-2.5 w-2.5" />
                  {department.code}
                </span>
              ) : null}
              <StatusBadge status={department.is_active ? 'active' : 'inactive'} />
            </div>
          </div>
        </div>

        <p className="mt-3 line-clamp-2 min-h-10 text-xs leading-relaxed text-muted-foreground">
          {department.description?.trim() ? department.description : 'No description provided for this department.'}
        </p>

        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <PremiumMetricTile icon={Users} label="Staff" value={formatNumber(department.staff_count ?? 0)} tone="text-info" />
          <PremiumMetricTile icon={Package} label="Products" value={formatNumber(department.products_count ?? 0)} tone="text-primary" />
        </div>

        <div className="mt-auto pt-4">
          <div className="flex items-center gap-2 border-t border-border/60 pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 flex-1 gap-1.5 rounded-xl text-xs font-semibold transition-colors hover:border-primary/50 hover:bg-primary/5 hover:text-primary"
              onClick={onViewStaff}
            >
              <Users className="h-3.5 w-3.5" />
              View staff
            </Button>
            <CardActions iconOnly actions={actions} />
          </div>
        </div>
      </div>
    </PremiumCardShell>
  )
}

/* ------------------------------------------------------------------ */
/* Engagement card                                                      */
/* ------------------------------------------------------------------ */

export interface EngagementCardItem {
  id: string
  kind: string
  title: string
  body: string
  who: string
  status: string
  date: string
  documents?: EngagementDocument[]
  taskId: number | null
}

interface KindStyle {
  icon: LucideIcon
  tile: string
  chip: string
}

const ENGAGEMENT_KIND_STYLES: Record<string, KindStyle> = {
  Announcement: {
    icon: Megaphone,
    tile: 'from-primary to-primary/55 text-primary-foreground shadow-primary/30',
    chip: 'border-primary/25 bg-primary/10 text-primary',
  },
  Query: {
    icon: HelpCircle,
    tile: 'from-warning to-warning/55 text-warning-foreground shadow-warning/30',
    chip: 'border-warning/30 bg-warning/10 text-warning',
  },
  Task: {
    icon: ListChecks,
    tile: 'from-success to-success/55 text-success-foreground shadow-success/30',
    chip: 'border-success/30 bg-success/10 text-success',
  },
  Comment: {
    icon: MessagesSquare,
    tile: 'from-info to-info/55 text-info-foreground shadow-info/30',
    chip: 'border-info/30 bg-info/10 text-info',
  },
}

const DEFAULT_KIND_STYLE: KindStyle = {
  icon: Bell,
  tile: 'from-primary to-primary/55 text-primary-foreground shadow-primary/30',
  chip: 'border-primary/25 bg-primary/10 text-primary',
}

/** High-premium engagement record card (announcements, queries, tasks, comments). */
export function EngagementRecordCard({
  item,
  onOpenTask,
  onOpen,
}: {
  item: EngagementCardItem
  onOpenTask?: (taskId: number) => void
  onOpen?: (item: EngagementCardItem) => void
}) {
  const style = ENGAGEMENT_KIND_STYLES[item.kind] ?? DEFAULT_KIND_STYLE
  const KindIcon = style.icon

  return (
    <PremiumCardShell className={onOpen ? 'cursor-pointer' : undefined}>
      <div
        className="flex flex-1 flex-col p-4"
        role={onOpen ? 'button' : undefined}
        tabIndex={onOpen ? 0 : undefined}
        onClick={onOpen ? () => onOpen(item) : undefined}
        onKeyDown={onOpen ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(item) } } : undefined}
      >
        <div className="flex items-start gap-3">
          <span
            className={cn(
              'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br shadow-lg',
              style.tile,
            )}
          >
            <KindIcon className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider',
                  style.chip,
                )}
              >
                <KindIcon className="h-3 w-3" />
                {item.kind}
              </span>
              {item.status ? <StatusBadge status={item.status} /> : null}
            </div>

            {item.taskId != null ? (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onOpenTask?.(item.taskId as number) }}
                className="mt-1.5 block max-w-full truncate text-left text-[15px] font-bold leading-snug tracking-tight text-foreground underline-offset-2 transition-colors hover:text-primary hover:underline"
              >
                {item.title}
              </button>
            ) : (
              <h4 className="mt-1.5 truncate text-[15px] font-bold leading-snug tracking-tight text-foreground underline-offset-2 transition-colors group-hover:text-primary group-hover:underline" title={item.title}>
                {item.title}
              </h4>
            )}

            <p className="mt-1 flex min-w-0 items-center gap-1.5 text-[10px] text-muted-foreground">
              {item.who ? (
                <>
                  <User className="h-3 w-3 shrink-0" />
                  <span className="truncate">{item.who}</span>
                </>
              ) : null}
              {item.who && item.date ? <span aria-hidden="true">·</span> : null}
              {item.date ? (
                <>
                  <CalendarDays className="h-3 w-3 shrink-0" />
                  <span className="shrink-0">{formatDateTime(item.date)}</span>
                </>
              ) : null}
            </p>
          </div>
        </div>

        {item.body ? (
          <p className="mt-3 line-clamp-3 rounded-xl border border-border/50 bg-surface-sunken/50 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
            {item.body}
          </p>
        ) : null}

        {item.documents && item.documents.length > 0 ? (
          <div className="mt-3 rounded-xl border border-border/50 bg-surface-sunken/40 p-2.5">
            <p className="mb-1.5 flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
              <Paperclip className="h-3 w-3" />
              Attachments · {item.documents.length}
            </p>
            <EngagementDocumentList documents={item.documents} />
          </div>
        ) : null}

        <div className="mt-auto flex items-center gap-2 pt-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 flex-1 gap-1.5 rounded-xl text-xs font-semibold transition-colors hover:border-primary/50 hover:bg-primary/5 hover:text-primary"
            onClick={(e) => { e.stopPropagation(); onOpen?.(item) }}
          >
            <Eye className="h-3.5 w-3.5" />
            View details
          </Button>
          {item.taskId != null ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 rounded-xl text-xs font-semibold transition-colors hover:border-primary/50 hover:bg-primary/5 hover:text-primary"
              onClick={(e) => { e.stopPropagation(); onOpenTask?.(item.taskId as number) }}
            >
              <ListChecks className="h-3.5 w-3.5" />
              Open task
            </Button>
          ) : null}
        </div>
      </div>
    </PremiumCardShell>
  )
}
