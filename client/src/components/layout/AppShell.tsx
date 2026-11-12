import { Link, NavLink, Outlet } from 'react-router-dom'

const navItems = [
  { to: '/shop', label: 'Workspace' },
  { to: '/history', label: 'History' },
  { to: '/preferences', label: 'Preferences' },
]

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-control px-3 py-1.5 text-sm transition-colors ${
    isActive ? 'bg-accent-soft text-accent-strong font-medium' : 'text-ink-soft hover:text-ink hover:bg-sunken'
  }`

export function AppShell() {
  return (
    <div className="flex min-h-svh flex-col">
      <header className="sticky top-0 z-40 border-b border-line/80 bg-canvas/90 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5" aria-label="AutoCart home">
            <img src="/favicon.svg" alt="" className="h-6 w-6" />
            <span className="hidden font-serif text-lg font-semibold tracking-tight min-[420px]:inline">
              AutoCart
            </span>
          </Link>
          <nav className="flex items-center gap-1" aria-label="Primary">
            {navItems.map((item) => (
              <NavLink key={item.to} to={item.to} className={navLinkClass}>
                {item.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="border-t border-line py-6">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-4 text-xs text-ink-muted sm:px-6">
          <span className="font-serif italic">AutoCart — Your intent. Its intelligence. Your approval.</span>
          <span>
            Product discovery by Channel3 · Payments by PayPal <span className="text-ink-faint">(Sandbox)</span>
          </span>
        </div>
      </footer>
    </div>
  )
}
