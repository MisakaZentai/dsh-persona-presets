// session-log-reader — official session-log access for the gokou-ruri preset.
//
// Why it exists: reading a session's log by hand means decompressing
// session.jsonl.zstd into plaintext — and writing that copy back into the
// session directory leaves a stray session.jsonl beside the .zstd, which
// aborts DSH startup (checkRootEncoding in dsh-session-persistence-jsonl).
// The harness already offers an official read path: the sessionPersistence
// service opens a stored session and streams its events in memory, so nothing
// touches the filesystem layout. This plugin exposes that path to the model as
// a read-only tool so agents never need to decompress session logs themselves.
//
// 0.2.2 note: `sessionPersistence.readRaw()` no longer exists — that call made
// this tool fail with "persistence.readRaw is not a function". The service now
// exposes `open(id, 'read')` → `SessionHandle` with `read(offset, length)` and
// `close()`, so this tool pages through the event log and prints one JSON
// object per line (JSONL), which is what the old raw read returned.
//
// Read-only by design: it opens a `read` handle (never takes write ownership),
// never appends, and always closes the handle again.
// Mounted as a row in agent.cordis.yml:
//   - id: session-log-reader
//     name: './session-log-reader.js'
import { defineTool } from '@deepseek-ai/dsh-tools'

/** Events per read page; the log is walked until a short page ends it. */
const PAGE = 500

function describe(error) {
  return String(error && error.message ? error.message : error)
}

export default {
  name: 'session-log-reader',
  inject: ['tools'],
  apply(ctx) {
    const disposeTool = ctx.tools.register(defineTool({
      name: 'read_session_log',
      description: 'Read one session\'s event log through the official persistence service (decoded in memory, never touching the session files). Use this INSTEAD of decompressing session.jsonl.zstd yourself — writing decompressed copies next to session files breaks DSH startup. Pass a session id (e.g. session-xxxx or a bare uuid). Read-only; returns one JSON event per line (JSONL). If the log is long and gets truncated, call it again to re-read.',
      parameters: {
        sessionId: {
          type: 'string',
          required: true,
          description: 'The session id whose log to read, as shown in the session path or the DSH_SESSION_ID env var. Both `session-<uuid>` and a bare `<uuid>` are accepted.',
        },
      },
      output: {
        schema: { type: 'string' },
        render(_args, value) { return [{ type: 'text', text: value }] },
      },
      async execute(args) {
        const persistence = ctx.get('sessionPersistence')
        if (persistence === undefined) return 'sessionPersistence service is unavailable in this runtime'
        const requested = typeof args.sessionId === 'string' ? args.sessionId.trim() : ''
        if (requested.length === 0) return 'sessionId must be a non-empty string'

        // Stored ids carry the `session-` prefix; accept both spellings.
        const candidates = [requested]
        if (requested.startsWith('session-')) candidates.push(requested.slice('session-'.length))
        else candidates.push('session-' + requested)

        let handle
        let openedId = requested
        let lastError
        for (const id of candidates) {
          try {
            handle = await persistence.open(id, 'read')
            openedId = id
            break
          } catch (error) {
            lastError = error
          }
        }
        if (handle === undefined) {
          return 'read_session_log failed: cannot open "' + requested + '": ' + describe(lastError)
        }

        try {
          const lines = []
          let offset = 0
          for (;;) {
            const result = await handle.read(offset, PAGE)
            const events = result && Array.isArray(result.events) ? result.events : []
            if (events.length === 0) break
            for (const event of events) lines.push(JSON.stringify(event))
            offset += events.length
            if (events.length < PAGE) break
          }
          if (lines.length === 0) return 'session log is empty: ' + openedId
          return lines.join('\n')
        } catch (error) {
          return 'read_session_log failed: ' + describe(error)
        } finally {
          await Promise.resolve(handle.close()).catch(() => {})
        }
      },
    }))
    ctx.effect(() => disposeTool)
  },
}
