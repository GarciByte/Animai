/**
 * Cambia el tamaño de una URL de imagen de TMDB:
 * tmdbSize('https://image.tmdb.org/t/p/w342/abc.jpg', 'w780')
 *   → 'https://image.tmdb.org/t/p/w780/abc.jpg'
 * Las URLs que no son de TMDB se devuelven sin tocar.
 */
export function tmdbSize(url: string, size: string): string {
  return url.replace(/(image\.tmdb\.org\/t\/p\/)[^/]+\//, `$1${size}/`);
}
