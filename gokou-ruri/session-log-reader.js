// session-log-reader — official session-log access for the gokou-ruri preset.
//
// Why it exists: reading a session's log by hand means decompressing
// session.jsonl.zstd into plaintext — and writing that copy back into the
// session directory leaves a stray session.jsonl beside the .zstd, which
// aborts DSH startup (checkRootEncoding in dsh-session-persistence-jsonl).
// The harness already offers an official read path: the sessionPersistence
// service's readRaw(sessionId) decodes the zstd frame in memory and returns
// the plaintext without touching the filesystem layout. This plugin exposes
// that path to the model as a read-only tool so agents never need to
// decompress session logs themselves.
//
// Read-only by design: it calls readRaw only and never writes anything.
// Mounted as a row in agent.cordis.yml:
//   - id: session-log-reader
//     name: './session-log-reader.js'
import { defineTool } from '@deepseek-ai/dsh-tools'

export default {
  name: 'session-log-reader',
  inject: ['tools'],
  apply(ctx) {
    const disposeTool = ctx.tools.register(defineTool({
      name: 'read_session_log',
      description: 'Read one session\'s raw JSONL log via the official persistence service (zstd decoded in memory). Use this INSTEAD of decompressing session.jsonl.zstd files yourself — writing decompressed copies next to session files breaks DSH startup. Pass a session id (e.g. session-xxxx or a bare uuid). Read-only; returns the decoded plaintext log. If the log is long and gets truncated, call it again to re-read.',
      parameters: {
        sessionId: {
          type: 'string',
          required: true,
          description: 'The session id whose log to read, as shown in the session path or the DSH_SESSION_ID env var.'
        }
      },
      output: {
        schema: { type: 'string' },
        render(_args, value) { return [{ type: 'text', text: value }] }
      },
      async execute(args) {
        const persistence = ctx.get('sessionPersistence')
        if (persistence === undefined) return 'sessionPersistence service is unavailable in this runtime'
        if (typeof args.sessionId !== 'string' || args.sessionId.length === 0) return 'sessionId must be a non-empty string'
        try {
          const raw = await persistence.readRaw(args.sessionId)
          const content = raw && typeof raw.content === 'string' ? raw.content : ''
          if (content.length === 0) return 'session log is empty or the id does not exist'
          return content
        } catch (error) {
          return 'read_session_log failed: ' + String(error && error.message ? error.message : error)
        }
      }
    }))
    ctx.effect(() => disposeTool)
  },
}
