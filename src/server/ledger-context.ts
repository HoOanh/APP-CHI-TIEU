import 'server-only';

import type { Client } from '@libsql/client';
import type { LedgerKind, LedgerRole } from '@/server/ledger-access';
import {
  isPersonaId,
  parseEnabledModulesJson,
  resolveModulesForPersonas,
  type EnabledModules,
  type PersonaId,
} from '@/lib/modules';

export interface UserLedgerContext {
  ledgerId: number;
  activeLedgerName: string;
  activeLedgerKind: LedgerKind;
  activeLedgerRole: LedgerRole;
  defaultAccountId: number;
  primaryPersona: PersonaId;
  personas: PersonaId[];
  modules: EnabledModules;
  onboardedAt: string | null;
}

export async function ensureUserLedgerAndAccount(
  db: Client,
  userId: number,
): Promise<{
  ledgerId: number;
  ledgerName: string;
  ledgerKind: LedgerKind;
  role: LedgerRole;
  defaultAccountId: number;
}> {
  // Fast single-query hot path for existing users with active ledger + default account
  const hotRes = await db.execute({
    sql: `SELECT l.id AS ledger_id,
                 l.name AS ledger_name,
                 l.kind AS ledger_kind,
                 COALESCE(lm.role, CASE WHEN l.owner_id = ? THEN 'owner' END) AS role,
                 (
                   SELECT a.id FROM accounts a
                   WHERE a.ledger_id = l.id AND a.archived = 0
                   ORDER BY a.is_default DESC, a.id ASC
                   LIMIT 1
                 ) AS default_account_id
          FROM user_profiles p
          JOIN ledgers l ON l.id = p.active_ledger_id
          LEFT JOIN ledger_members lm ON lm.ledger_id = l.id AND lm.user_id = ?
          WHERE p.user_id = ?
            AND (l.owner_id = ? OR lm.user_id IS NOT NULL)
          LIMIT 1`,
    args: [userId, userId, userId, userId],
  });

  const hotRow = hotRes.rows[0];
  if (hotRow && Number(hotRow.ledger_id) > 0 && Number(hotRow.default_account_id) > 0) {
    return {
      ledgerId: Number(hotRow.ledger_id),
      ledgerName: String(hotRow.ledger_name || 'Ví cá nhân'),
      ledgerKind: hotRow.ledger_kind === 'family' || hotRow.ledger_kind === 'business' ? hotRow.ledger_kind : 'personal',
      role: hotRow.role === 'viewer' || hotRow.role === 'editor' ? hotRow.role : 'owner',
      defaultAccountId: Number(hotRow.default_account_id),
    };
  }

  let ledgerId = hotRow ? Number(hotRow.ledger_id || 0) : 0;
  let ledgerName = hotRow ? String(hotRow.ledger_name || 'Ví cá nhân') : 'Ví cá nhân';
  let ledgerKind: LedgerKind = hotRow && (hotRow.ledger_kind === 'family' || hotRow.ledger_kind === 'business')
    ? hotRow.ledger_kind
    : 'personal';
  let role: LedgerRole = hotRow && (hotRow.role === 'viewer' || hotRow.role === 'editor')
    ? hotRow.role
    : 'owner';

  if (!ledgerId) {
    const existingMemberLedger = await db.execute({
      sql: `SELECT l.id, l.name, l.kind, COALESCE(lm.role, CASE WHEN l.owner_id = ? THEN 'owner' END) AS role
            FROM ledgers l
            LEFT JOIN ledger_members lm ON lm.ledger_id = l.id AND lm.user_id = ?
            WHERE l.owner_id = ? OR lm.user_id = ?
            ORDER BY CASE WHEN l.owner_id = ? THEN 0 ELSE 1 END, l.id ASC
            LIMIT 1`,
      args: [userId, userId, userId, userId, userId],
    });

    if (existingMemberLedger.rows[0]) {
      const row = existingMemberLedger.rows[0];
      ledgerId = Number(row.id);
      ledgerName = String(row.name || 'Ví cá nhân');
      ledgerKind = row.kind === 'family' || row.kind === 'business' ? row.kind : 'personal';
      role = row.role === 'viewer' || row.role === 'editor' ? row.role : 'owner';
    } else {
      const created = await db.execute({
        sql: "INSERT INTO ledgers (owner_id, name, kind, currency) VALUES (?, 'Ví cá nhân', 'personal', 'VND')",
        args: [userId],
      });
      ledgerId = Number(created.lastInsertRowid);
      await db.execute({
        sql: `INSERT INTO ledger_members (ledger_id, user_id, role)
              VALUES (?, ?, 'owner') ON CONFLICT(ledger_id, user_id) DO NOTHING`,
        args: [ledgerId, userId],
      });
    }

    await db.execute({
      sql: `INSERT INTO user_profiles (user_id, primary_persona, personas_json, enabled_modules_json, active_ledger_id)
            VALUES (?, 'speed_tracker', '["speed_tracker"]', '{}', ?)
            ON CONFLICT(user_id) DO UPDATE SET active_ledger_id = excluded.active_ledger_id`,
      args: [userId, ledgerId],
    });
  }

  let defaultAccountId = hotRow ? Number(hotRow.default_account_id || 0) : 0;
  if (!defaultAccountId) {
    const defaultAccountRes = await db.execute({
      sql: `SELECT id FROM accounts
            WHERE ledger_id = ? AND archived = 0
            ORDER BY is_default DESC, id ASC
            LIMIT 1`,
      args: [ledgerId],
    });
    defaultAccountId = Number(defaultAccountRes.rows[0]?.id || 0);
  }

  if (!defaultAccountId) {
    const createdAccount = await db.execute({
      sql: "INSERT INTO accounts (ledger_id, user_id, name, type, initial_balance, is_default) VALUES (?, ?, 'Ví chính', 'cash', 0, 1)",
      args: [ledgerId, userId],
    });
    defaultAccountId = Number(createdAccount.lastInsertRowid);
  }

  return { ledgerId, ledgerName, ledgerKind, role, defaultAccountId };
}

export async function getUserLedgerContext(
  db: Client,
  userId: number,
): Promise<UserLedgerContext> {
  // Single-query hot path combining user profile, active ledger, membership role, and default account
  const result = await db.execute({
    sql: `SELECT u.onboarded_at,
                 p.primary_persona, p.personas_json, p.enabled_modules_json,
                 l.id AS ledger_id, l.name AS ledger_name, l.kind AS ledger_kind,
                 COALESCE(lm.role, CASE WHEN l.owner_id = ? THEN 'owner' END) AS role,
                 (
                   SELECT a.id FROM accounts a
                   WHERE a.ledger_id = l.id AND a.archived = 0
                   ORDER BY a.is_default DESC, a.id ASC
                   LIMIT 1
                 ) AS default_account_id
          FROM users u
          LEFT JOIN user_profiles p ON p.user_id = u.id
          LEFT JOIN ledgers l ON l.id = p.active_ledger_id
          LEFT JOIN ledger_members lm ON lm.ledger_id = l.id AND lm.user_id = u.id
          WHERE u.id = ?
          LIMIT 1`,
    args: [userId, userId],
  });
  const row = result.rows[0];
  const hasValidLedger = Boolean(
    row && Number(row.ledger_id) > 0 && Number(row.default_account_id) > 0 && row.role,
  );

  let ledgerId: number;
  let ledgerName: string;
  let ledgerKind: LedgerKind;
  let role: LedgerRole;
  let defaultAccountId: number;

  if (hasValidLedger && row) {
    ledgerId = Number(row.ledger_id);
    ledgerName = String(row.ledger_name || 'Ví cá nhân');
    ledgerKind = row.ledger_kind === 'family' || row.ledger_kind === 'business' ? row.ledger_kind : 'personal';
    role = row.role === 'viewer' || row.role === 'editor' ? row.role : 'owner';
    defaultAccountId = Number(row.default_account_id);
  } else {
    const ensured = await ensureUserLedgerAndAccount(db, userId);
    ledgerId = ensured.ledgerId;
    ledgerName = ensured.ledgerName;
    ledgerKind = ensured.ledgerKind;
    role = ensured.role;
    defaultAccountId = ensured.defaultAccountId;
  }

  const primaryPersona: PersonaId = isPersonaId(row?.primary_persona)
    ? row.primary_persona
    : 'speed_tracker';

  let personas: PersonaId[] = [primaryPersona];
  if (typeof row?.personas_json === 'string') {
    try {
      const parsed: unknown = JSON.parse(row.personas_json);
      if (Array.isArray(parsed)) {
        const filtered = parsed.filter(isPersonaId);
        if (filtered.length > 0) personas = filtered;
      }
    } catch {
      // Keep fallback
    }
  }

  const modules = row?.enabled_modules_json
    ? parseEnabledModulesJson(row.enabled_modules_json, personas)
    : resolveModulesForPersonas(personas);

  return {
    ledgerId,
    activeLedgerName: ledgerName,
    activeLedgerKind: ledgerKind,
    activeLedgerRole: role,
    defaultAccountId,
    primaryPersona,
    personas,
    modules,
    onboardedAt: row?.onboarded_at ? String(row.onboarded_at) : null,
  };
}
