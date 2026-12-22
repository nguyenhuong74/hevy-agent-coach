// Hevy API client. OAuth bearer tokens for connected users; the client
// secret only ever lives server-side in environment variables.
// Docs: https://developers.hevy.com/authentication

const API_BASE = 'https://api.hevyapp.com';
const TOKEN_URL = 'https://hevy.com/api/token';
export const AUTHORIZE_URL = 'https://hevy.com/oauth/authorize';
export const SCOPES = ['read-workout', 'read-exercise', 'modify-routine'];

export function authorizeUrl({ clientId, redirectUri, state }) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    state,
  });
  return `${AUTHORIZE_URL}?${params}`;
}

async function tokenRequest(body) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
  });
  if (!res.ok) throw new Error(`Hevy token request failed: HTTP ${res.status}`);
  return res.json();
}

export function exchangeCode({ code, clientId, clientSecret }) {
  return tokenRequest({
    grant_type: 'authorization_code',
    code,
    client_id: clientId,
    client_secret: clientSecret,
  });
}

export function refreshTokens({ refreshToken, clientId, clientSecret }) {
  return tokenRequest({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
  });
}

export class HevyClient {
  constructor(accessToken, fetchImpl = fetch) {
    this.accessToken = accessToken;
    this.fetch = fetchImpl;
  }

  async request(path, options = {}) {
    const res = await this.fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
        ...(options.headers ?? {}),
      },
    });
    if (res.status === 429) throw new Error('Hevy API rate limit (HTTP 429)');
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 300);
      throw new Error(
        `Hevy API ${path} failed: HTTP ${res.status}${detail ? ` — ${detail}` : ''}`,
      );
    }
    return res.json();
  }

  // pageSize is capped at 10 by the API; page until page_count.
  async listAll(path, key, maxPages = 20) {
    const items = [];
    for (let page = 1; page <= maxPages; page += 1) {
      const data = await this.request(`${path}?page=${page}&pageSize=10`);
      items.push(...(data[key] ?? []));
      if (page >= (data.page_count ?? 1)) break;
    }
    return items;
  }

  workouts() {
    return this.listAll('/v1/workouts', 'workouts');
  }

  exerciseTemplates() {
    return this.listAll('/v1/exercise_templates', 'exercise_templates', 50);
  }

  createRoutine(payload) {
    return this.request('/v1/routines', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  // Only used by the SEED_MODE test-data route; needs modify-workout.
  createWorkout(payload) {
    return this.request('/v1/workouts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }
}

// Normalize an API workout into the shape src/analysis.js consumes.
// Muscle groups come from the exercise template library, never guessed
// from the exercise name when a template is available.
export function normalizeWorkouts(apiWorkouts, templates = []) {
  const byId = new Map(templates.map((t) => [t.id, t]));
  return apiWorkouts.map((w) => ({
    id: w.id,
    title: w.title ?? 'Workout',
    startTime: w.start_time ?? w.startTime,
    exercises: (w.exercises ?? []).map((e) => {
      const template = byId.get(e.exercise_template_id);
      return {
        templateId: e.exercise_template_id,
        title: e.title ?? template?.title ?? 'Exercise',
        muscleGroup: template?.primary_muscle_group ?? 'other',
        sets: (e.sets ?? []).map((s) => ({
          weightKg: s.weight_kg ?? 0,
          reps: s.reps ?? 0,
          type: s.type ?? 'normal',
        })),
      };
    }),
  }));
}
