'use client';

import Image from 'next/image';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { signIn } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { BadgeCheck } from 'lucide-react';
import { getLoginErrorMessage } from '@/features/auth/login-error';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

const loginSchema = z.object({
  mode: z.enum(['login', 'register']),
  name: z.string().trim().max(80, 'Tên hiển thị tối đa 80 ký tự.'),
  email: z.string().trim().email('Email không hợp lệ.'),
  password: z.string().min(1, 'Nhập mật khẩu.'),
}).superRefine((values, context) => {
  if (values.mode !== 'register') return;
  if (!values.name) {
    context.addIssue({ code: 'custom', path: ['name'], message: 'Nhập tên hiển thị.' });
  }
  if (values.password.length < 10) {
    context.addIssue({ code: 'custom', path: ['password'], message: 'Mật khẩu cần ít nhất 10 ký tự.' });
  }
});

type LoginFormValues = z.infer<typeof loginSchema>;

const subscribeToNothing = () => () => {};

export function LoginPage() {
  const router = useRouter();
  const oauthError = useSyncExternalStore(
    subscribeToNothing,
    () => getLoginErrorMessage(new URLSearchParams(window.location.search)),
    () => null,
  );
  const rawRedirect = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('redirectTo') : null;
  const redirectTo = rawRedirect && rawRedirect.startsWith('/') && !rawRedirect.startsWith('//')
    ? rawRedirect
    : '/';
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotStatus, setForgotStatus] = useState<{ type: 'idle' | 'success' | 'error'; message?: string }>({ type: 'idle' });
  const [isSendingReset, setIsSendingReset] = useState(false);
  const form = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { mode: 'login', name: '', email: '', password: '' },
  });
  const mode = useWatch({ control: form.control, name: 'mode' });
  const isRegistering = mode === 'register';

  useEffect(() => {
    let isActive = true;
    fetch('/api/auth/providers')
      .then(async (response) => response.ok
        ? await response.json() as Record<string, unknown>
        : {})
      .then((providers) => {
        if (isActive) setGoogleEnabled(Boolean(providers.google));
      })
      .catch(() => {
        if (isActive) setGoogleEnabled(false);
      });

    return () => { isActive = false; };
  }, []);

  async function handleCredentials(values: LoginFormValues) {
    form.clearErrors('root.server');
    try {
      if (isRegistering) {
        const response = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: values.name, email: values.email, password: values.password }),
        });
        const data = await response.json() as { error?: string };
        if (!response.ok) throw new Error(data.error || 'Không thể tạo tài khoản.');
      }

      const result = await signIn('credentials', {
        email: values.email,
        password: values.password,
        redirect: false,
      });
      if (!result || result.error) throw new Error('Email hoặc mật khẩu không đúng.');

      router.replace(redirectTo);
      router.refresh();
    } catch (submissionError) {
      form.setError('root.server', {
        type: 'server',
        message: submissionError instanceof Error ? submissionError.message : 'Không thể đăng nhập.',
      });
    }
  }

  function changeMode(value: string) {
    if (value !== 'login' && value !== 'register') return;
    form.setValue('mode', value);
    form.clearErrors();
  }

  async function handleForgotPassword(event: React.FormEvent) {
    event.preventDefault();
    const normalized = forgotEmail.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(normalized)) {
      setForgotStatus({ type: 'error', message: 'Vui lòng nhập email hợp lệ.' });
      return;
    }
    setIsSendingReset(true);
    setForgotStatus({ type: 'idle' });
    try {
      const response = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalized }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error || 'Không thể gửi email đặt lại mật khẩu.');
      }
      setForgotStatus({
        type: 'success',
        message: 'Nếu email tồn tại trong hệ thống, liên kết đặt lại mật khẩu đã được gửi.',
      });
    } catch (error) {
      setForgotStatus({
        type: 'error',
        message: error instanceof Error ? error.message : 'Không thể gửi email đặt lại mật khẩu.',
      });
    } finally {
      setIsSendingReset(false);
    }
  }

  return (
    <main className="relative isolate min-h-dvh overflow-x-hidden bg-[#fbfcfc] text-[#344554]">
      <div aria-hidden className="absolute -right-64 -top-64 -z-10 hidden size-[56rem] rounded-full bg-[#00bc7c] lg:block" />
      <div aria-hidden className="absolute -right-52 -top-44 -z-10 hidden size-[46rem] rounded-full border border-white/45 lg:block" />

      <div className="mx-auto grid min-h-dvh max-w-[1280px] content-start items-center lg:grid-cols-[1.15fr_0.85fr] lg:content-center lg:gap-12 lg:px-12 lg:py-10 xl:px-16">
        <section className="relative w-full overflow-hidden bg-[#00bc7c] px-6 pb-20 pt-8 text-white lg:max-w-xl lg:overflow-visible lg:bg-transparent lg:p-0 lg:text-[#344554]">
          <div aria-hidden className="absolute -right-28 -top-48 size-[30rem] rounded-full border border-white/30 lg:hidden" />
          <div className="relative flex items-center gap-3">
            <span className="flex h-12 w-16 items-center justify-center rounded-2xl bg-white lg:-ml-2 lg:h-14 lg:w-20 lg:bg-transparent">
              <Image src="/arc-irobot.png" alt="" width={112} height={76} priority className="h-9 w-auto object-contain lg:h-14" />
            </span>
            <span className="text-xl font-semibold tracking-[-0.04em]">ARC Irobot</span>
          </div>

          <h1 className="relative mt-9 text-[clamp(2.5rem,12vw,3.4rem)] font-semibold leading-[1.02] tracking-[-0.06em] lg:mt-20 lg:text-[clamp(3.5rem,6vw,5.5rem)]">
            Tiền của bạn,
            <span className="block lg:text-[#00bc7c]">vào khuôn.</span>
          </h1>
          <p className="relative mt-4 max-w-md text-[15px] font-medium leading-6 lg:mt-7 lg:text-lg lg:font-normal lg:leading-7 lg:text-slate-500">
            Theo dõi ví, chi tiêu và ngân sách gọn gàng, rõ ràng mỗi ngày.
          </p>
          <ul className="mt-10 hidden flex-wrap gap-x-7 gap-y-3 text-sm font-medium text-slate-600 lg:flex">
            <li className="flex items-center gap-2"><BadgeCheck aria-hidden className="size-4 text-[#00bc7c]" /> Số dư ví theo thời gian thực</li>
            <li className="flex items-center gap-2"><BadgeCheck aria-hidden className="size-4 text-[#00bc7c]" /> Ghi giao dịch bằng AI</li>
          </ul>
        </section>

        <section className="relative -mt-10 w-full px-5 pb-10 lg:mt-0 lg:max-w-[420px] lg:justify-self-end lg:px-0 lg:pb-0">
          <div className="mx-auto max-w-[420px] rounded-[28px] bg-white p-5 shadow-[0_30px_70px_-35px_rgba(19,49,41,0.45)] sm:p-8">
            <h2 className="mb-5 text-2xl font-semibold tracking-[-0.04em]">
              {isRegistering ? 'Tạo tài khoản' : 'Đăng nhập để tiếp tục'}
            </h2>

            {oauthError ? (
              <p role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm leading-[22px] text-red-700">
                {oauthError}
              </p>
            ) : null}

            <Tabs
              value={isRegistering ? 'register' : 'login'}
              onValueChange={changeMode}
              className="gap-5"
            >
              <TabsList aria-label="Chọn đăng nhập hoặc đăng ký" className="grid h-11 w-full grid-cols-2">
                <TabsTrigger value="login">Đăng nhập</TabsTrigger>
                <TabsTrigger value="register">Đăng ký</TabsTrigger>
              </TabsList>

              <TabsContent value={isRegistering ? 'register' : 'login'}>
            <form className="space-y-4" noValidate onSubmit={form.handleSubmit(handleCredentials)}>
                  {isRegistering ? (
                    <div className="space-y-2">
                      <Label htmlFor="login-name">Tên hiển thị</Label>
                      <Input
                        id="login-name"
                        autoComplete="name"
                        className="h-11 rounded-xl px-3"
                        placeholder="Tên hiển thị"
                    aria-invalid={Boolean(form.formState.errors.name)}
                    {...form.register('name')}
                      />
                  <FieldError message={form.formState.errors.name?.message} />
                    </div>
                  ) : null}

                  <div className="space-y-2">
                    <Label htmlFor="login-email">Email</Label>
                    <Input
                      id="login-email"
                      autoComplete="email"
                      className="h-11 rounded-xl px-3"
                      placeholder="email@example.com"
                      type="email"
                  aria-invalid={Boolean(form.formState.errors.email)}
                  {...form.register('email')}
                    />
                <FieldError message={form.formState.errors.email?.message} />
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="login-password">Mật khẩu</Label>
                      {!isRegistering ? (
                        <button
                          type="button"
                          onClick={() => {
                            setForgotEmail(form.getValues('email') || '');
                            setForgotStatus({ type: 'idle' });
                            setForgotOpen(true);
                          }}
                          className="text-xs font-medium text-emerald-700 hover:underline"
                        >
                          Quên mật khẩu?
                        </button>
                      ) : null}
                    </div>
                    <Input
                      id="login-password"
                      autoComplete={isRegistering ? 'new-password' : 'current-password'}
                      className="h-11 rounded-xl px-3"
                      placeholder="Nhập mật khẩu"
                      type="password"
                  aria-invalid={Boolean(form.formState.errors.password)}
                  {...form.register('password')}
                    />
                    {isRegistering ? (
                      <p className="text-xs text-muted-foreground">Ít nhất 10 ký tự.</p>
                    ) : null}
                <FieldError message={form.formState.errors.password?.message} />
                  </div>

                  {form.formState.errors.root?.server?.message ? (
                    <p role="alert" className="rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                      {form.formState.errors.root.server.message}
                    </p>
                  ) : null}

                  <Button
                    type="submit"
                    size="lg"
                    disabled={form.formState.isSubmitting}
                    className="h-12 w-full rounded-xl bg-[#00bc7c] text-[15px] font-semibold shadow-[0_12px_24px_-12px_rgba(0,188,124,0.8)] hover:bg-[#00a970]"
                  >
                    {form.formState.isSubmitting
                      ? 'Đang xử lý…'
                      : isRegistering ? 'Tạo tài khoản' : 'Đăng nhập'}
                  </Button>
                </form>
              </TabsContent>
            </Tabs>

            {googleEnabled ? (
              <>
                <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
                  <span className="h-px flex-1 bg-border" />
                  hoặc tiếp tục với
                  <span className="h-px flex-1 bg-border" />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  onClick={() => signIn('google', { redirectTo })}
                  className="h-11 w-full rounded-xl border-slate-200 text-sm font-semibold"
                >
                  <GoogleMark />
                  Google
                </Button>
              </>
            ) : null}

            <p className="mt-5 text-center text-xs leading-5 text-slate-500">
              Dữ liệu của bạn được tách riêng theo từng tài khoản.
            </p>
          </div>
        </section>
      </div>

      <Dialog open={forgotOpen} onOpenChange={setForgotOpen}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>Quên mật khẩu</DialogTitle>
            <DialogDescription>
              Nhập email tài khoản để nhận liên kết đặt lại mật khẩu (hiệu lực 30 phút).
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={handleForgotPassword}>
            <div className="space-y-2">
              <Label htmlFor="forgot-email">Email</Label>
              <Input
                id="forgot-email"
                type="email"
                placeholder="email@example.com"
                className="h-11 rounded-xl"
                value={forgotEmail}
                onChange={(event) => setForgotEmail(event.target.value)}
              />
            </div>
            {forgotStatus.message ? (
              <p
                role="alert"
                className={
                  forgotStatus.type === 'error'
                    ? 'rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-xs text-destructive'
                    : 'rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800'
                }
              >
                {forgotStatus.message}
              </p>
            ) : null}
            <Button type="submit" disabled={isSendingReset} className="h-11 w-full rounded-xl font-semibold">
              {isSendingReset ? 'Đang gửi…' : 'Gửi liên kết đặt lại'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </main>
  );
}

function FieldError({ message }: { message?: string }) {
  return message ? <p role="alert" className="text-xs font-medium text-destructive">{message}</p> : null;
}

function GoogleMark() {
  return (
    <svg className="size-4" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4" />
      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18A11 11 0 0 0 1 12c0 1.77.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05" />
      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.02 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
    </svg>
  );
}
