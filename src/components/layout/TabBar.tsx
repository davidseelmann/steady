import { BarChart2, Home, Moon } from 'lucide-react'

export type MainTabId = 'hub' | 'sleep' | 'insights'

interface TabBarProps {
  activeTab: MainTabId
  onSelectTab: (tab: MainTabId) => void
}

const TABS: { id: MainTabId; label: string; icon: typeof Home }[] = [
  { id: 'hub', label: 'Today', icon: Home },
  { id: 'sleep', label: 'Sleep', icon: Moon },
  { id: 'insights', label: 'Insights', icon: BarChart2 },
]

export function TabBar({ activeTab, onSelectTab }: TabBarProps) {
  return (
    <nav className="ios-tab-bar" role="tablist" aria-label="Primary navigation">
      {TABS.map((tab) => {
        const Icon = tab.icon
        const isActive = activeTab === tab.id
        return (
          <button
            key={tab.id}
            id={`tab-bar-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-current={isActive ? 'page' : undefined}
            className={`ios-tab-item ${isActive ? 'active' : ''}`}
            onClick={() => onSelectTab(tab.id)}
          >
            <Icon size={21} strokeWidth={isActive ? 2.25 : 1.85} aria-hidden="true" />
            <span>{tab.label}</span>
          </button>
        )
      })}
    </nav>
  )
}
