import { CalendarRange, Compass, Moon, SlidersHorizontal, Sparkles } from 'lucide-react'

export type AppTab = 'today' | 'sleep' | 'progress' | 'insights' | 'settings'

interface BottomNavProps {
  activeTab: AppTab
  onSelectTab: (tab: AppTab) => void
}

export function BottomNav({ activeTab, onSelectTab }: BottomNavProps) {
  const items: { id: AppTab; label: string; icon: typeof Compass }[] = [
    { id: 'today', label: 'Today', icon: Compass },
    { id: 'sleep', label: 'Sleep', icon: Moon },
    { id: 'progress', label: 'Progress', icon: CalendarRange },
    { id: 'insights', label: 'Insights', icon: Sparkles },
    { id: 'settings', label: 'Settings', icon: SlidersHorizontal },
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
              <span className="nav-tab-icon-pill">
                <Icon size={20} strokeWidth={isActive ? 2.3 : 1.9} />
              </span>
              <span>{item.label}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
