/**
 * Share-link deep links.
 *  - https://<tenant host>/content-library/share/<token>   (app links / universal links)
 *  - lucidx://content-library/share/<token>  or  lucidx://share/<token>   (custom scheme)
 * Returns the token, or null when the URL isn't a share link.
 */
const TOKEN_RE = /^[A-Za-z0-9_-]{20,128}$/;

export function parseShareToken(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = url.match(
    /^(?:https:\/\/[^/?#]+|lucidx:\/\/)\/?(?:content-library\/)?share\/([^/?#]+)/i,
  );
  if (!match) return null;
  let token = match[1];
  try {
    token = decodeURIComponent(token);
  } catch {
    return null;
  }
  return TOKEN_RE.test(token) ? token : null;
}
