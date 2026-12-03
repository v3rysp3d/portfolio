export interface Page {
  status: number;
  headers: Headers;
  body: string;
  /** The Location header of a redirect, if any. */
  location: string | null;
}

/**
 * A minimal browser stand-in: `fetch` plus a cookie jar, never following
 * redirects so tests can assert on them. Just enough to drive the app the way
 * a form-posting visitor does, including the CSRF round trip.
 */
export class Browser {
  private readonly cookies = new Map<string, string>();

  constructor(private readonly baseUrl: string) {}

  get(path: string, headers: Record<string, string> = {}): Promise<Page> {
    return this.request('GET', path, undefined, headers);
  }

  /** POSTs a urlencoded form exactly as given (no CSRF token is added). */
  post(
    path: string,
    form: Record<string, string>,
    headers: Record<string, string> = {},
  ): Promise<Page> {
    return this.request('POST', path, new URLSearchParams(form).toString(), {
      'content-type': 'application/x-www-form-urlencoded',
      ...headers,
    });
  }

  /** Loads `formPage`, lifts its CSRF token, and posts `form` with it to `action`. */
  async submit(
    formPage: string,
    action: string,
    form: Record<string, string>,
    headers: Record<string, string> = {},
  ): Promise<Page> {
    const token = await this.csrfToken(formPage);
    return this.post(action, { _csrf: token, ...form }, headers);
  }

  async csrfToken(formPage: string): Promise<string> {
    const page = await this.get(formPage);
    const match = page.body.match(/name="_csrf" value="([^"]+)"/);
    if (!match) throw new Error(`no CSRF token on ${formPage} (status ${page.status})`);
    return match[1];
  }

  hasCookie(name: string): boolean {
    return this.cookies.has(name);
  }

  private async request(
    method: string,
    path: string,
    body: string | undefined,
    headers: Record<string, string>,
  ): Promise<Page> {
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    const res = await fetch(this.baseUrl + path, {
      method,
      body,
      redirect: 'manual',
      headers: { ...(cookie ? { cookie } : {}), ...headers },
    });
    for (const header of res.headers.getSetCookie()) this.store(header);
    return {
      status: res.status,
      headers: res.headers,
      body: await res.text(),
      location: res.headers.get('location'),
    };
  }

  private store(setCookie: string): void {
    const [pair, ...attributes] = setCookie.split(';').map((part) => part.trim());
    const eq = pair.indexOf('=');
    const name = pair.slice(0, eq);
    const value = pair.slice(eq + 1);
    const expires = attributes.find((a) => a.toLowerCase().startsWith('expires='));
    const expired = expires !== undefined && Date.parse(expires.slice(8)) <= Date.now();
    if (value === '' || expired) this.cookies.delete(name);
    else this.cookies.set(name, value);
  }
}
