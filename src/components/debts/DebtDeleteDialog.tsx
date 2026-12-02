'use client';

import { useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/useToast';
import { notifyTransactionsChanged } from '@/lib/transaction-events';

interface DebtDeleteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  debtId: string | number | null;
  debtName: string;
  onDeleted: () => void | Promise<void>;
}

export function DebtDeleteDialog({
  open,
  onOpenChange,
  debtId,
  debtName,
  onDeleted,
}: DebtDeleteDialogProps) {
  const [deleteExpenses, setDeleteExpenses] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { showToast } = useToast();

  const handleConfirmDelete = async () => {
    if (!debtId || deleting) return;
    setDeleting(true);
    try {
      const res = await fetch(
        `/api/debts/${debtId}?delete_expenses=${deleteExpenses ? '1' : '0'}`,
        { method: 'DELETE' },
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Không thể xóa khoản công nợ');
      }
      showToast(`Đã xóa khoản "${debtName}"`);
      onOpenChange(false);
      notifyTransactionsChanged();
      await onDeleted();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Không thể xóa công nợ', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="rounded-2xl">
        <AlertDialogHeader>
          <AlertDialogTitle>Xóa khoản công nợ?</AlertDialogTitle>
          <AlertDialogDescription>
            Khoản <strong>{debtName}</strong> và toàn bộ lịch sử thanh toán của khoản này sẽ bị xóa vĩnh viễn.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
          <div>
            <p className="font-semibold text-slate-800">Xóa luôn giao dịch ví đã đồng bộ</p>
            <p className="text-slate-500">Hoàn tác các khoản thu/chi phát sinh từ khoản nợ này</p>
          </div>
          <Switch checked={deleteExpenses} onCheckedChange={setDeleteExpenses} />
        </label>
        <AlertDialogFooter>
          <AlertDialogCancel className="rounded-xl" disabled={deleting}>Hủy</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              e.preventDefault();
              void handleConfirmDelete();
            }}
            disabled={deleting}
            className="rounded-xl bg-rose-600 text-white hover:bg-rose-700"
          >
            {deleting ? 'Đang xóa...' : 'Xác nhận xóa'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
