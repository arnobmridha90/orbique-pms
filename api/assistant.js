/* POST /api/assistant: the in-app assistant (api/_lib/command.js), account owner only.
 *
 *   {orgId, text, context, clock, history, images, rounds} -> one JSON object per line (application/x-ndjson):
 *     {type: 'progress', phase: 'thinking' | 'looking' | 'writing' | 'again', steps}   while the model works
 *     {type: 'ping'}                                                                   every 10 s, so the line stays open
 *     {type: 'result', reply, steps, cannot, questions}  or  {type: 'result', look}    the last line, or
 *     {type: 'error', message, retryable}
 *   Anything wrong before the work starts (not signed in, not the owner) is a normal JSON error.
 *
 * A long request can take minutes, which is why it has its own function (vercel.json: maxDuration 300) and answers as it
 * goes. Nothing is changed here: the page checks the plan against its own data, shows it and carries it out
 * (app/server/command.js). When the page goes away or the owner taps Stop, the call to the model stops too.
 */
import { fail, send, cors, readJson, bearer, bad, ApiError } from './_lib/http.js';
import { requireAdminClient, caller } from './_lib/supabase.js';
import { commandConfig, plan, CommandError } from './_lib/command.js';
import { workspace } from './messages.js';

const MAX_BODY = 4400000;      // a little under what Vercel accepts
const BUDGET_MS = 285000;      // the answer must be out before the function's 300 s end
const PING_MS = 10000;

/** The handler; tests pass stand-ins (deps {admin, caller, owner, config, plan}). */
export function createAssistantHandler(deps = {}) {
  const admin = deps.admin || requireAdminClient, who = deps.caller || caller, owner = deps.owner || workspace, run = deps.plan || plan;
  return async function handler(req, res) {
    if (cors(req, res)) return;
    const started = Date.now();
    let body, cfg;
    try {
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return send(res, 405, { ok: false, error: 'method', message: 'Use POST for this address.' });
      }
      body = await readJson(req, MAX_BODY);
      const sb = admin(), me = await who(sb, bearer(req));
      await owner(sb, body, me, 'owner');
      cfg = deps.config || commandConfig();
      if (!cfg.configured) throw new ApiError(503, 'not-configured', 'The assistant is not set up on the server yet.');
      if (typeof body.text !== 'string' || !body.text.trim()) throw bad('no-text', 'Type what you want done.');
    } catch (err) {
      return fail(res, err);
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-transform');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const ctl = new AbortController(); let open = true;
    res.on('close', () => { if (open) ctl.abort(); open = false; });
    const line = (o) => { if (open) res.write(JSON.stringify(o) + '\n'); };
    line({ type: 'ping' });
    const beat = setInterval(() => line({ type: 'ping' }), PING_MS);
    try {
      const list = (v) => (Array.isArray(v) ? v : []);
      const out = await run(cfg, { text: body.text, context: typeof body.context === 'string' ? body.context : '', clock: body.clock, history: list(body.history), images: list(body.images), rounds: list(body.rounds) },
        { stream: true, deadline: started + BUDGET_MS, signal: ctl.signal, onEvent: line });
      line({ type: 'result', ...out });
    } catch (e) {
      if (!(e instanceof CommandError)) console.error('[assistant]', e && e.message ? e.message : String(e));
      line({ type: 'error', retryable: !(e instanceof CommandError) || e.retryable, message: e instanceof CommandError ? e.message : 'Something went wrong on our side. Please try again in a minute.' });
    } finally {
      clearInterval(beat);
      if (open) { open = false; res.end(); }
    }
  };
}

export default createAssistantHandler();
