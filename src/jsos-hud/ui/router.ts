import { useEffect, useState } from 'react';

export interface Route {
  view: string;
  param?: string;
  query: URLSearchParams;
}

function parse(): Route {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const [path, qs = ''] = raw.split('?');
  const [view = 'home', ...rest] = path.split('/').filter(Boolean);
  return { view: view || 'home', param: rest.length ? decodeURIComponent(rest.join('/')) : undefined, query: new URLSearchParams(qs) };
}

/** Tiny hash router: #/sessions, #/session/<key>, #/cron/<id> … keeps the page's own ?query untouched. */
export function useRoute(): Route {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => setRoute(parse());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export function href(view: string, param?: string, query?: Record<string, string>): string {
  const qs = query ? `?${new URLSearchParams(query).toString()}` : '';
  return `#/${view}${param ? `/${encodeURIComponent(param)}` : ''}${qs}`;
}

export function navigate(view: string, param?: string, query?: Record<string, string>): void {
  window.location.hash = href(view, param, query);
}
