'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  LoaderCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldCheck,
  Trash2,
  Wifi,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/useToast';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { AiProviderView, AiProtocol } from '@/features/ai/ai-provider';
import { DEFAULT_AI_PREFERENCES, type AiPreferences } from '@/features/ai/ai-defaults';

interface ProviderPreset {
  label: string;
  protocol: AiProtocol;
  base_url: string;
}

interface ProviderResponse {
  providers: AiProviderView[];
  presets: ProviderPreset[];
  fallbackAvailable: boolean;
  fallbackSource: 'account' | 'server' | 'none';
  preferences?: AiPreferences;
}

interface DiscoveredModel {
  model_id: string;
  label: string;
}

interface ProviderEdit {
  label: string;
  base_url: string;
}

const providerFormSchema = z.object({
  label: z.string().trim().min(1, 'Nhập tên provider').max(80),
  protocol: z.enum(['gemini', 'openai_compatible']),
  base_url: z.string().trim().pipe(z.url('Nhập URL hợp lệ')),
  api_key: z.string().trim().min(8, 'API key phải có ít nhất 8 ký tự'),
});
type ProviderFormValues = z.infer<typeof providerFormSchema>;

async function readJsonSafe<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

function getOrderedProviderModels(provider: AiProviderView) {
  return [...provider.models].sort((a, b) => {
    if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
    const aPrimary = provider.default_model_id === a.model_id ? 0 : 1;
    const bPrimary = provider.default_model_id === b.model_id ? 0 : 1;
    if (aPrimary !== bPrimary) return aPrimary - bPrimary;
    return a.position - b.position || a.id - b.id;
  });
}

export function AiProvidersSettings() {
  const [providers, setProviders] = useState<AiProviderView[]>([]);
  const [presets, setPresets] = useState<ProviderPreset[]>([]);
  const [fallbackAvailable, setFallbackAvailable] = useState(false);
  const [fallbackSource, setFallbackSource] = useState<ProviderResponse['fallbackSource']>('none');
  const [preferences, setPreferences] = useState<AiPreferences>(DEFAULT_AI_PREFERENCES);
  const [presetIndex, setPresetIndex] = useState('0');
  const providerForm = useForm<ProviderFormValues>({
    resolver: zodResolver(providerFormSchema),
    defaultValues: {
      label: 'Google Gemini',
      protocol: 'gemini',
      base_url: 'https://generativelanguage.googleapis.com/v1beta',
      api_key: '',
    },
  });
  const label = useWatch({ control: providerForm.control, name: 'label' });
  const protocol = useWatch({ control: providerForm.control, name: 'protocol' });
  const baseUrl = useWatch({ control: providerForm.control, name: 'base_url' });
  const apiKey = useWatch({ control: providerForm.control, name: 'api_key' });
  const [manualModels, setManualModels] = useState<Record<number, string>>({});
  const [discovered, setDiscovered] = useState<Record<number, DiscoveredModel[]>>({});
  const [discoverQueries, setDiscoverQueries] = useState<Record<number, string>>({});
  const [selected, setSelected] = useState<Record<number, string[]>>({});
  const [keyEdits, setKeyEdits] = useState<Record<number, string>>({});
  const [providerEdits, setProviderEdits] = useState<Record<number, ProviderEdit>>({});
  const [createError, setCreateError] = useState<string | null>(null);
  const [systemManualModel, setSystemManualModel] = useState('');
  const [systemDiscovered, setSystemDiscovered] = useState<DiscoveredModel[]>([]);
  const [systemQuery, setSystemQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const { showToast } = useToast();

  const applyProviderData = useCallback((data: ProviderResponse) => {
    setProviders(data.providers);
    setPresets(data.presets);
    setFallbackAvailable(data.fallbackAvailable);
    setFallbackSource(data.fallbackSource);
    if (data.preferences) {
      setPreferences(data.preferences);
    }
  }, []);

  const loadProviders = useCallback(async () => {
    const response = await fetch('/api/ai/providers');
    if (!response.ok) throw new Error('Không thể tải cấu hình AI.');
    const data = await readJsonSafe<ProviderResponse>(response);
    if (!data) throw new Error('Dữ liệu cấu hình AI không hợp lệ.');
    applyProviderData(data);
  }, [applyProviderData]);

  useEffect(() => {
    let active = true;
    fetch('/api/ai/providers')
      .then(async (response) => {
        if (!response.ok) throw new Error('Không thể tải cấu hình AI.');
        const data = await readJsonSafe<ProviderResponse>(response);
        if (!data) throw new Error('Dữ liệu cấu hình AI không hợp lệ.');
        return data;
      })
      .then((data) => {
        if (active) applyProviderData(data);
      })
      .catch(() => {
        if (active) showToast('Không thể tải cấu hình AI', 'error');
      });
    return () => { active = false; };
  }, [applyProviderData, showToast]);

  const changePreset = (value: string) => {
    setPresetIndex(value);
    const preset = presets[Number(value)];
    if (!preset) return;
    providerForm.setValue('label', preset.label, { shouldValidate: true });
    providerForm.setValue('protocol', preset.protocol, { shouldValidate: true });
    providerForm.setValue('base_url', preset.base_url, { shouldValidate: true });
  };

  async function discoverModelsById(providerId: number, existingModelIds: string[] = []) {
    setBusy(`discover:${providerId}`);
    try {
      const response = await fetch(`/api/ai/providers/${providerId}/discover`, { method: 'POST' });
      const data = await readJsonSafe<{ models?: DiscoveredModel[]; error?: string }>(response);
      if (!response.ok) throw new Error(data?.error || `Không thể tải model (HTTP ${response.status}).`);
      const models = data?.models ?? [];
      setDiscovered((current) => ({ ...current, [providerId]: models }));
      const existingSet = new Set(existingModelIds);
      const newIds = models.filter((m) => !existingSet.has(m.model_id)).map((m) => m.model_id);
      setSelected((current) => ({ ...current, [providerId]: newIds.length && existingModelIds.length === 0 ? newIds.slice(0, 3) : [] }));
      showToast(`Đã tìm thấy ${models.length} model (${newIds.length} model mới)`, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Không thể tải model.', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function addProvider(values: ProviderFormValues) {
    setCreateError(null);
    setBusy('create');
    try {
      const response = await fetch('/api/ai/providers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: values.label,
          protocol: values.protocol,
          base_url: values.base_url.trim(),
          api_key: values.api_key.trim(),
        }),
      });
      const data = await readJsonSafe<{ id?: number; error?: string }>(response);
      if (!response.ok) {
        throw new Error(data?.error || `Không thể thêm provider (HTTP ${response.status}).`);
      }
      providerForm.setValue('api_key', '', { shouldValidate: false });
      await loadProviders();
      showToast('Đã thêm provider. Đang tải danh sách model...', 'success');
      if (data?.id) {
        await discoverModelsById(data.id, []);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Không thể thêm provider.';
      setCreateError(msg);
      showToast(msg, 'error');
    } finally {
      setBusy(null);
    }
  }

  async function verifyProvider(provider: AiProviderView) {
    setBusy(`verify:${provider.id}`);
    try {
      const response = await fetch(`/api/ai/providers/${provider.id}/verify`, { method: 'POST' });
      const data = await readJsonSafe<{ success?: boolean; error?: string }>(response);
      if (!response.ok || data?.error) throw new Error(data?.error || 'Không thể kết nối provider.');
      showToast('Kết nối provider thành công', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Không thể kết nối provider.', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function saveModels(
    provider: AiProviderView,
    models: DiscoveredModel[],
    removeModelIds: string[] = [],
  ) {
    if (!models.length && !removeModelIds.length) return;
    setBusy(`models:${provider.id}`);
    try {
      const response = await fetch(`/api/ai/providers/${provider.id}/models`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ models, remove_model_ids: removeModelIds }),
      });
      const data = await readJsonSafe<{ error?: string }>(response);
      if (!response.ok) throw new Error(data?.error || 'Không thể lưu model.');
      await loadProviders();
      setManualModels((current) => ({ ...current, [provider.id]: '' }));
      if (models.length) {
        setDiscovered((current) => ({ ...current, [provider.id]: [] }));
        showToast(`Đã cập nhật ${models.length} model`, 'success');
      } else {
        showToast(`Đã gỡ ${removeModelIds.length} model không còn hỗ trợ`, 'success');
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Không thể lưu model.', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function setDefaultModel(provider: AiProviderView, modelId: string) {
    setBusy(`default:${provider.id}`);
    try {
      const response = await fetch(`/api/ai/providers/${provider.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ default_model_id: modelId }),
      });
      const data = await readJsonSafe<{ error?: string }>(response);
      if (!response.ok) throw new Error(data?.error || 'Không thể chọn model.');
      await loadProviders();
      showToast('Đã chọn model chính', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Không thể chọn model.', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function reorderProviderModel(
    provider: AiProviderView,
    modelId: string,
    direction: -1 | 1,
  ) {
    const ordered = getOrderedProviderModels(provider).filter((m) => m.enabled);
    const index = ordered.findIndex((m) => m.model_id === modelId);
    const targetIndex = index + direction;
    if (index < 0 || targetIndex < 0 || targetIndex >= ordered.length) return;

    const nextIds = ordered.map((m) => m.model_id);
    const [moved] = nextIds.splice(index, 1);
    nextIds.splice(targetIndex, 0, moved);

    setBusy(`order:${provider.id}`);
    try {
      const payload: Record<string, unknown> = { model_order: nextIds };
      if (targetIndex === 0 || index === 0) {
        payload.default_model_id = nextIds[0];
      }
      const response = await fetch(`/api/ai/providers/${provider.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await readJsonSafe<{ error?: string }>(response);
      if (!response.ok) throw new Error(data?.error || 'Không thể đổi thứ tự model.');
      await loadProviders();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Không thể đổi thứ tự model.', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function activateProvider(provider: AiProviderView) {
    setBusy(`active:${provider.id}`);
    try {
      const response = await fetch(`/api/ai/providers/${provider.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true }),
      });
      const data = await readJsonSafe<{ error?: string }>(response);
      if (!response.ok) throw new Error(data?.error || 'Không thể bật provider.');
      await loadProviders();
      showToast('Đã bật provider', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Không thể bật provider.', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function disableProvider(provider: AiProviderView) {
    const response = await fetch(`/api/ai/providers/${provider.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    });
    if (!response.ok) {
      showToast('Không thể tắt provider', 'error');
      return;
    }
    await loadProviders();
    showToast('Đã tắt provider', 'success');
  }

  async function saveProviderDetails(provider: AiProviderView) {
    const edit = providerEdits[provider.id] || { label: provider.label, base_url: provider.base_url };
    setBusy(`details:${provider.id}`);
    try {
      const response = await fetch(`/api/ai/providers/${provider.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: edit.label.trim(), base_url: edit.base_url.trim() }),
      });
      const data = await readJsonSafe<{ error?: string }>(response);
      if (!response.ok) throw new Error(data?.error || 'Không thể cập nhật provider.');
      setProviderEdits((current) => { const next = { ...current }; delete next[provider.id]; return next; });
      await loadProviders();
      showToast('Đã cập nhật provider', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Không thể cập nhật provider.', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function toggleModel(provider: AiProviderView, model: AiProviderView['models'][number]) {
    const response = await fetch(`/api/ai/providers/${provider.id}/models/${model.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !model.enabled }),
    });
    if (!response.ok) {
      showToast('Không thể cập nhật model', 'error');
      return;
    }
    await loadProviders();
  }

  async function removeModel(provider: AiProviderView, model: AiProviderView['models'][number]) {
    const response = await fetch(`/api/ai/providers/${provider.id}/models/${model.id}`, { method: 'DELETE' });
    if (!response.ok) {
      showToast('Không thể xóa model', 'error');
      return;
    }
    await loadProviders();
    showToast('Đã xóa model', 'success');
  }

  async function saveKey(provider: AiProviderView) {
    const value = keyEdits[provider.id]?.trim();
    if (!value) return;
    setBusy(`key:${provider.id}`);
    try {
      const response = await fetch(`/api/ai/providers/${provider.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ api_key: value }),
      });
      const data = await readJsonSafe<{ error?: string }>(response);
      if (!response.ok) throw new Error(data?.error || 'Không thể lưu API key.');
      setKeyEdits((current) => ({ ...current, [provider.id]: '' }));
      await loadProviders();
      showToast('Đã cập nhật API key', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Không thể lưu API key.', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function removeProvider(provider: AiProviderView) {
    if (!window.confirm(`Xóa cấu hình ${provider.label} và các model đã lưu?`)) return;
    const response = await fetch(`/api/ai/providers/${provider.id}`, { method: 'DELETE' });
    if (!response.ok) {
      showToast('Không thể xóa provider', 'error');
      return;
    }
    await loadProviders();
    showToast('Đã xóa provider', 'success');
  }

  async function updatePreferences(next: Partial<AiPreferences>, toastText?: string) {
    setBusy('prefs');
    try {
      const response = await fetch('/api/ai/preferences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      });
      const data = await readJsonSafe<{ preferences?: AiPreferences; error?: string }>(response);
      if (!response.ok || !data?.preferences) {
        throw new Error(data?.error || 'Không thể lưu cấu hình fallback.');
      }
      setPreferences(data.preferences);
      if (toastText) showToast(toastText, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Không thể lưu cấu hình fallback.', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function discoverSystemModels() {
    setBusy('prefs-discover');
    try {
      const response = await fetch('/api/ai/preferences', { method: 'POST' });
      const data = await readJsonSafe<{ models?: DiscoveredModel[]; error?: string }>(response);
      if (!response.ok) throw new Error(data?.error || 'Không thể tải danh sách model Gemini.');
      const models = data?.models ?? [];
      setSystemDiscovered(models);
      showToast(`Đã tải ${models.length} model từ Gemini`, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Không thể tải danh sách model Gemini.', 'error');
    } finally {
      setBusy(null);
    }
  }

  function moveSystemModel(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= preferences.systemModels.length) return;
    const next = [...preferences.systemModels];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    void updatePreferences({ systemModels: next });
  }

  function addSystemModel(modelId: string) {
    const trimmed = modelId.trim();
    if (!trimmed) return;
    if (preferences.systemModels.includes(trimmed)) {
      showToast('Model này đã có trong danh sách fallback', 'info');
      return;
    }
    setSystemManualModel('');
    void updatePreferences({ systemModels: [...preferences.systemModels, trimmed] }, `Đã thêm ${trimmed}`);
  }

  function removeSystemModel(modelId: string) {
    if (preferences.systemModels.length <= 1) {
      showToast('Cần giữ lại ít nhất 1 model hệ thống', 'error');
      return;
    }
    void updatePreferences(
      { systemModels: preferences.systemModels.filter((id) => id !== modelId) },
      'Đã xóa model khỏi chuỗi fallback',
    );
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white">
      <div className="flex items-start gap-3 border-b border-border p-5">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-primary"><Server className="size-5" /></span>
        <div>
          <h2 className="text-base font-semibold">AI cá nhân & Fallback</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Cấu hình provider riêng, chọn model chính + thứ tự model dự phòng (fallback), và fetch danh sách model mới nhất bất kỳ lúc nào. Key được mã hóa, chỉ hiển thị 4 ký tự cuối.
          </p>
        </div>
      </div>

      <div className="space-y-4 p-4 md:p-5">
        {providers.length ? providers.map((provider) => {
          const orderedModels = getOrderedProviderModels(provider);
          const enabledModels = orderedModels.filter((m) => m.enabled);
          const discoveredList = discovered[provider.id] ?? [];
          const query = (discoverQueries[provider.id] || '').trim().toLowerCase();
          const savedIdSet = new Set(provider.models.map((m) => m.model_id));
          const discoveredIdSet = new Set(discoveredList.map((m) => m.model_id));
          const missingFromProvider = discoveredList.length
            ? provider.models.filter((m) => !discoveredIdSet.has(m.model_id)).map((m) => m.model_id)
            : [];
          const filteredDiscovered = query
            ? discoveredList.filter((m) => m.model_id.toLowerCase().includes(query) || m.label.toLowerCase().includes(query))
            : discoveredList;

          return (
            <article key={provider.id} className="rounded-2xl border border-border bg-background/50 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-slate-800">{provider.label}</h3>
                    {provider.enabled ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-700">Đang dùng</span> : null}
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">{provider.protocol === 'gemini' ? 'Gemini native' : 'OpenAI compatible'}</span>
                  </div>
                  <p className="mt-1 break-all text-xs text-muted-foreground">{provider.base_url} · key {provider.secret_hint}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Chuỗi chạy: {enabledModels.length ? enabledModels.slice(0, 5).map((m) => m.model_id).join(' → ') : provider.default_model_id || 'chưa chọn model'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" disabled={busy === `verify:${provider.id}`} onClick={() => verifyProvider(provider)}>
                    {busy === `verify:${provider.id}` ? <LoaderCircle className="size-4 animate-spin" /> : <Wifi className="size-4" />} Kiểm tra
                  </Button>
                  {provider.enabled ? <Button type="button" variant="outline" size="sm" onClick={() => disableProvider(provider)}>Tắt</Button> : <Button type="button" size="sm" disabled={busy === `active:${provider.id}`} onClick={() => activateProvider(provider)}>Dùng provider này</Button>}
                  <Button type="button" variant="outline" size="icon-sm" onClick={() => removeProvider(provider)} aria-label={`Xóa ${provider.label}`}><Trash2 className="size-4" /></Button>
                </div>
              </div>

              <div className="mt-4 grid gap-2 sm:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)_auto]">
                <Input value={(providerEdits[provider.id] || { label: provider.label, base_url: provider.base_url }).label} onChange={(event) => setProviderEdits((current) => ({ ...current, [provider.id]: { ...(current[provider.id] || { label: provider.label, base_url: provider.base_url }), label: event.target.value } }))} aria-label="Tên provider" className="h-10 rounded-xl" />
                <Input value={(providerEdits[provider.id] || { label: provider.label, base_url: provider.base_url }).base_url} onChange={(event) => setProviderEdits((current) => ({ ...current, [provider.id]: { ...(current[provider.id] || { label: provider.label, base_url: provider.base_url }), base_url: event.target.value } }))} aria-label="Base URL provider" className="h-10 rounded-xl" />
                <Button type="button" variant="outline" className="h-10 rounded-xl" disabled={busy === `details:${provider.id}`} onClick={() => saveProviderDetails(provider)}>Lưu thông tin</Button>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                <Input type="password" autoComplete="new-password" value={keyEdits[provider.id] || ''} onChange={(event) => setKeyEdits((current) => ({ ...current, [provider.id]: event.target.value }))} placeholder="Nhập key mới để thay thế" className="h-10 rounded-xl" />
                <Button type="button" variant="outline" className="h-10 rounded-xl" disabled={!keyEdits[provider.id]?.trim() || busy === `key:${provider.id}`} onClick={() => saveKey(provider)}>Cập nhật key</Button>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" size="sm" className="h-9 rounded-xl" disabled={busy === `discover:${provider.id}`} onClick={() => discoverModelsById(provider.id, provider.models.map((m) => m.model_id))}>
                  {busy === `discover:${provider.id}` ? <LoaderCircle className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Fetch / cập nhật model
                </Button>
                <div className="flex min-w-0 flex-1 gap-2 sm:max-w-md">
                  <Input value={manualModels[provider.id] || ''} onChange={(event) => setManualModels((current) => ({ ...current, [provider.id]: event.target.value }))} placeholder="Hoặc nhập model ID" className="h-9 rounded-xl" />
                  <Button type="button" size="sm" className="h-9 rounded-xl" disabled={!(manualModels[provider.id] || '').trim() || busy === `models:${provider.id}`} onClick={() => saveModels(provider, [{ model_id: (manualModels[provider.id] || '').trim(), label: (manualModels[provider.id] || '').trim() }])}><Plus className="size-4" /> Thêm</Button>
                </div>
              </div>

              {discoveredList.length ? (
                <div className="mt-3 rounded-xl border border-border bg-white p-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-600">
                      Danh sách từ provider ({discoveredList.length} model)
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => {
                          const newIds = discoveredList.filter((m) => !savedIdSet.has(m.model_id)).map((m) => m.model_id);
                          setSelected((current) => ({ ...current, [provider.id]: newIds }));
                        }}
                      >
                        Chọn model mới ({discoveredList.filter((m) => !savedIdSet.has(m.model_id)).length})
                      </Button>
                      {missingFromProvider.length ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs text-amber-700"
                          disabled={busy === `models:${provider.id}`}
                          onClick={() => saveModels(provider, [], missingFromProvider)}
                        >
                          Gỡ {missingFromProvider.length} model cũ
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  <div className="relative mb-2">
                    <Search className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-slate-400" />
                    <Input
                      value={discoverQueries[provider.id] || ''}
                      onChange={(event) => setDiscoverQueries((current) => ({ ...current, [provider.id]: event.target.value }))}
                      placeholder="Tìm nhanh theo tên hoặc model ID..."
                      className="h-8 rounded-lg pl-8 text-xs"
                    />
                  </div>
                  <div className="max-h-52 space-y-1 overflow-y-auto">
                    {filteredDiscovered.map((model) => {
                      const picked = (selected[provider.id] || []).includes(model.model_id);
                      const alreadySaved = savedIdSet.has(model.model_id);
                      return (
                        <label key={model.model_id} className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm hover:bg-slate-50">
                          <input
                            type="checkbox"
                            checked={picked}
                            onChange={() => setSelected((current) => {
                              const old = current[provider.id] || [];
                              return { ...current, [provider.id]: picked ? old.filter((id) => id !== model.model_id) : [...old, model.model_id] };
                            })}
                          />
                          <span className="min-w-0 flex-1 truncate">{model.label}</span>
                          {alreadySaved ? (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">Đã lưu</span>
                          ) : (
                            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">Mới</span>
                          )}
                          <span className="max-w-44 truncate text-xs text-muted-foreground">{model.model_id}</span>
                        </label>
                      );
                    })}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    className="mt-3"
                    disabled={!(selected[provider.id] || []).length || busy === `models:${provider.id}`}
                    onClick={() => saveModels(provider, discoveredList.filter((model) => (selected[provider.id] || []).includes(model.model_id)))}
                  >
                    <Check className="size-4" /> Lưu {(selected[provider.id] || []).length} model đã chọn
                  </Button>
                </div>
              ) : null}

              {orderedModels.length ? (
                <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-border bg-white">
                  {orderedModels.map((model) => {
                    const enabledIndex = enabledModels.findIndex((item) => item.model_id === model.model_id);
                    const isPrimary = provider.default_model_id === model.model_id || (enabledIndex === 0 && !provider.default_model_id);
                    return (
                      <div key={model.id} className="flex min-h-12 flex-wrap items-center gap-2 px-3 py-2">
                        <label className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                          <input type="checkbox" checked={model.enabled} onChange={() => toggleModel(provider, model)} />
                          <span className="truncate">{model.label || model.model_id}</span>
                          <span className="hidden truncate text-xs text-muted-foreground sm:inline">{model.model_id}</span>
                        </label>
                        {model.enabled ? (
                          <div className="flex items-center gap-1">
                            {isPrimary ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                                <ShieldCheck className="size-3.5" /> Chính
                              </span>
                            ) : (
                              <>
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                                  Dự phòng {enabledIndex}
                                </span>
                                <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" disabled={busy === `default:${provider.id}`} onClick={() => setDefaultModel(provider, model.model_id)}>
                                  Đặt chính
                                </Button>
                              </>
                            )}
                            <Button type="button" variant="ghost" size="icon-sm" disabled={enabledIndex <= 0 || busy === `order:${provider.id}`} onClick={() => reorderProviderModel(provider, model.model_id, -1)} aria-label="Đưa lên ưu tiên cao hơn">
                              <ArrowUp className="size-3.5" />
                            </Button>
                            <Button type="button" variant="ghost" size="icon-sm" disabled={enabledIndex >= enabledModels.length - 1 || busy === `order:${provider.id}`} onClick={() => reorderProviderModel(provider, model.model_id, 1)} aria-label="Đưa xuống ưu tiên thấp hơn">
                              <ArrowDown className="size-3.5" />
                            </Button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">Đang tắt</span>
                        )}
                        <Button type="button" variant="ghost" size="icon-sm" onClick={() => removeModel(provider, model)} aria-label={`Xóa model ${model.model_id}`}><Trash2 className="size-3.5" /></Button>
                      </div>
                    );
                  })}
                </div>
              ) : <p className="mt-3 text-xs text-muted-foreground">Chưa có model. Bấm &quot;Fetch / cập nhật model&quot; hoặc nhập model ID để chọn.</p>}
            </article>
          );
        }) : <p className="rounded-xl border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">Chưa có provider riêng. Thêm provider bên dưới hoặc cấu hình chuỗi model Gemini hệ thống ở mục Fallback.</p>}

        {/* System fallback & Gemini default model chain settings */}
        <div className="rounded-2xl border border-amber-200/80 bg-amber-50/40 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-800">Cấu hình Model mặc định & Fallback hệ thống</h3>
              <p className="mt-1 text-xs text-slate-600">
                {fallbackAvailable
                  ? `Đang có key Gemini từ ${fallbackSource === 'account' ? 'tài khoản' : 'máy chủ'}. Hệ thống chạy tuần tự theo thứ tự bên dưới.`
                  : 'Hiện chưa có key Gemini mặc định trên máy chủ/tài khoản.'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 rounded-xl bg-white text-xs"
                disabled={busy === 'prefs-discover'}
                onClick={discoverSystemModels}
              >
                {busy === 'prefs-discover' ? <LoaderCircle className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />} Fetch model Gemini mới
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 rounded-xl bg-white text-xs"
                disabled={busy === 'prefs'}
                onClick={() => updatePreferences({ systemModels: [...DEFAULT_AI_PREFERENCES.systemModels] }, 'Đã khôi phục danh sách mặc định')}
              >
                <RotateCcw className="size-3.5" /> Mặc định
              </Button>
            </div>
          </div>

          <label className="mt-3 flex cursor-pointer items-center gap-2.5 rounded-xl border border-amber-200/70 bg-white px-3 py-2.5 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={preferences.fallbackToSystem}
              disabled={busy === 'prefs'}
              onChange={(event) => void updatePreferences({ fallbackToSystem: event.target.checked }, 'Đã cập nhật tùy chọn fallback')}
            />
            <span>Tự động fallback sang danh sách Gemini bên dưới nếu provider riêng bị lỗi hoặc quá tải</span>
          </label>

          <div className="mt-3 divide-y divide-slate-100 rounded-xl border border-border bg-white">
            {preferences.systemModels.map((modelId, index) => (
              <div key={modelId} className="flex min-h-10 items-center gap-2 px-3 py-1.5 text-sm">
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${index === 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                  {index === 0 ? 'Chính' : `Dự phòng ${index}`}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-slate-800">{modelId}</span>
                <Button type="button" variant="ghost" size="icon-sm" disabled={index === 0 || busy === 'prefs'} onClick={() => moveSystemModel(index, -1)} aria-label="Đưa lên">
                  <ArrowUp className="size-3.5" />
                </Button>
                <Button type="button" variant="ghost" size="icon-sm" disabled={index === preferences.systemModels.length - 1 || busy === 'prefs'} onClick={() => moveSystemModel(index, 1)} aria-label="Đưa xuống">
                  <ArrowDown className="size-3.5" />
                </Button>
                <Button type="button" variant="ghost" size="icon-sm" disabled={preferences.systemModels.length <= 1 || busy === 'prefs'} onClick={() => removeSystemModel(modelId)} aria-label={`Xóa ${modelId}`}>
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            ))}
          </div>

          <div className="mt-3 flex gap-2">
            <Input
              value={systemManualModel}
              onChange={(event) => setSystemManualModel(event.target.value)}
              placeholder="Thêm model ID vào fallback (vd: gemini-2.5-flash)"
              className="h-9 rounded-xl bg-white text-xs"
            />
            <Button
              type="button"
              size="sm"
              className="h-9 rounded-xl"
              disabled={!systemManualModel.trim() || busy === 'prefs'}
              onClick={() => addSystemModel(systemManualModel)}
            >
              <Plus className="size-4" /> Thêm
            </Button>
          </div>

          {systemDiscovered.length ? (
            <div className="mt-3 rounded-xl border border-border bg-white p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-600">Model khả dụng từ Gemini ({systemDiscovered.length})</p>
                <Button type="button" variant="ghost" size="sm" className="h-6 text-xs" onClick={() => setSystemDiscovered([])}>Đóng</Button>
              </div>
              <div className="relative mb-2">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-slate-400" />
                <Input
                  value={systemQuery}
                  onChange={(event) => setSystemQuery(event.target.value)}
                  placeholder="Lọc model Gemini (vd: flash, lite, 3.5)..."
                  className="h-8 rounded-lg pl-8 text-xs"
                />
              </div>
              <div className="max-h-44 space-y-1 overflow-y-auto">
                {systemDiscovered
                  .filter((m) => !systemQuery.trim() || m.model_id.toLowerCase().includes(systemQuery.trim().toLowerCase()) || m.label.toLowerCase().includes(systemQuery.trim().toLowerCase()))
                  .map((m) => {
                    const added = preferences.systemModels.includes(m.model_id);
                    return (
                      <div key={m.model_id} className="flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs hover:bg-slate-50">
                        <div className="min-w-0 flex-1">
                          <span className="font-medium text-slate-700">{m.label}</span>{' '}
                          <span className="font-mono text-slate-400">{m.model_id}</span>
                        </div>
                        {added ? (
                          <span className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">Đã thêm</span>
                        ) : (
                          <Button type="button" variant="outline" size="sm" className="h-7 text-xs" disabled={busy === 'prefs'} onClick={() => addSystemModel(m.model_id)}>
                            <Plus className="size-3" /> Thêm
                          </Button>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          ) : null}
        </div>

        <form onSubmit={providerForm.handleSubmit(addProvider)} noValidate className="rounded-2xl border border-border p-4">
          <h3 className="mb-3 text-sm font-semibold">Thêm nhà cung cấp</h3>
          {createError ? (
            <div role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {createError}
            </div>
          ) : null}
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ai-preset">Nhà cung cấp</Label>
              <Select value={presetIndex} onValueChange={(value) => changePreset(value ?? 'custom')}>
                <SelectTrigger id="ai-preset" className="h-10 rounded-xl"><SelectValue /></SelectTrigger>
                <SelectContent>{presets.map((preset, index) => <SelectItem key={`${preset.protocol}-${preset.base_url}`} value={String(index)}>{preset.label}</SelectItem>)}<SelectItem value="custom">Tùy chỉnh</SelectItem></SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5"><Label htmlFor="ai-label">Tên hiển thị</Label><Input id="ai-label" value={label} aria-invalid={Boolean(providerForm.formState.errors.label)} onChange={(event) => providerForm.setValue('label', event.target.value, { shouldValidate: true })} className="h-10 rounded-xl" />{providerForm.formState.errors.label?.message ? <p role="alert" className="text-xs text-red-600">{providerForm.formState.errors.label.message}</p> : null}</div>
            <div className="space-y-1.5 md:col-span-2"><Label htmlFor="ai-api-key">API key</Label><Input id="ai-api-key" type="password" autoComplete="new-password" value={apiKey} aria-invalid={Boolean(providerForm.formState.errors.api_key)} onChange={(event) => providerForm.setValue('api_key', event.target.value, { shouldValidate: true })} className="h-10 rounded-xl" placeholder="Key chỉ gửi đến server và lưu dưới dạng mã hóa" />{providerForm.formState.errors.api_key?.message ? <p role="alert" className="text-xs text-red-600">{providerForm.formState.errors.api_key.message}</p> : null}</div>
            <details open={presetIndex === 'custom' ? true : undefined} className="md:col-span-2">
              <summary className="cursor-pointer text-sm text-slate-600">Cấu hình nâng cao</summary>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="ai-protocol">Giao thức</Label>
                  <Select value={protocol} onValueChange={(value) => { if (value === 'gemini' || value === 'openai_compatible') providerForm.setValue('protocol', value, { shouldValidate: true }); }}>
                    <SelectTrigger id="ai-protocol" className="h-10 rounded-xl"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="gemini">Gemini native</SelectItem><SelectItem value="openai_compatible">OpenAI compatible</SelectItem></SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5"><Label htmlFor="ai-base-url">Base URL</Label><Input id="ai-base-url" type="url" value={baseUrl} aria-invalid={Boolean(providerForm.formState.errors.base_url)} onChange={(event) => providerForm.setValue('base_url', event.target.value, { shouldValidate: true })} className="h-10 rounded-xl" />{providerForm.formState.errors.base_url?.message ? <p role="alert" className="text-xs text-red-600">{providerForm.formState.errors.base_url.message}</p> : null}</div>
              </div>
            </details>
          </div>
          <div className="mt-4 flex justify-end"><Button type="submit" disabled={busy === 'create'}>{busy === 'create' ? <LoaderCircle className="size-4 animate-spin" /> : <Plus className="size-4" />} Thêm provider</Button></div>
        </form>
      </div>
    </section>
  );
}
