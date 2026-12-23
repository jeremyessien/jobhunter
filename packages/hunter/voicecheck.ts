import {
  loadConfig,
  loadConfigFromDb,
  openDb,
  invokeClaude,
  makeThrottledFetch,
  resolveGreenhouseRef,
} from '@jobhunter/core'
import { getProfile } from './src/profile.js'
import { fetchGreenhouseQuestions } from './src/draft/questions.js'
import { draftPrompt, draftSchema, PREDICTED_QUESTIONS } from './src/pipeline/drafter.js'

const jobId = Number(process.argv[2])
if (!Number.isInteger(jobId)) throw new Error('usage: tsx packages/hunter/voicecheck.ts <job-id>')

// same bootstrap as the CLI: the file only carries the connection, the database owns the config
const bootstrap = loadConfig()
const db = await openDb(
  process.env.JOBHUNTER_DB_URL ?? bootstrap.dbUrl,
  process.env.JOBHUNTER_DB_AUTH_TOKEN ?? bootstrap.dbAuthToken,
)
const config = await loadConfigFromDb(db)
const profile = await getProfile(db)
if (!profile) throw new Error('no profile stored: run parse-resume first')

const rs = await db.execute({
  sql: 'SELECT id, external_key, title, company, description, apply_url, source, lane FROM jobs WHERE id=?',
  args: [jobId],
})
const row = rs.rows[0]
if (!row) throw new Error(`no job with id ${jobId}`)
const job = row as unknown as Parameters<typeof draftPrompt>[1]

let questions: readonly string[] = PREDICTED_QUESTIONS
if (job.source === 'greenhouse') {
  const ref = await resolveGreenhouseRef(db, {
    applyUrl: job.apply_url,
    externalKey: job.external_key,
    company: job.company,
  })
  if (ref) questions = (await fetchGreenhouseQuestions(makeThrottledFetch(), ref.slug, ref.id)) ?? PREDICTED_QUESTIONS
}

console.log(`JOB: ${job.title} @ ${job.company} (${job.lane})`)
console.log(`voiceNotes: ${Boolean(profile.voiceNotes)} | voiceSample: ${Boolean(profile.voiceSample)}\n`)

const draft = (await invokeClaude({
  prompt: draftPrompt(profile, job, questions),
  model: 'sonnet',
  schema: draftSchema,
  claudeBin: config.claudeBin,
})) as { cover_letter: string; answers: { question: string; answer: string; needs_you: boolean }[] }

console.log('===== COVER LETTER =====\n')
console.log(draft.cover_letter)
console.log('\n===== ANSWERS =====\n')
for (const a of draft.answers) console.log(`[${a.needs_you ? 'NEEDS YOU' : 'ok'}] ${a.question}\n    ${a.answer}\n`)
