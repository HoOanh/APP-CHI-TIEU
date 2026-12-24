'use client';

import { RecurringRulesManager } from '@/features/recurring/RecurringRulesManager';
import { ShortcutsSettings } from '@/features/shortcuts/ShortcutsSettings';
import { SettingsShell } from '@/features/settings/SettingsShell';

export default function SettingsAutomationPage() {
  return (
    <SettingsShell
      title="Định kỳ & Phím tắt"
      description="Lịch nhắc hóa đơn định kỳ, phím tắt iPhone và quy tắc phân loại sẵn."
    >
      <RecurringRulesManager />
      <ShortcutsSettings />
    </SettingsShell>
  );
}
