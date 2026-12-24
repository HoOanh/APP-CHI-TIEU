import { parseSimpleChatTransaction } from './chat-transaction-text.ts';
import { normalizeViText } from './debt-chat-parser.ts';
import type { FastPathAccount, FastPathTransferMatch } from './fast-path-parser.ts';
import { savingsTransferDescription, type SavingsAction } from '../savings/savings-transfer.ts';

const depositPrefix = /^(?:đã\s+)?(?:tiết\s+kiệm|để\s+dành|(?:bỏ|nạp|gửi)(?:\s+tiền)?(?:\s+(?:vào|thêm vào))?\s+h[ũủu])(?=\s|$)\s*/iu;
const withdrawPrefix = /^(?:đã\s+)?(?:rút|lấy)(?:\s+tiền)?(?:\s+(?:ra|từ|ra từ))?\s+h[ũủu](?=\s|$)\s*/iu;
const amountFirst = /^(?:đã\s+)?(?:(rút|lấy)|bỏ|nạp|gửi)(?:\s+tiền)?\s+(.+?)\s+(?:vào|từ)\s+h[ũủu](?=\s|$)\s*/iu;

function jarAlias(value: string) {
  return normalizeViText(value).replace(/^hu(?: tiet kiem)?\s+|^tiet kiem\s+/u, '');
}

export function parseSavingsChat(input: {
  message: string;
  today: string;
  accounts: Array<FastPathAccount & { type: string }>;
  accountId?: number | null;
}): { action: SavingsAction; transfer: FastPathTransferMatch } | { error: string } | null {
  const text = input.message.normalize('NFC').trim();
  const deposit = text.match(depositPrefix);
  const withdraw = text.match(withdrawPrefix);
  const reordered = !deposit && !withdraw ? text.match(amountFirst) : null;
  const prefix = deposit ?? withdraw ?? reordered;
  if (!prefix) return null;

  const action: SavingsAction = withdraw || reordered?.[1] ? 'withdraw' : 'deposit';
  const remainder = text.slice(prefix[0].length);
  const parsed = parseSimpleChatTransaction(reordered ? `${reordered[2]} ${remainder}` : remainder, input.today);
  if (!parsed) {
    return { error: 'Ghi tên hũ và một số tiền, ví dụ “bỏ hũ Đám tiệc 500k” hoặc “rút hũ Đám tiệc 200k”.' };
  }

  const jars = input.accounts.filter((account) => account.type === 'savings');
  const exact = jars.filter((account) => normalizeViText(account.name) === normalizeViText(parsed.description));
  const candidates = exact.length ? exact : jars.filter((account) => jarAlias(account.name) === jarAlias(parsed.description));
  if (candidates.length !== 1) {
    return {
      error: candidates.length
        ? 'Có nhiều hũ trùng tên. Hãy ghi đúng tên đầy đủ của hũ trong mục Tiết kiệm.'
        : `Chưa thấy hũ “${parsed.description}”. Hãy kiểm tra tên hoặc tạo hũ trong mục Tiết kiệm.`,
    };
  }

  const jar = candidates[0];
  const wallets = input.accounts.filter((account) => ['cash', 'bank', 'ewallet'].includes(account.type));
  const wallet = input.accountId
    ? wallets.find((account) => account.id === input.accountId)
    : wallets.find((account) => account.isDefault) ?? wallets[0];
  if (!wallet) return { error: 'Hãy chọn một ví tiền mặt, ngân hàng hoặc ví điện tử trong Ghi nhanh.' };

  const from = action === 'deposit' ? wallet : jar;
  const to = action === 'deposit' ? jar : wallet;
  return {
    action,
    transfer: {
      amount: parsed.amount,
      date: parsed.date,
      description: savingsTransferDescription(action, jar.name),
      fromAccountId: from.id,
      fromAccountName: from.name,
      toAccountId: to.id,
      toAccountName: to.name,
    },
  };
}
