// Sign-in for the hosted colabit: GitHub OAuth for who you are, then a signed cookie (no session store). The GitHub
// token is used once, to read the login, and never kept.

const enc = new TextEncoder();
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const key = (secret) => crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

/** A value only this server could have made: <payload>.<signature>, the payload base64url JSON with an end time. */
export async function sign(secret, data, seconds) {
  const payload = b64url(enc.encode(JSON.stringify({ ...data, until: Date.now() + seconds * 1000 })));
  const sig = b64url(await crypto.subtle.sign('HMAC', await key(secret), enc.encode(payload)));
  return `${payload}.${sig}`;
}

/** What a signed value says, or null when it is forged, changed or past its end time. */
export async function unsign(secret, value) {
  const [payload, sig] = String(value || '').split('.');
  if (!payload || !sig) return null;
  const raw = Uint8Array.from(atob(sig.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  if (!(await crypto.subtle.verify('HMAC', await key(secret), raw, enc.encode(payload)))) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))));
    return data.until > Date.now() ? data : null;
  } catch {
    return null;
  }
}

export const cookie = (request, name) => {
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return '';
};

/** A host-only cookie the page's scripts can't read, sent only on this host and over https. */
export const setCookie = (name, value, seconds) => `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;

export const SESSION = 'co_session';
export const DAY = 86400;

/** GitHub's sign-in page for this server's app; state goes back with the answer and is checked against a cookie. */
export const authorizeUrl = (clientId, redirect, state) =>
  `https://github.com/login/oauth/authorize?${new URLSearchParams({ client_id: clientId, redirect_uri: redirect, state, allow_signup: 'true' })}`;

/** Who signed in, from the code GitHub sent back: their login, and their account's number (a login can be given up and taken by someone else; the number stays theirs). */
export async function loginFromCode(env, code, redirect) {
  const tok = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: redirect }),
  }).then((r) => r.json());
  if (!tok.access_token) throw new Error(tok.error_description || 'GitHub said no');
  const user = await fetch('https://api.github.com/user', { headers: { authorization: `Bearer ${tok.access_token}`, 'user-agent': 'colabit', accept: 'application/vnd.github+json' } }).then((r) => r.json());
  if (!user.login || !Number.isInteger(user.id)) throw new Error('GitHub gave no login');
  return { login: String(user.login).toLowerCase(), id: user.id };
}
