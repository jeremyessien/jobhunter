import type { RawJob } from '../types'
import type { AdapterCtx, SourceAdapter } from './types'

type LeverPosting = {
  id: string
  text: string
  createdAt?: number
  categories?: { location?: string }
  workplaceType?: string
  descriptionPlain?: string
  lists?: { text: string; content: string }[]
  additionalPlain?: string
  hostedUrl: string
  salaryRange?: { min?: number; max?: number; currency?: string }
}

const stripTags = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()

const renderDescription = (p: LeverPosting) =>
  [p.descriptionPlain, ...(p.lists ?? []).map((l) => `${l.text}: ${stripTags(l.content)}`), p.additionalPlain]
    .filter(Boolean)
    .join('\n\n')

const renderSalary = (r?: LeverPosting['salaryRange']) => {
  if (r?.min == null && r?.max == null) return undefined
  const bounds = [r?.min, r?.max].filter((n): n is number => n != null)
  return `${r?.currency ? r.currency + ' ' : ''}${bounds.map((n) => n.toLocaleString('en-US')).join('-')}`
}

export const leverAdapter: SourceAdapter = {
  name: 'lever',
  async fetchJobs(ctx: AdapterCtx): Promise<RawJob[]> {
    const rs = await ctx.db.execute("SELECT slug, name FROM companies WHERE ats='lever'")
    const jobs: RawJob[] = []
    for (const row of rs.rows) {
      const slug = row.slug as string
      try {
        const data = (await ctx.fetchJson(`https://api.lever.co/v0/postings/${slug}?mode=json`)) as LeverPosting[]
        for (const p of data) {
          jobs.push({
            externalId: p.id,
            title: p.text,
            company: (row.name as string | null) ?? slug,
            location: p.categories?.location,
            remote: p.workplaceType === 'remote' || /remote/i.test(p.categories?.location ?? ''),
            salary: renderSalary(p.salaryRange),
            description: renderDescription(p),
            applyUrl: p.hostedUrl,
            source: 'lever',
            atsFamily: 'lever',
            postedAt: p.createdAt ? new Date(p.createdAt).toISOString() : undefined,
          })
        }
        await ctx.db.execute({
          sql: "UPDATE companies SET last_seen=datetime('now') WHERE ats='lever' AND slug=?",
          args: [slug],
        })
      } catch (err) {
        console.error(`lever ${slug} failed: ${String(err)}`)
        continue
      }
    }
    return jobs
  },
}
