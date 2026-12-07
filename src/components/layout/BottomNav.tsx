import { Calendar, Moon, Sun, TrendingUp } from 'lucide-react'

export type AppTab = 'today' | 'sleep' | 'progress' | 'insights' | 'settings'

interface BottomNavProps {
  activeTab: AppTab
  onSelectTab: (tab: AppTab) => void
}

export function BottomNav({ activeTab, onSelectTab }: BottomNavProps) {
  const items: { id: Exclude<AppTab, 'settings'>; label: string; icon: typeof Sun }[] = [
    { id: 'today', label: 'Today', icon: Sun },
    { id: 'sleep', label: 'Sleep', icon: Moon },
    { id: 'progress', label: 'Progress', icon: Calendar },
    { id: 'insights', label: 'Insights', icon: TrendingUp },
  ]

  return (
    <nav className="bottom-nav-wrap" aria-label="Primary navigation">
      <div className="bottom-nav">
        {items.map((item) => {
          const Icon = item.icon
          const isActive = activeTab === item.id
          return (
            <button
              key={item.id}
              id={`nav-tab-${item.id}`}
              type="button"
              className={`nav-tab ${isActive ? 'active' : ''}`}
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon size={20} strokeWidth={isActive ? 2.2 : 1.75} />
              <span>{item.label}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
