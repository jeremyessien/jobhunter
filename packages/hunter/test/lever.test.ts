import { describe, it, expect, vi } from 'vitest'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDb, configSchema } from '@jobhunter/core'
import { leverAdapter } from '../src/sources/lever.js'

const fixture = JSON.parse(
  readFileSync(join(import.meta.dirname, 'fixtures', 'lever-postings.json'), 'utf8'),
)
const config = configSchema.parse({ lanes: [{ id: 'x', titlePatterns: ['a'], rule: 'any' }] })

describe('leverAdapter', () => {
  it('fetches postings for every seeded lever company and maps fields', async () => {
    const db = await openDb('file:' + join(mkdtempSync(join(tmpdir(), 'jh-')), 't.db'))
    await db.execute("INSERT INTO companies(ats, slug, name) VALUES ('lever','acme','Acme'), ('greenhouse','other','Other')")
    const urls: string[] = []
    const jobs = await leverAdapter.fetchJobs({
      db, config,
      fetchJson: async (url) => { urls.push(url); return fixture },
    })
    expect(urls).toEqual(['https://api.lever.co/v0/postings/acme?mode=json'])
    expect(jobs).toHaveLength(2)
    expect(jobs[0]).toMatchObject({
      externalId: 'df8e5999-ea2e-4dc5-a201-9d0e2ba100c1',
      title: 'Senior/Staff React Native Engineer',
      company: 'Acme',
      location: 'London - Hybrid',
      remote: true,
      salary: 'USD 100,000-250,000',
      applyUrl: 'https://jobs.lever.co/acme/df8e5999-ea2e-4dc5-a201-9d0e2ba100c1',
      source: 'lever',
      atsFamily: 'lever',
      postedAt: '2026-08-16T00:00:00.000Z',
    })
    expect(jobs[0].description).toContain('build our consumer app')
    expect(jobs[0].description).toContain('What you will do: Ship features in React Native')
    expect(jobs[0].description).toContain('Benefits: equity package')
    expect(jobs[0].description).not.toContain('<li>')
    expect(jobs[1]).toMatchObject({ title: 'Chief Control Officer', remote: false, salary: undefined, postedAt: undefined })
  })

  it('continues past a failing company', async () => {
    const db = await openDb('file:' + join(mkdtempSync(join(tmpdir(), 'jh-')), 't.db'))
    await db.execute("INSERT INTO companies(ats, slug) VALUES ('lever','dead'), ('lever','acme')")
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const jobs = await leverAdapter.fetchJobs({
      db, config,
      fetchJson: async (url) => {
        if (url.includes('dead')) throw new Error('404')
        return fixture
      },
    })
    expect(jobs).toHaveLength(2)
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('dead'))
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('404'))
    errorSpy.mockRestore()
  })
})
