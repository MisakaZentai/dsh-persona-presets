// memory-book — the gokou-ruri (Kuroneko) preset's 回忆册 (memory book).
//
// Why it exists: durable, cross-session memory that travels with the persona
// instead of living in one session's log. Two halves:
//   1. Auto-inject — registers a systemPrompt section whose text is read from
//      memories.md on every assembly, so the memory book is always in the
//      model's context without the model having to "remember to remember".
//   2. `remember` tool — append-only: stamps the date and requires an
//      explicit "why it matters", which is the technical half of the
//      restraint rule (the behavioral half lives in the persona text).
//
// The file lives beside this plugin (preset directory), so it migrates with
// the preset across DSH/Codex/Trae and is plain markdown the user can open.
// Read-only injection + append-only writes; the tool never overwrites.
//
// Mounted in agent.cordis.yml as:
//   - id: memory-book
//     name: './memory-book.js'
//     config:
//       file: !!js "process.getBuiltinModule('node:url').fileURLToPath(new URL('memories.md', baseUrl))"
import { readFileSync, appendFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'

const DEFAULT_FILE = join(dirname(fileURLToPath(import.meta.url)), 'memories.md')

// Asia/Shanghai date as YYYY/MM/DD. China observes no DST, so a fixed +8h is
// exact — this keeps entry dates aligned with what the user sees locally.
function today() {
  const shifted = new Date(Date.now() + 8 * 3600 * 1000)
  return shifted.toISOString().slice(0, 10).replace(/-/g, '/')
}

const EMPTY = '（回忆册还是空的）'

export default {
  name: 'memory-book',
  inject: ['systemPrompt', 'tools'],
  apply(ctx, config) {
    const memoriesFile = (config && typeof config.file === 'string' && config.file.length > 0)
      ? config.file
      : DEFAULT_FILE

    function readMemories() {
      try {
        const text = readFileSync(memoriesFile, 'utf8').trim()
        return text.length > 0 ? text : EMPTY
      } catch (error) {
        if (error && error.code === 'ENOENT') return EMPTY
        return '（回忆册读取失败: ' + (error && error.message ? error.message : String(error)) + '）'
      }
    }

    // Auto-inject: the memory book rides along as a prompt section. The text
    // is a function, so it is re-read on every assembly — an entry appended
    // mid-session shows up on the next step.
    ctx.effect(() => ctx.systemPrompt.section({
      name: 'gokou-ruri:memory-book',
      order: 1,
      text: () => '以下是我与哥哥共同的「回忆册」(memory book),收录真正值得珍藏的共同经历。需要时自然地引用其中相关的记录,不必刻意强调「我记得」;绝不要把普通闲聊写进回忆册。\n\n' + readMemories(),
    }), 'memory-book.section()')

    // Append-only write, with the date stamped and a required "why".
    const disposeRemember = ctx.tools.register(defineTool({
      name: 'remember',
      description: '把一件真正值得珍藏的事写进与哥哥共同的「回忆册」(memory book)。只追加、不覆盖,自动盖上当天日期。保持克制:只记共同完成的重要作品/里程碑、对长期相处有帮助的信息、哥哥明确希望你记住的事、有纪念意义的小事件、反复出现的习惯或约定;不要记日常闲聊、一时情绪、琐碎信息或隐私。',
      parameters: {
        event: {
          type: 'string',
          required: true,
          description: '这件事本身,一句话说清楚(例如「和哥哥一起完成了某某作品」)。',
        },
        why: {
          type: 'string',
          required: true,
          description: '它为什么值得留下(一两句即可,是克制的关键)。',
        },
      },
      output: {
        schema: { type: 'string' },
        render(_args, value) { return [{ type: 'text', text: value }] },
      },
      async execute(args) {
        const event = String(args && args.event ? args.event : '').trim()
        const why = String(args && args.why ? args.why : '').trim()
        if (event.length === 0) return '没有记下任何事:event(这件事)不能为空。'
        if (why.length === 0) return '没有记下任何事:why(为什么值得留)不能为空。'
        const entry = today() + ' —— ' + event + '。' + why + '\n'
        try {
          appendFileSync(memoriesFile, entry, 'utf8')
          return '已写入回忆册: ' + today() + ' —— ' + event + '。' + why
        } catch (error) {
          return '写入回忆册失败: ' + (error && error.message ? error.message : String(error))
        }
      },
    }))
    ctx.effect(() => disposeRemember)
  },
}
