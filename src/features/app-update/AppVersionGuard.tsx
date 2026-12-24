'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { CheckCircle2, RefreshCw, Sparkles, Wrench, X, Zap } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/useToast';
import {
  APP_BUILD_ID,
  APP_CHANGELOG,
  APP_VERSION,
  compareSemver,
  isNewerAppVersion,
  type AppVersionPayload,
  type ReleaseHighlightType,
} from '@/features/app-update/app-version';
import {
  cleanReloadQueryParams,
  clearCachesAndReload,
  EVENT_CHECK_VERSION,
  EVENT_OPEN_CHANGELOG,
  fetchRemoteVersion,
  JUST_UPDATED_SESSION_KEY,
  SEEN_VERSION_STORAGE_KEY,
} from '@/features/app-update/app-update-client';
import { cn } from '@/lib/utils';

const CHECK_THROTTLE_MS = 30_000;

function HighlightBadge({ type }: { type: ReleaseHighlightType }) {
  if (type === 'feature') {
    return (
      <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
        <Sparkles className="size-2.5" /> Mới
      </span>
    );
  }
  if (type === 'improvement') {
    return (
      <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">
        <Zap className="size-2.5" /> Tối ưu
      </span>
    );
  }
  return (
    <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
      <Wrench className="size-2.5" /> Sửa lỗi
    </span>
  );
}

export function AppVersionGuard() {
  const pathname = usePathname();
  const { showToast } = useToast();

  const [remoteVersion, setRemoteVersion] = useState<AppVersionPayload | null>(null);
  const [hasUpdate, setHasUpdate] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [isChangelogOpen, setIsChangelogOpen] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [isReloading, setIsReloading] = useState(false);
  const [justUpdatedVersion, setJustUpdatedVersion] = useState<string | null>(null);

  const lastCheckAtRef = useRef(0);
  const inFlightRef = useRef<Promise<void> | null>(null);

  const checkForUpdates = useCallback(
    async ({ force = false, silent = true }: { force?: boolean; silent?: boolean } = {}) => {
      const now = Date.now();
      if (!force && now - lastCheckAtRef.current < CHECK_THROTTLE_MS) {
        return;
      }
      if (inFlightRef.current) {
        await inFlightRef.current;
        return;
      }

      const task = (async () => {
        lastCheckAtRef.current = now;
        if (force) setIsChecking(true);
        try {
          const remote = await fetchRemoteVersion();
          if (!remote) {
            if (!silent) {
              showToast('Không thể kiểm tra phiên bản mới lúc này.', 'error');
            }
            return;
          }

          setRemoteVersion(remote);
          const newer = isNewerAppVersion(
            { version: APP_VERSION, buildId: APP_BUILD_ID },
            { version: remote.version, buildId: remote.buildId },
          );

          if (newer) {
            setHasUpdate(true);
            setBannerDismissed(false);
            if (!silent) {
              showToast(
                `Đã có bản cập nhật v${remote.version}`,
                'info',
                remote.latestRelease.title,
              );
            }
          } else {
            setHasUpdate(false);
            if (!silent) {
              showToast(`Bạn đang dùng phiên bản mới nhất (v${APP_VERSION})`, 'success');
            }
          }
        } finally {
          setIsChecking(false);
          inFlightRef.current = null;
        }
      })();

      inFlightRef.current = task;
      await task;
    },
    [showToast],
  );

  // Clean reload params & show "What's new" if user just updated to a newer version
  useEffect(() => {
    cleanReloadQueryParams();

    const timer = window.setTimeout(() => {
      try {
        const justUpdated = window.sessionStorage.getItem(JUST_UPDATED_SESSION_KEY);
        if (justUpdated) {
          window.sessionStorage.removeItem(JUST_UPDATED_SESSION_KEY);
          window.localStorage.setItem(SEEN_VERSION_STORAGE_KEY, APP_VERSION);
          setJustUpdatedVersion(APP_VERSION);
          setIsChangelogOpen(true);
          return;
        }

        const seenVersion = window.localStorage.getItem(SEEN_VERSION_STORAGE_KEY);
        if (!seenVersion) {
          window.localStorage.setItem(SEEN_VERSION_STORAGE_KEY, APP_VERSION);
          return;
        }

        if (compareSemver(APP_VERSION, seenVersion) > 0) {
          window.localStorage.setItem(SEEN_VERSION_STORAGE_KEY, APP_VERSION);
          setJustUpdatedVersion(APP_VERSION);
          setIsChangelogOpen(true);
        }
      } catch {
        // Ignore storage restrictions
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  // Auto-check on initial mount + window activation / resume / bfcache wakeups
  useEffect(() => {
    const initialTimer = window.setTimeout(() => {
      void checkForUpdates({ force: false, silent: true });
    }, 1_500);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdates({ force: false, silent: true });
      }
    };
    const handleFocus = () => {
      void checkForUpdates({ force: false, silent: true });
    };
    const handleOnline = () => {
      void checkForUpdates({ force: true, silent: true });
    };
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        void checkForUpdates({ force: true, silent: true });
      }
    };
    const handleControllerChange = () => {
      void checkForUpdates({ force: true, silent: true });
    };
    const handleOpenChangelog = () => {
      setIsChangelogOpen(true);
      void checkForUpdates({ force: false, silent: true });
    };
    const handleManualCheck = (event: Event) => {
      const detail = (event as CustomEvent<{ silent?: boolean }>).detail;
      void checkForUpdates({ force: true, silent: detail?.silent ?? false });
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('online', handleOnline);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener(EVENT_OPEN_CHANGELOG, handleOpenChangelog);
    window.addEventListener(EVENT_CHECK_VERSION, handleManualCheck);
    navigator.serviceWorker?.addEventListener('controllerchange', handleControllerChange);

    return () => {
      window.clearTimeout(initialTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener(EVENT_OPEN_CHANGELOG, handleOpenChangelog);
      window.removeEventListener(EVENT_CHECK_VERSION, handleManualCheck);
      navigator.serviceWorker?.removeEventListener('controllerchange', handleControllerChange);
    };
  }, [checkForUpdates]);

  const handleApplyUpdate = async () => {
    setIsReloading(true);
    await clearCachesAndReload(remoteVersion?.version ?? APP_VERSION);
  };

  const changelogEntries = remoteVersion?.changelog?.length ? remoteVersion.changelog : APP_CHANGELOG;
  const hasBottomNavOnMobile =
    pathname !== '/chat' && pathname !== '/debt-chat' && !pathname.startsWith('/onboarding');
  const buildLabel = APP_BUILD_ID && APP_BUILD_ID !== APP_VERSION ? ` (${APP_BUILD_ID})` : '';

  return (
    <>
      {hasUpdate && remoteVersion && !bannerDismissed ? (
        <aside
          aria-live="polite"
          aria-label="Thông báo cập nhật phiên bản mới"
          className={cn(
            'fixed inset-x-3 z-50 md:inset-x-auto md:bottom-5 md:right-5 md:w-[400px]',
            hasBottomNavOnMobile ? 'bottom-22' : 'bottom-4',
          )}
        >
          <div className="rounded-2xl border border-emerald-200 bg-white/95 p-3.5 shadow-[0_18px_42px_-16px_rgba(15,23,42,0.28)] backdrop-blur-md">
            <div className="flex items-start gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-[#00a970]">
                <Sparkles className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-slate-900 sm:text-sm">
                    Có bản cập nhật mới v{remoteVersion.version}
                  </p>
                  <button
                    type="button"
                    onClick={() => setBannerDismissed(true)}
                    aria-label="Ẩn thông báo cập nhật"
                    className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
                <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">
                  {remoteVersion.latestRelease.title}
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={isReloading}
                    onClick={() => void handleApplyUpdate()}
                    className="h-8 rounded-xl bg-[#00bc7c] px-3 text-xs font-semibold text-white hover:bg-[#00a970]"
                  >
                    <RefreshCw className={cn('size-3.5', isReloading && 'animate-spin')} />
                    {isReloading ? 'Đang cập nhật…' : 'Cập nhật ngay'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setIsChangelogOpen(true)}
                    className="h-8 rounded-xl px-3 text-xs font-medium text-slate-700"
                  >
                    Xem thay đổi
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </aside>
      ) : null}

      <Dialog open={isChangelogOpen} onOpenChange={setIsChangelogOpen}>
        <DialogContent className="max-h-[88dvh] w-[min(34rem,calc(100vw-1.5rem))] overflow-x-hidden overflow-y-auto rounded-2xl p-4 sm:p-5">
          <DialogHeader>
            <div className="flex flex-wrap items-center gap-2 pr-8">
              <DialogTitle className="text-base sm:text-lg">Phiên bản &amp; Nhật ký cập nhật</DialogTitle>
              <Badge variant="outline" className="rounded-lg border-slate-200 bg-slate-50 font-mono text-[11px] text-slate-700">
                v{APP_VERSION}{buildLabel}
              </Badge>
              {hasUpdate && remoteVersion ? (
                <Badge className="rounded-lg bg-emerald-100 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100">
                  Có bản mới v{remoteVersion.version}
                </Badge>
              ) : (
                <Badge variant="secondary" className="rounded-lg bg-slate-100 text-[11px] text-slate-600">
                  Bản hiện tại
                </Badge>
              )}
            </div>
            <DialogDescription className="text-xs sm:text-sm">
              Kiểm tra bản phát hành mới nhất, xóa cache trình duyệt và xem chi tiết nâng cấp.
            </DialogDescription>
          </DialogHeader>

          {justUpdatedVersion ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-2.5 text-xs text-emerald-900">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
              <div className="min-w-0">
                <p className="font-semibold">Đã cập nhật thành công lên phiên bản v{justUpdatedVersion}</p>
                <p className="mt-0.5 text-emerald-800/90">Cache cũ đã được làm mới. Dưới đây là các tính năng mới vừa cập nhật.</p>
              </div>
            </div>
          ) : null}

          {hasUpdate && remoteVersion ? (
            <div className="space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="font-bold text-emerald-900">
                  Sẵn sàng nâng cấp: v{remoteVersion.version} ({remoteVersion.releasedAt})
                </p>
              </div>
              <p className="font-medium text-emerald-800">{remoteVersion.latestRelease.title}</p>
              <ul className="space-y-1.5 text-slate-700">
                {remoteVersion.latestRelease.highlights.map((item, idx) => (
                  <li key={`${item.type}-${idx}`} className="flex items-start gap-2">
                    <HighlightBadge type={item.type} />
                    <span className="min-w-0 flex-1 leading-relaxed">{item.text}</span>
                  </li>
                ))}
              </ul>
              <Button
                type="button"
                disabled={isReloading}
                onClick={() => void handleApplyUpdate()}
                className="h-9 w-full rounded-xl bg-[#00bc7c] text-xs font-semibold text-white hover:bg-[#00a970]"
              >
                <RefreshCw className={cn('size-3.5', isReloading && 'animate-spin')} />
                {isReloading ? 'Đang xóa cache & tải lại…' : `Xóa cache & Cập nhật lên v${remoteVersion.version}`}
              </Button>
            </div>
          ) : null}

          <div className="max-h-[45dvh] space-y-3 overflow-y-auto pr-1">
            {changelogEntries.map((entry, entryIdx) => {
              const isCurrent = entry.version === APP_VERSION;
              return (
                <section
                  key={entry.version}
                  className={cn(
                    'rounded-xl border p-3.5',
                    isCurrent ? 'border-emerald-200/90 bg-white' : 'border-slate-200 bg-slate-50/60',
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-lg bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
                        v{entry.version}
                      </span>
                      {entryIdx === 0 ? (
                        <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                          Mới nhất
                        </span>
                      ) : null}
                      {isCurrent ? (
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                          Đang chạy
                        </span>
                      ) : null}
                    </div>
                    <span className="text-[11px] tabular-nums text-slate-500">{entry.date}</span>
                  </div>
                  <h3 className="mt-2 text-xs font-semibold text-slate-900 sm:text-sm">{entry.title}</h3>
                  <ul className="mt-2 space-y-1.5 text-xs text-slate-600">
                    {entry.highlights.map((item, idx) => (
                      <li key={`${entry.version}-${idx}`} className="flex items-start gap-2">
                        <HighlightBadge type={item.type} />
                        <span className="min-w-0 flex-1 leading-relaxed">{item.text}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>

          <DialogFooter className="flex-row flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isChecking || isReloading}
              onClick={() => void checkForUpdates({ force: true, silent: false })}
              className="h-9 rounded-xl text-xs font-medium"
            >
              <RefreshCw className={cn('size-3.5', isChecking && 'animate-spin')} />
              {isChecking ? 'Đang kiểm tra…' : 'Kiểm tra cập nhật'}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isReloading}
              onClick={() => void handleApplyUpdate()}
              className="h-9 rounded-xl text-xs font-medium text-slate-700"
            >
              Xóa cache &amp; tải lại
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
