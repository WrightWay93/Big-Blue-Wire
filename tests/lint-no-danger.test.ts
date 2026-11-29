// S1 (lint guard): dangerouslySetInnerHTML is a lint error anywhere in the app.
import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'

const lint = async (code: string) => {
  const eslint = new ESLint()
  const [result] = await eslint.lintText(code, { filePath: 'src/components/Probe.tsx' })
  return result.messages.map((m) => m.ruleId)
}

describe('S1: no raw HTML from feeds', () => {
  it('flags dangerouslySetInnerHTML', async () => {
    const rules = await lint(
      'export const Probe = ({ t }: { t: string }) => <p dangerouslySetInnerHTML={{ __html: t }} />\n',
    )
    expect(rules).toContain('react/no-danger')
  })

  it('allows plain text rendering', async () => {
    const rules = await lint('export const Probe = ({ t }: { t: string }) => <p>{t}</p>\n')
    expect(rules).not.toContain('react/no-danger')
  })
})
