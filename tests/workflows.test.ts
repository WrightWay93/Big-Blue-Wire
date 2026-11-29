// S10 (supply chain): every GitHub workflow pins third-party Actions to a commit SHA,
// defaults to read-only permissions and never uses pull_request_target.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'

const dir = join(process.cwd(), '.github', 'workflows')
const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f))

type Step = { uses?: string }
type Job = { steps?: Step[]; uses?: string; permissions?: unknown }
type Workflow = { on?: unknown; permissions?: unknown; jobs?: Record<string, Job> }

const usesOf = (wf: Workflow) =>
  Object.values(wf.jobs ?? {}).flatMap((job) => [
    ...(job.uses ? [job.uses] : []),
    ...(job.steps ?? []).flatMap((s) => (s.uses ? [s.uses] : [])),
  ])

describe('S10: workflows', () => {
  it('has at least one workflow to check', () => {
    expect(files.length).toBeGreaterThan(0)
  })

  for (const file of files) {
    const text = readFileSync(join(dir, file), 'utf8')
    const wf = parse(text) as Workflow

    it(`${file}: defaults to permissions contents: read`, () => {
      expect(wf.permissions).toEqual({ contents: 'read' })
    })

    it(`${file}: never uses pull_request_target`, () => {
      expect(JSON.stringify(wf.on ?? '')).not.toContain('pull_request_target')
    })

    it(`${file}: pins every third-party Action to a 40-character commit SHA`, () => {
      const unpinned = usesOf(wf).filter(
        (u) => !u.startsWith('./') && !/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/.test(u),
      )
      expect(unpinned).toEqual([])
    })
  }
})

describe('S10: the pin check itself', () => {
  const pinned = (u: string) => /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/.test(u)
  it('rejects tags and branches, accepts SHAs', () => {
    expect(pinned('actions/checkout@v6')).toBe(false)
    expect(pinned('actions/checkout@main')).toBe(false)
    expect(pinned('actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1')).toBe(true)
  })
})
