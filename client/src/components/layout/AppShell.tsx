import { Link, NavLink, Outlet } from 'react-router-dom'

/** GitHub octocat mark (Octicons, MIT). Inherits currentColor. */
function GitHubMark(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden {...props}>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  )
}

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
      <header className="sticky top-0 z-40 border-b border-line/50 bg-canvas/50 backdrop-blur-sm">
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

      <footer className="border-t border-line py-8">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-3 px-4 text-center sm:px-6">
          <div>
            <p className="font-serif text-lg font-semibold tracking-tight">AutoCart</p>
            <p className="mt-1 text-xs text-ink-muted">Your intent. Its intelligence. Your approval.</p>
          </div>
          <p className="text-xs text-ink-muted">
            Crafted by <span className="font-medium text-ink-soft">Niharika Aaswani</span>
            {' · '}
            <a
              href="https://github.com/niharika-278/auto-cart"
              target="_blank"
              rel="noreferrer noopener"
              aria-label="AutoCart on GitHub"
              className="inline-flex items-center gap-1 align-[-3px] text-ink-soft transition-colors hover:text-cta"
            >
              <GitHubMark className="h-4 w-4" />
            </a>
          </p>
          <p className="text-[11px] text-ink-faint">
            Product discovery by Channel3 · Payments by PayPal <span>(Sandbox)</span>
          </p>
        </div>
      </footer>
    </div>
  )
}
