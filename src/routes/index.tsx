import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/')({ component: Placeholder })

// Step 1 placeholder. The real front (PROJECT_START §6.4) arrives in Step 5,
// and its copy moves to src/lib/copy.ts in Step 2.
function Placeholder() {
  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col justify-center px-4 py-16">
      <div className="bg-navy px-6 py-10 text-on-navy">
        <p className="font-display text-sm font-semibold uppercase tracking-widest text-red-on-navy">
          Unofficial desk
        </p>
        <h1 className="mt-2 font-display text-5xl font-bold uppercase leading-none">
          Big Blue Wire — rebuilding
        </h1>
      </div>
      <p className="mt-6 text-muted">
        An unofficial Giants desk. Not the Giants, the NFL or any network.
      </p>
    </main>
  )
}
