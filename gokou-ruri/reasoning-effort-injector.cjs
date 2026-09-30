// reasoning-effort-injector — standing-composition plugin for the
// gokou-ruri preset's flash-first route.
//
// Why it exists: the main session carries its own reasoning effort
// (agent-default-model: deepseek-official/deepseek-flash @ max, injected by
// installModelSelection at the Web/headless entry), but spawn children
// (the `flash` worker and the `escalate` pro worker) never install
// installModelSelection, so their requests carry NO reasoningEffort and the
// provider default applies.
//
// This plugin listens on the `agent/request` waterfall — scope-filtered by
// agent, and this row mounts on the standing composition that both the main
// session and every child join, so the listener hears all of them.
//
// REROUTED 2026-09-10: both delegation channels moved from OpenRouter to the
// DeepSeek official provider, so the filter keys on `deepseek-official` +
// `deepseek-v4-pro` and the injected level is `max`. The old `xhigh` was an
// OpenRouter level; DeepSeek's adapter accepts only off/low/high/max and
// throws UNSUPPORTED_REASONING_EFFORT on anything else. The main session and
// the flash worker both run deepseek-flash and do not match the filter, so
// they are left untouched and keep the provider default. Pure configuration
// of the request config; no core-package edits.
//
// The row lives in agent.cordis.yml as:
//   - id: reasoning-effort-injector
//     name: './reasoning-effort-injector.cjs'
module.exports = {
  name: 'reasoning-effort-injector',
  apply(ctx) {
    ctx.on('agent/request', async (_payload, next) => {
      const config = await next()
      // Only the escalation model gets an explicit effort. A request that
      // already carries one (e.g. a persisted header) is left as-is.
      if (
        config.provider === 'deepseek-official' &&
        config.model === 'deepseek-v4-pro' &&
        config.reasoningEffort === undefined
      ) {
        return { ...config, reasoningEffort: 'max' }
      }
      return config
    })
  },
}
