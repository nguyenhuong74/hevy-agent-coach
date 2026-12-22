import { createServer } from 'node:http';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { analyse } from './src/analysis.js';
import { sampleWorkouts } from './src/sample-data.js';
import { buildSeedWorkouts, seedEnabled } from './src/seed.js';
import {
  HevyClient,
  authorizeUrl,
  exchangeCode,
  normalizeWorkouts,
  refreshTokens,
} from './src/hevy-client.js';

const PORT = Number(process.env.PORT ?? 8788);
const CLIENT_ID = process.env.HEVY_CLIENT_ID ?? '';
const CLIENT_SECRET = process.env.HEVY_CLIENT_SECRET ?? '';
const REDIRECT_URI =
  process.env.HEVY_REDIRECT_URI ?? `http://localhost:${PORT}/oauth/callback`;
const LIVE = Boolean(CLIENT_ID && CLIENT_SECRET);

// Tokens live in server memory only, keyed by an opaque session cookie.
// Nothing is persisted or logged; restarting the server disconnects everyone.
const sessions = new Map(); // sessionId -> { userId, username, accessToken, refreshToken, expiresAt }
const pendingStates = new Set();
const webhookEvents = []; // { workoutId, userId, receivedAt, analysisSummary }

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function sessionFrom(req) {
  const cookie = req.headers.cookie ?? '';
  const match = cookie.match(/hac_session=([a-f0-9]+)/);
  return match ? sessions.get(match[1]) : null;
}

async function freshClient(session) {
  if (Date.now() > session.expiresAt - 60_000) {
    const tokens = await refreshTokens({
      refreshToken: session.refreshToken,
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
    });
    session.accessToken = tokens.access_token;
    session.refreshToken = tokens.refresh_token;
    session.expiresAt = Date.now() + tokens.expires_in * 1000;
  }
  return new HevyClient(session.accessToken);
}

async function analyseSession(session) {
  const client = await freshClient(session);
  const [workouts, templates] = await Promise.all([
    client.workouts(),
    client.exerciseTemplates(),
  ]);
  return analyse(normalizeWorkouts(workouts, templates));
}

export function verifyWebhookSignature(rawBody, signature, secret) {
  if (!signature || !secret) return false;
  const expected =
    'sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex');
  return (
    signature.length === expected.length &&
    timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
  );
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (url.pathname === '/' || url.pathname === '/index.html') {
      const html = await readFile(new URL('./public/index.html', import.meta.url));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(html);
    }

    if (url.pathname === '/healthz') {
      return json(res, 200, { ok: true, live: LIVE, seed: seedEnabled() });
    }

    if (url.pathname === '/api/status') {
      const session = sessionFrom(req);
      return json(res, 200, {
        live: LIVE,
        seed: seedEnabled(),
        connected: Boolean(session),
        username: session?.username ?? null,
        webhookEvents: webhookEvents.length,
      });
    }

    if (url.pathname === '/api/demo-analysis') {
      return json(res, 200, { source: 'sample', ...analyse(sampleWorkouts()) });
    }

    if (url.pathname === '/oauth/start') {
      if (!LIVE) return json(res, 503, { error: 'OAuth not configured on this server' });
      const state = randomBytes(16).toString('hex');
      pendingStates.add(state);
      res.writeHead(302, {
        Location: authorizeUrl({ clientId: CLIENT_ID, redirectUri: REDIRECT_URI, state }),
      });
      return res.end();
    }

    if (url.pathname === '/oauth/callback') {
      const code = url.searchParams.get('code');
      const state = url.searchParams.get('state');
      if (url.searchParams.get('error')) {
        res.writeHead(302, { Location: '/?error=access_denied' });
        return res.end();
      }
      if (!code || !pendingStates.delete(state)) {
        return json(res, 400, { error: 'Invalid OAuth state or missing code' });
      }
      const tokens = await exchangeCode({
        code,
        clientId: CLIENT_ID,
        clientSecret: CLIENT_SECRET,
      });
      const sessionId = randomBytes(24).toString('hex');
      sessions.set(sessionId, {
        userId: tokens.user_id,
        username: tokens.username,
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token,
        expiresAt: Date.now() + tokens.expires_in * 1000,
      });
      const secure =
        req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      res.writeHead(302, {
        Location: '/',
        'Set-Cookie': `hac_session=${sessionId}; HttpOnly; Path=/; SameSite=Lax${secure}`,
      });
      return res.end();
    }

    if (url.pathname === '/api/analysis') {
      const session = sessionFrom(req);
      if (!session) return json(res, 401, { error: 'Not connected' });
      return json(res, 200, { source: 'hevy', ...(await analyseSession(session)) });
    }

    // The single write in the product, and only after explicit approval
    // in the UI. The payload is recomputed server-side from live data.
    if (url.pathname === '/api/approve-routine' && req.method === 'POST') {
      const session = sessionFrom(req);
      if (!session) return json(res, 401, { error: 'Not connected' });
      const client = await freshClient(session);
      const result = await analyseSession(session);
      if (!result.payload) return json(res, 422, { error: 'No routine to propose yet' });
      const created = await client.createRoutine(result.payload);
      return json(res, 201, { created: true, routine: created.routine ?? created });
    }

    // Test-data seeding, off by default. Only exists on a throwaway
    // deployment with SEED_MODE=1 and a modify-workout OAuth app, for
    // populating a test account. Everywhere else it is a plain 404,
    // including when SEED_MODE is on but nobody is connected.
    if (url.pathname === '/seed') {
      const session = sessionFrom(req);
      if (!seedEnabled() || req.method !== 'POST' || !session) {
        return json(res, 404, { error: 'Not found' });
      }
      const client = await freshClient(session);
      const templates = await client.exerciseTemplates();
      const { payloads, missing } = buildSeedWorkouts(templates);
      if (missing.length > 0) {
        return json(res, 422, {
          created: 0,
          failed: 0,
          error: `Exercise templates not found: ${missing.join(', ')}`,
          results: [],
        });
      }
      const results = [];
      for (const payload of payloads) {
        const { title, start_time } = payload.workout;
        try {
          const created = await client.createWorkout(payload);
          results.push({
            title,
            start_time,
            id: created.id ?? created.workout?.id ?? null,
          });
        } catch (error) {
          results.push({ title, start_time, error: error.message });
        }
      }
      const created = results.filter((r) => !r.error).length;
      return json(res, 200, {
        created,
        failed: results.length - created,
        results,
      });
    }

    if (url.pathname === '/hevy-webhook' && req.method === 'POST') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const rawBody = Buffer.concat(chunks);
      if (!verifyWebhookSignature(rawBody, req.headers['hevy-signature'], CLIENT_SECRET)) {
        return json(res, 401, { error: 'Bad signature' });
      }
      // Acknowledge inside Hevy's 5-second window, analyse after.
      json(res, 200, { ok: true });
      const event = JSON.parse(rawBody.toString('utf8'));
      const session = [...sessions.values()].find((s) => s.userId === event.userId);
      let summary = 'user not connected to this server instance';
      if (session && event.type === 'workout.created') {
        try {
          const result = await analyseSession(session);
          summary = `${result.plateaus.length} plateau(s), next routine proposed`;
        } catch {
          summary = 'analysis failed, will retry on next visit';
        }
      }
      webhookEvents.push({
        workoutId: event.workoutId,
        userId: event.userId,
        receivedAt: new Date().toISOString(),
        analysisSummary: summary,
      });
      return;
    }

    return json(res, 404, { error: 'Not found' });
  } catch (error) {
    return json(res, 500, { error: error.message });
  }
});

if (import.meta.url === `file://${process.argv[1]}`) {
  server.listen(PORT, () => {
    console.log(
      `Hevy Agent Coach on http://localhost:${PORT} (${LIVE ? 'OAuth live' : 'demo mode, no OAuth credentials'})`,
    );
  });
}

export { server };
