export const apiUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '') || '';

export async function apiRequest<T>(path: string, method = 'GET', token?: string, body?: unknown): Promise<T> {
  if (!apiUrl) throw new Error('Serveur non configuré');
  const response = await fetch(`${apiUrl}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || `Erreur ${response.status}`);
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

export async function registerWorker() {
  if (!('serviceWorker' in navigator)) throw new Error('Notifications indisponibles sur cet appareil');
  const manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.href || document.baseURI;
  return navigator.serviceWorker.register(new URL('sw.js', manifest).toString());
}

export function vapidKeyBytes(key: string) {
  const padded = key.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - key.length % 4) % 4);
  return Uint8Array.from(atob(padded), char => char.charCodeAt(0));
}
