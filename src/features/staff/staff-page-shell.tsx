import { useState, type ReactNode } from 'react'
import { PageHeader } from '@/components/common/page-header'
import { ViewSwitch } from '@/components/common/view-switch'
import { StaffRibbonStats, type StaffRibbonData } from './staff-ribbon-stats'

/** Shared premium shell for every dedicated Staff Module page. */
export function StaffPageShell({
  title,
  description,
  ribbon,
  ribbonLoading = false,
  ribbonOverride,
  actions,
  defaultViewMode = 'cards',
  showViewSwitch = true,
  children,
}: {
  title: string
  description: string
  ribbon: StaffRibbonData
  ribbonLoading?: boolean
  ribbonOverride?: ReactNode
  actions?: ReactNode
  defaultViewMode?: 'cards' | 'table'
  showViewSwitch?: boolean
  children: (view: { viewMode: 'cards' | 'table'; setViewMode: (mode: 'cards' | 'table') => void }) => ReactNode
}) {
  const [viewMode, setViewMode] = useState<'cards' | 'table'>(defaultViewMode)

  return (
    <div className="animate-fade-in space-y-4 pb-20">
      <PageHeader eyebrow="Staffs Mgt" title={title} description={description}>
        {actions}
        {showViewSwitch && <ViewSwitch value={viewMode} onChange={setViewMode} />}
      </PageHeader>
      {ribbonOverride ?? <StaffRibbonStats data={ribbon} loading={ribbonLoading} />}
      <div className="space-y-3">{children({ viewMode, setViewMode })}</div>
    </div>
  )
}
