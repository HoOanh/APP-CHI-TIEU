'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { PiggyBank, Plus } from 'lucide-react';
import useSWR, { useSWRConfig } from 'swr';
import type { AccountItem } from '@/features/accounts/AccountsManager';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/useToast';
import { savingsTransferDescription, type SavingsAction } from '@/features/savings/savings-transfer';
import { notifyTransactionsChanged, onTransactionsChanged } from '@/lib/transaction-events';
import { formatCurrency, formatMoneyInput, parseMoneyInput } from '@/lib/utils';

type SavingsDialog = { action: 'create' } | { action: SavingsAction; jar: AccountItem };

async function loadAccounts() {
  const response = await fetch('/api/accounts');
  if (!response.ok) throw new Error('Không tải được danh sách hũ.');
  return {
    accounts: await response.json() as AccountItem[],
    canEdit: response.headers.get('X-Ledger-Role') !== 'viewer',
  };
}

export default function SavingsWorkspace() {
  const { data, error, isLoading, mutate } = useSWR('savings-accounts', loadAccounts);
  const { mutate: mutateGlobal } = useSWRConfig();
  const { showToast } = useToast();
  const [dialog, setDialog] = useState<SavingsDialog | null>(null);
  const [name, setName] = useState('');
  const [walletId, setWalletId] = useState('');
  const [amount, setAmount] = useState('');
  const [formError, setFormError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const lastRequest = useRef<{ payload: string; id: string } | null>(null);

  const accounts = data?.accounts ?? [];
  const jars = accounts.filter((account) => account.type === 'savings');
  const wallets = accounts.filter((account) => account.type !== 'savings' && account.type !== 'credit_card');
  const total = jars.reduce((sum, jar) => sum + jar.balance, 0);
  const isWithdrawal = dialog?.action === 'withdraw';

  useEffect(() => onTransactionsChanged(() => void mutate()), [mutate]);

  function openDialog(nextDialog: SavingsDialog) {
    setName('');
    setWalletId(String(wallets[0]?.id ?? ''));
    setAmount('');
    setFormError('');
    lastRequest.current = null;
    setDialog(nextDialog);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dialog || isSaving) return;

    const creating = dialog.action === 'create';
    const wallet = wallets.find((item) => String(item.id) === walletId);
    const value = parseMoneyInput(amount);
    if (creating ? !name.trim() : !wallet || !Number.isSafeInteger(value) || value <= 0) {
      setFormError(creating ? 'Nhập tên hũ.' : 'Chọn ví và nhập số tiền lớn hơn 0.');
      return;
    }

    let payload: Record<string, unknown>;
    if (dialog.action === 'create') {
      payload = { name: name.trim(), type: 'savings' };
    } else if (wallet) {
      const from = isWithdrawal ? dialog.jar : wallet;
      const to = isWithdrawal ? wallet : dialog.jar;
      payload = {
        type: 'transfer',
        savings_action: dialog.action,
        ledger_id: dialog.jar.ledger_id,
        account_id: from.id,
        to_account_id: to.id,
        amount: value,
        description: savingsTransferDescription(dialog.action, dialog.jar.name),
      };
      const serialized = JSON.stringify(payload);
      if (lastRequest.current?.payload !== serialized) {
        lastRequest.current = { payload: serialized, id: crypto.randomUUID() };
      }
      payload.client_request_id = lastRequest.current.id;
    } else {
      return;
    }

    setIsSaving(true);
    setFormError('');
    try {
      const response = await fetch(creating ? '/api/accounts' : '/api/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(result?.error || 'Không thể lưu. Hãy thử lại.');
      }

      setDialog(null);
      showToast(creating ? 'Đã tạo hũ' : isWithdrawal ? 'Đã rút tiền' : 'Đã bỏ tiền vào hũ', 'success');
      notifyTransactionsChanged();
      void mutateGlobal((key) => typeof key === 'string' && (key === '/api/accounts' || key.startsWith('/api/dashboard')));
    } catch (failure) {
      setFormError(failure instanceof Error ? failure.message : 'Không thể lưu. Hãy thử lại.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className="mx-auto max-w-7xl space-y-5 px-4 py-5 md:px-8 md:py-7">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Hũ tiết kiệm</h1>
          {data ? <p className="mt-1 text-sm text-slate-600">Đang để dành <strong className="text-emerald-700">{formatCurrency(total)}</strong></p> : null}
        </div>
        {data?.canEdit ? <Button onClick={() => openDialog({ action: 'create' })}><Plus className="size-4" /> Tạo hũ</Button> : null}
      </div>

      {isLoading ? <Skeleton className="h-28 rounded-2xl" /> : null}
      {error ? <div role="alert" className="flex items-center justify-between rounded-xl border bg-white p-4 text-sm">Không tải được danh sách hũ.<Button variant="outline" onClick={() => void mutate()}>Thử lại</Button></div> : null}
      {data && !jars.length ? <p className="rounded-2xl border bg-white p-5 text-sm text-slate-600">Chưa có hũ tiết kiệm.</p> : null}
      {data?.canEdit && jars.length > 0 && wallets.length === 0 ? (
        <p className="text-sm text-slate-600">Cần <Link href="/settings/accounts" className="font-medium text-emerald-700 underline">thêm ví tiền</Link> để bỏ thêm hoặc rút tiền từ hũ.</p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {jars.map((jar) => (
          <article key={jar.id} className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><PiggyBank className="size-5" /></span>
              <div className="min-w-0">
                <h2 className="break-words text-sm font-semibold text-slate-800">{jar.name}</h2>
                <p className="text-lg font-semibold tabular-nums text-slate-900">{formatCurrency(jar.balance)}</p>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {data?.canEdit ? <>
                <Button size="sm" disabled={!wallets.length} onClick={() => openDialog({ action: 'deposit', jar })}>Bỏ thêm</Button>
                <Button size="sm" variant="outline" disabled={!wallets.length || jar.balance <= 0} onClick={() => openDialog({ action: 'withdraw', jar })}>Rút tiền</Button>
              </> : null}
              <Link href={`/expenses?account_id=${jar.id}&month=all`} className="px-1 text-xs font-medium text-emerald-700 hover:underline">Lịch sử</Link>
            </div>
          </article>
        ))}
      </div>

      <Dialog open={dialog !== null} onOpenChange={(open) => { if (!open && !isSaving) setDialog(null); }}>
        {dialog ? (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{dialog.action === 'create' ? 'Tạo hũ tiết kiệm' : isWithdrawal ? 'Rút tiền' : 'Bỏ thêm tiền'}</DialogTitle>
              <DialogDescription>{dialog.action === 'create' ? 'Đặt tên cho khoản tiền muốn để dành.' : dialog.jar.name}</DialogDescription>
            </DialogHeader>
            <form onSubmit={submit} className="space-y-4">
              {dialog.action === 'create' ? (
                <div className="space-y-2">
                  <Label htmlFor="savings-name">Tên hũ</Label>
                  <Input id="savings-name" maxLength={60} value={name} onChange={(event) => setName(event.target.value)} required />
                </div>
              ) : (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="savings-wallet">{isWithdrawal ? 'Chuyển về ví' : 'Lấy từ ví'}</Label>
                    <Select value={walletId} onValueChange={setWalletId}>
                      <SelectTrigger id="savings-wallet" className="w-full"><SelectValue placeholder="Chọn ví" /></SelectTrigger>
                      <SelectContent>{wallets.map((wallet) => <SelectItem key={wallet.id} value={String(wallet.id)}>{wallet.name} · {formatCurrency(wallet.balance)}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="savings-amount">Số tiền</Label>
                    <Input id="savings-amount" inputMode="numeric" value={amount} onChange={(event) => setAmount(formatMoneyInput(event.target.value))} required />
                  </div>
                </>
              )}
              {formError ? <p role="alert" className="text-sm text-red-700">{formError}</p> : null}
              <DialogFooter>
                <Button type="submit" disabled={isSaving}>{isSaving ? 'Đang lưu…' : dialog.action === 'create' ? 'Tạo hũ' : isWithdrawal ? 'Rút tiền' : 'Bỏ vào hũ'}</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        ) : null}
      </Dialog>
    </section>
  );
}
