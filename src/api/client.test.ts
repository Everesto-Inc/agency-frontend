import { api, authFetch, refreshSession, unwrap } from './client';
import { ApiError } from './errors';
import { tokens } from './tokens';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const pair = (n: number) => ({ access_token: `a${n}`, refresh_token: `r${n}`, expires_in: 900, plan: 'free', token_type: 'bearer' });

describe('authFetch', () => {
  beforeEach(() => { localStorage.clear(); tokens.set('a0', 'r0'); });
  afterEach(() => vi.unstubAllGlobals());

  it('sends the access token, refreshes once on 401 and retries with the new one', async () => {
    const seen: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(input, init);
      if (req.url.endsWith('/auth/refresh')) return json(200, pair(1));
      seen.push(req.headers.get('authorization') ?? '');
      return seen.length === 1 ? json(401, { error: { code: 'UNAUTHORIZED', message: 'expired' } }) : json(200, { ok: true });
    }));
    const res = await authFetch(new Request('http://api/api/v1/auth/me'));
    expect(res.status).toBe(200);
    expect(seen).toEqual(['Bearer a0', 'Bearer a1']);
    expect(tokens.refresh()).toBe('r1');
  });

  it('parallel 401s share ONE refresh (a refresh token works once)', async () => {
    const refresh = vi.fn(async () => json(200, pair(2)));
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo) => (String(input instanceof Request ? input.url : input).endsWith('/auth/refresh') ? refresh() : json(200, {}))));
    await Promise.all([refreshSession(), refreshSession(), refreshSession()]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('a rejected refresh ends the session', async () => {
    const cleared = vi.fn();
    const off = tokens.onCleared(cleared);
    vi.stubGlobal('fetch', vi.fn(async () => json(401, {})));
    expect(await refreshSession()).toBe(false);
    expect(tokens.refresh()).toBeNull();
    expect(cleared).toHaveBeenCalled();
    off();
  });

  it('a deactivated account ends the session with the reason (shown on the sign-in page)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(403, { error: { code: 'ACCOUNT_DISABLED', message: 'An admin has deactivated this account.' } })));
    expect(await refreshSession()).toBe(false);
    expect(tokens.endReason()).toBe('disabled');
    tokens.set('a9', 'r9');                       // the next sign-in forgets it
    expect(tokens.endReason()).toBeNull();
  });
});

describe('ApiError', () => {
  it('says which field is wrong instead of "Invalid request"', async () => {
    const e = await ApiError.from(json(422, { error: { code: 'VALIDATION_ERROR', message: 'Invalid request', details: { errors: [
      { loc: ['body', 'email'], msg: 'value is not a valid email address: An email address must have an @-sign.' },
      { loc: ['body', 'password'], msg: 'String should have at least 10 characters' },
    ] } } }));
    expect(e.message).toBe('Email: An email address must have an @-sign. · Password: String should have at least 10 characters');
  });
});

describe('unwrap', () => {
  afterEach(() => vi.unstubAllGlobals());

  it("turns an API refusal into the server's message (the body is read only once)", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(409, { error: { code: 'CONFLICT', message: 'Email already registered' } })));
    const err = await unwrap(api.POST('/api/v1/auth/register', { body: { email: 'a@b.io', password: 'x'.repeat(10), profile: { first_name: 'A', last_name: 'B', date_of_birth: '1990-01-01', occupation: 'student', accept_terms: true } } })).catch(e => e);
    expect(err).toBeInstanceOf(ApiError);
    expect([err.status, err.code, err.message]).toEqual([409, 'CONFLICT', 'Email already registered']);
  });
});
