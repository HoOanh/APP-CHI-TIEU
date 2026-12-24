import { APP_VERSION, type AppVersionPayload } from '@/features/app-update/app-version';

export const SEEN_VERSION_STORAGE_KEY = 'arc_seen_changelog_version';
export const JUST_UPDATED_SESSION_KEY = 'arc_just_updated_to';
export const EVENT_OPEN_CHANGELOG = 'arc:open-changelog';
export const EVENT_CHECK_VERSION = 'arc:check-version';

/**
 * Fetches live version & changelog metadata from /api/version bypassing HTTP and SW caches.
 */
export async function fetchRemoteVersion(): Promise<AppVersionPayload | null> {
  try {
    const response = await fetch(`/api/version?t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store, max-age=0',
        Pragma: 'no-cache',
      },
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as Partial<AppVersionPayload>;
    if (!payload || typeof payload.version !== 'string') return null;
    return payload as AppVersionPayload;
  } catch {
    return null;
  }
}

/**
 * Clears Cache Storage entries, unregisters active service workers, and hard-reloads with cache busting.
 */
export async function clearCachesAndReload(targetVersion?: string): Promise<void> {
  if (typeof window === 'undefined') return;

  const nextVersion = targetVersion?.trim() || APP_VERSION;
  try {
    window.sessionStorage.setItem(JUST_UPDATED_SESSION_KEY, nextVersion);
  } catch {
    // Ignore storage quota / private mode restrictions
  }

  try {
    if ('caches' in window) {
      const cacheKeys = await window.caches.keys();
      await Promise.all(cacheKeys.map((key) => window.caches.delete(key).catch(() => false)));
    }
  } catch {
    // Ignore Cache Storage errors
  }

  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        registrations.map(async (registration) => {
          try {
            registration.active?.postMessage({ type: 'CLEAR_CACHES' });
            registration.waiting?.postMessage({ type: 'CLEAR_CACHES' });
            registration.waiting?.postMessage({ type: 'SKIP_WAITING' });
          } catch {
            // Ignore postMessage failure
          }
          await registration.unregister().catch(() => false);
        }),
      );
    }
  } catch {
    // Ignore SW unregister errors
  }

  const nextUrl = new URL(window.location.href);
  nextUrl.searchParams.set('_v', nextVersion);
  nextUrl.searchParams.set('_r', String(Date.now()));
  window.location.replace(nextUrl.toString());
}

/**
 * Strips temporary cache-busting query params (_v, _r) after an update reload completes.
 */
export function cleanReloadQueryParams(): void {
  if (typeof window === 'undefined') return;
  const currentUrl = new URL(window.location.href);
  if (!currentUrl.searchParams.has('_v') && !currentUrl.searchParams.has('_r')) return;
  currentUrl.searchParams.delete('_v');
  currentUrl.searchParams.delete('_r');
  window.history.replaceState(window.history.state, '', `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`);
}

export function openChangelogDialog(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(EVENT_OPEN_CHANGELOG));
}

export function triggerManualVersionCheck(options?: { silent?: boolean }): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(EVENT_CHECK_VERSION, { detail: options ?? { silent: false } }));
}
