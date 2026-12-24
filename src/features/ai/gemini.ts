import { findChatTransactionDate } from '@/features/chat/chat-transaction-text';
import { GoogleGenAI, ThinkingLevel, type Part } from '@google/genai';
import { getDb } from '@/server/db';
import { decryptSecret } from '@/server/secrets';
import { DEFAULT_AI_PREFERENCES, DEFAULT_GEMINI_MODELS } from './ai-defaults';
import {
  callConfiguredAi,
  getUserAiPreferences,
  transcribeWithConfiguredWhisper,
  type AiInputImage,
} from './ai-provider';
import { checkRateLimit } from '@/server/rate-limit';
import { getVietnamToday } from '@/lib/utils';

export { DEFAULT_GEMINI_MODELS };

const MODEL_PRIORITY = DEFAULT_GEMINI_MODELS.map((model) => model.id);

const MODEL_TIMEOUT_MS = 15_000;
const MEDIA_TIMEOUT_MS = 22_000;

export class AiServiceError extends Error {
  status: number;

  constructor(message: string, status = 503) {
    super(message);
    this.status = status;
  }
}

export class AiRateLimitError extends Error {
  status = 429;
  retryAfterSeconds: number;

  constructor(message: string, retryAfterSeconds: number) {
    super(message);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

async function getApiKeys(userId?: number): Promise<{ keys: string[]; usesServerKeyOnly: boolean }> {
  const keys: string[] = [];

  if (userId) {
    const db = await getDb();
    const result = await db.execute({
      sql: `SELECT key, value FROM user_settings
            WHERE user_id = ?
              AND key IN ('gemini_api_key', 'gemini_api_key_2')`,
      args: [userId],
    });
    for (const row of result.rows) {
      const val = decryptSecret(String(row.value));
      if (val && val.length > 10) keys.push(val);
    }
  }

  const hasUserKey = keys.length > 0;
  if (process.env.GEMINI_API_KEY && !keys.includes(process.env.GEMINI_API_KEY)) {
    keys.push(process.env.GEMINI_API_KEY);
  }
  if (process.env.GEMINI_API_KEY_2 && !keys.includes(process.env.GEMINI_API_KEY_2)) {
    keys.push(process.env.GEMINI_API_KEY_2);
  }

  if (keys.length === 0) {
    throw new AiServiceError(
      'AI chưa được cấu hình. Vào Cài đặt → Trợ lý AI để thêm provider, API key và model.',
      503,
    );
  }

  return { keys, usesServerKeyOnly: !hasUserKey };
}

type ContentPart = string | Part;

function getErrorDetails(error: unknown): { status: number; message: string } {
  if (error instanceof Error) {
    const status = 'status' in error && typeof error.status === 'number'
      ? error.status
      : 0;
    return { status, message: error.message };
  }

  return { status: 0, message: String(error) };
}

function isInvalidApiKeyError(status: number, message: string): boolean {
  return (
    status === 401
    || status === 403
    || /API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(message)
  );
}

async function callGeminiWithFallback(
  parts: ContentPart[],
  userId?: number,
): Promise<string> {
  const prefs = userId ? await getUserAiPreferences(userId) : DEFAULT_AI_PREFERENCES;

  if (userId) {
    const prompt = parts.find((part): part is string => typeof part === 'string') || '';
    const images: AiInputImage[] = parts.flatMap((part) => {
      if (typeof part !== 'object' || !('inlineData' in part) || !part.inlineData) return [];
      const base64Data = part.inlineData.data;
      const mimeType = part.inlineData.mimeType;
      return typeof base64Data === 'string' && typeof mimeType === 'string'
        ? [{ base64Data, mimeType }]
        : [];
    });
    try {
      const configuredResponse = await callConfiguredAi(userId, prompt, images);
      if (configuredResponse !== null) return configuredResponse;
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      if (!prefs.fallbackToSystem) {
        throw new AiServiceError(`Provider cá nhân gặp lỗi: ${detail}`, 503);
      }
      console.warn('[Gemini] Configured provider failed, falling back to system models:', detail);
    }
  }

  const { keys: apiKeys, usesServerKeyOnly } = await getApiKeys(userId);
  if (userId && usesServerKeyOnly) {
    const rate = checkRateLimit(`server-ai:${userId}`, 30, 60 * 60 * 1000);
    if (!rate.allowed) {
      throw new AiRateLimitError(
        'Bạn đã dùng hết 30 lượt AI dùng chung trong giờ này. Hãy thêm API key riêng trong Cài đặt → Trợ lý AI hoặc dùng cú pháp ghi nhanh.',
        rate.retryAfterSeconds,
      );
    }
  }
  const errors: string[] = [];
  const modelsToTry = prefs.systemModels.length ? prefs.systemModels : MODEL_PRIORITY;
  const hasMedia = parts.some((part) => typeof part === 'object' && 'inlineData' in part);
  const invalidKeyIndices = new Set<number>();

  for (let modelIdx = 0; modelIdx < modelsToTry.length; modelIdx++) {
    const modelName = modelsToTry[modelIdx];
    const timeoutMs = hasMedia ? MEDIA_TIMEOUT_MS : MODEL_TIMEOUT_MS;
    const thinkingConfig = modelName.startsWith('gemini-3')
      ? { thinkingLevel: ThinkingLevel.MINIMAL }
      : modelName.startsWith('gemini-2.5')
        ? { thinkingBudget: 0 }
        : undefined;

    for (let keyIdx = 0; keyIdx < apiKeys.length; keyIdx++) {
      if (invalidKeyIndices.has(keyIdx)) continue;
      const apiKey = apiKeys[keyIdx];
      const genAI = new GoogleGenAI({ apiKey });

      try {
        const response = await genAI.models.generateContent({
          model: modelName,
          contents: parts,
          config: {
            temperature: 0.1,
            httpOptions: { timeout: timeoutMs },
            ...(thinkingConfig ? { thinkingConfig } : {}),
          },
        });
        if (response.text) return response.text;

        throw new Error('Gemini không trả về nội dung văn bản.');
      } catch (error: unknown) {
        const { status, message } = getErrorDetails(error);
        const errorSummary = `${modelName}@key${keyIdx + 1}: ${status || 'unknown'} ${message.slice(0, 100)}`;
        errors.push(errorSummary);

        if (isInvalidApiKeyError(status, message)) {
          invalidKeyIndices.add(keyIdx);
          console.error(`[Gemini] Invalid/unauthorized key (${errorSummary}); skipping key...`);
          continue;
        }

        console.warn(`[Gemini] ${errorSummary}; trying next fallback...`);
      }
    }
  }

  throw new AiServiceError(
    `AI tạm thời không phản hồi. Hãy thử lại hoặc kiểm tra cấu hình model trong Cài đặt. (${errors.slice(0, 2).join('; ')})`,
    503,
  );
}

export async function generateTextWithConfiguredAi(userId: number, prompt: string) {
  return callGeminiWithFallback([prompt], userId);
}

function parseJsonResponse(text: string): Record<string, unknown> {
  const cleaned = text.replace(/```json/g, '').replace(/```/g, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    // Try to extract JSON from text
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      return JSON.parse(match[0]);
    }
    throw new Error('Không thể parse JSON từ AI response');
  }
}

function extractArrayFromParsedJson(parsed: unknown): Record<string, unknown>[] | null {
  if (Array.isArray(parsed)) return parsed as Record<string, unknown>[];
  if (parsed && typeof parsed === 'object') {
    const record = parsed as Record<string, unknown>;
    if (Array.isArray(record.transactions)) return record.transactions as Record<string, unknown>[];
    if (Array.isArray(record.items)) return record.items as Record<string, unknown>[];
    if (Array.isArray(record.data)) return record.data as Record<string, unknown>[];
    if ('amount' in record && ('description' in record || 'category' in record)) {
      return [record];
    }
  }
  return null;
}

function parseJsonArrayResponse(text: string): Record<string, unknown>[] {
  const cleaned = text.replace(/```json/gi, '').replace(/```/g, '').trim();
  try {
    const extracted = extractArrayFromParsedJson(JSON.parse(cleaned));
    if (extracted) return extracted;
  } catch {
    const arrayMatch = cleaned.match(/\[[\s\S]*\]/);
    if (arrayMatch) {
      const extracted = extractArrayFromParsedJson(JSON.parse(arrayMatch[0]));
      if (extracted) return extracted;
    }
    const objMatch = cleaned.match(/\{[\s\S]*\}/);
    if (objMatch) {
      const extracted = extractArrayFromParsedJson(JSON.parse(objMatch[0]));
      if (extracted) return extracted;
    }
  }
  throw new Error('Không thể parse danh sách giao dịch từ AI response');
}

export interface ParsedTransaction {
  amount: number;
  description: string;
  category: string;
  merchant: string;
  note?: string;
  date: string;
  type: 'income' | 'expense';
}

export interface TransactionImage {
  base64Data: string;
  mimeType: string;
}

export interface TransactionCategoryPolicy {
  expenseCategories: string[];
  preferredExpenseCategories: string[];
  unclassifiedExpense: string;
  incomeCategories: string[];
}

export interface PendingTransactionForCorrection {
  amount: number;
  description: string;
  category: string;
  merchant?: string;
  date: string;
  type: 'income' | 'expense';
}

function normalizeTransaction(
  parsed: Record<string, unknown>,
  fallbackDescription = '',
): ParsedTransaction {
  return {
    amount: Math.abs(Number(parsed.amount)) || 0,
    description: String(parsed.description || fallbackDescription),
    category: String(parsed.category || 'Khác'),
    merchant: String(parsed.merchant || ''),
    note: typeof parsed.note === 'string' ? parsed.note.trim() : '',
    date: isValidIsoDate(parsed.date) ? parsed.date : getVietnamToday(),
    type: parsed.type === 'income' ? 'income' : 'expense',
  };
}

function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function resolveMentionedDate(message: string): string | null {
  return findChatTransactionDate(message, getVietnamToday())?.date ?? null;
}

export async function analyzeTransactions(
  images: TransactionImage[],
  userMessage: string,
  categoryPolicy: TransactionCategoryPolicy,
  historyContext: string,
  userId?: number,
): Promise<ParsedTransaction[]> {
  const expenseCategoryList = categoryPolicy.expenseCategories.join(', ') || '(chưa có hũ chi tiêu)';
  const incomeCategoryList = categoryPolicy.incomeCategories.join(', ') || '(chưa có danh mục)';
  const today = getVietnamToday();
  const prompt = `Bạn là bộ máy bóc tách giao dịch tài chính tiếng Việt.
Đọc TOÀN BỘ ảnh và nội dung người dùng, tìm TẤT CẢ giao dịch riêng biệt. Một ảnh có thể chứa nhiều dòng giao dịch; nhiều ảnh phải được xử lý đầy đủ.

Trả về một JSON array. Mỗi phần tử:
- amount: số nguyên dương, không dấu phân cách
- description: tên khoản thu/chi ngắn gọn, bỏ số tiền và ngày tháng
- note: ghi chú riêng nếu có, bỏ trống nếu chỉ lặp thông tin đã tách
- category: chọn CHÍNH XÁC theo quy tắc danh mục bên dưới
- merchant: người/cửa hàng liên quan, có thể rỗng
- date: YYYY-MM-DD
- type: "income" hoặc "expense"

ƯU TIÊN CAO NHẤT — ĐỐI CHIẾU NỘI DUNG NGƯỜI DÙNG:
- Nếu người dùng ghi rõ ngữ cảnh/mục đích chung kèm theo ảnh (ví dụ: "đi chơi với vợ", "chi cho vợ", "hũ Vợ", "về quê", "tiếp khách", ...), BẮT BUỘC phải đối chiếu và gán TẤT CẢ các giao dịch liên quan trong ảnh theo đúng ngữ cảnh/hũ mà người dùng đã nêu!
- Ví dụ: người dùng gửi 1 hoặc nhiều ảnh gồm 5 giao dịch (ăn uống, đặt phòng, xăng xe, vé...) kèm nội dung "đi chơi với vợ" và trong danh sách có danh mục/hũ "Vợ", thì CẢ 5 giao dịch đó đều PHẢI gom vào category "Vợ" (vẫn giữ từng khoản riêng với description/amount cụ thể), TUYỆT ĐỐI KHÔNG tự ý tách rời sang "Ăn uống", "Xe & xăng" hay các hũ khác.
- Chỉ tách thành nhiều danh mục khác nhau khi người dùng không nêu ngữ cảnh chung hoặc có ghi rõ từng ảnh/từng khoản thuộc danh mục riêng.

Quy tắc bắt buộc khi phân loại:
1. Nếu type = "expense", category phải thuộc: ${expenseCategoryList}. Hũ ngân sách hiện có: ${categoryPolicy.preferredExpenseCategories.join(', ') || '(chưa có)'}.
   - Nếu không có ngữ cảnh gộp từ người dùng và khoản chi không thuộc hũ ngân sách nào, hãy chọn danh mục phù hợp trong ${expenseCategoryList} hoặc dùng "${categoryPolicy.unclassifiedExpense}" cho khoản chi phát sinh ngoài hũ (KHÔNG gượng ép vào một hũ không liên quan).
2. Nếu type = "income", category PHẢI là một danh mục thu nhập phù hợp trong: ${incomeCategoryList}.
3. Dùng nội dung người dùng trước, sau đó đối chiếu merchant, description và lịch sử tham chiếu.
4. Tuyệt đối không bịa danh mục mới, không chọn theo cảm tính và không dùng danh mục thu nhập cho khoản chi.
Không tự suy diễn "chuyển khoản" là Mua sắm nếu note/nội dung cho biết mục đích khác.
Ngày hiện tại theo múi giờ Việt Nam (Asia/Ho_Chi_Minh) là ${today}. Nếu nội dung nói "hôm nay" hoặc không nêu ngày thì dùng chính xác ${today}. Ngày viết theo tiếng Việt d/M, dd/MM hoặc "ngày d tháng M" là ngày/tháng; nếu thiếu năm thì dùng năm hiện tại ${today.slice(0, 4)}.
Chỉ ghi giao dịch thực có số tiền thể hiện rõ; không suy đoán số tiền còn thiếu. Trả [] nếu không nhận diện được giao dịch.
Không gộp nhiều giao dịch thành một khoản tiền duy nhất; giữ đủ từng giao dịch và phân loại thống nhất theo ngữ cảnh người dùng. Loại bỏ các dòng chỉ là số dư, tổng cộng, phí đã nằm trong tổng hoặc giao dịch trùng giữa các ảnh.

Lịch sử tham chiếu:
${historyContext || 'Chưa có lịch sử.'}

Nội dung người dùng: ${userMessage || '(không có)'}
Chỉ trả JSON array hợp lệ.`;

  const parts: ContentPart[] = [
    prompt,
    ...images.map((image) => ({
      inlineData: { data: image.base64Data, mimeType: image.mimeType },
    })),
  ];
  const text = await callGeminiWithFallback(parts, userId);
  const explicitDate = resolveMentionedDate(userMessage);
  return parseJsonArrayResponse(text)
    .map((item) => normalizeTransaction(item, userMessage))
    .map((item) => explicitDate ? { ...item, date: explicitDate } : item)
    .filter((item) => item.amount > 0);
}

export async function parseTransactionsText(
  message: string,
  categoryPolicy: TransactionCategoryPolicy,
  historyContext: string,
  userId?: number,
): Promise<ParsedTransaction[]> {
  const today = getVietnamToday();
  const prompt = `Tách TẤT CẢ giao dịch trong nội dung sau thành JSON array.
Mỗi phần tử gồm amount (số nguyên dương; k/nghìn/ngàn=1000, tr/triệu=1000000, bốn mươi lăm nghìn=45000), description, category, merchant, note, date (YYYY-MM-DD), type ("income"|"expense").
Mô tả chỉ ghi tên khoản thu/chi, bỏ số tiền và ngày. note chỉ ghi thông tin bổ sung rõ ràng, không chép lại câu nhập. Ví dụ "ăn tối ngày 17/11 100k" có amount 100000, description "ăn tối", note rỗng và date là ngày 17/11 trong năm hiện tại.
Quy tắc danh mục BẮT BUỘC:
- type = "expense": chọn danh mục chi phù hợp trong: ${categoryPolicy.expenseCategories.join(', ')}. Hũ ngân sách hiện có: ${categoryPolicy.preferredExpenseCategories.join(', ') || '(chưa có)'}.
  + Nếu người dùng nêu một ngữ cảnh/mục đích chung cho cả câu (ví dụ "đi chơi với vợ: ăn tối 300k, đổ xăng 100k"), gán tất cả khoản liên quan vào danh mục/hũ chung đó ("Vợ").
  + Nếu là khoản chi phát sinh không thuộc hũ ngân sách nào và không khớp danh mục cụ thể, dùng "${categoryPolicy.unclassifiedExpense}" (KHÔNG gượng ép vào hũ khác).
- type = "income": chỉ chọn một danh mục thu nhập phù hợp: ${categoryPolicy.incomeCategories.join(', ') || '(chưa có danh mục)'}.
Phân loại dựa trên mô tả/note trước, sau đó đối chiếu lịch sử tương tự. Không tự tạo danh mục hoặc chọn danh mục ngoài danh sách:
${historyContext || 'Chưa có lịch sử.'}
Ngày hiện tại theo múi giờ Việt Nam (Asia/Ho_Chi_Minh) là ${today}. Nếu nội dung nói "hôm nay" hoặc không nêu ngày thì dùng chính xác ${today}. Ngày d/M, dd/MM hoặc "ngày d tháng M" được hiểu là ngày/tháng; nếu thiếu năm thì dùng năm ${today.slice(0, 4)}.
Chỉ bóc tách khoản thu/chi thực có số tiền được nêu rõ. Không tự suy đoán số tiền, không coi ngày tháng hoặc số lượng là số tiền.
Nếu nội dung chỉ là câu hỏi, dự định, yêu cầu chỉnh sửa/xóa giao dịch cũ hoặc không có khoản đủ dữ liệu, trả [].
Một câu có nhiều giao dịch thì dùng ngày riêng của từng khoản và không gộp các khoản. Nội dung: "${message}"
Chỉ trả JSON array hợp lệ.`;
  const text = await callGeminiWithFallback([prompt], userId);
  const transactions = parseJsonArrayResponse(text);
  const explicitDate = transactions.length === 1 ? resolveMentionedDate(message) : null;
  return transactions
    .map((item) => normalizeTransaction(item, message))
    .map((item) => explicitDate ? { ...item, date: explicitDate } : item)
    .filter((item) => item.amount > 0);
}

export async function correctPendingTransactions(
  message: string,
  pendingTransactions: PendingTransactionForCorrection[],
  categoryPolicy: TransactionCategoryPolicy,
  historyContext: string,
  userId?: number,
): Promise<ParsedTransaction[]> {
  const today = getVietnamToday();
  const prompt = `Bạn đang chỉnh sửa các giao dịch CHỜ LƯU theo phản hồi của người dùng.
Trả về JSON array gồm TOÀN BỘ giao dịch bên dưới, theo ĐÚNG THỨ TỰ. Không tạo giao dịch mới.

Yêu cầu chỉnh sửa: "${message}"
Giao dịch chờ lưu (đánh số từ 1):
${JSON.stringify(pendingTransactions)}

Quy tắc bắt buộc:
- Áp dụng yêu cầu như "giao dịch đầu", "giao dịch thứ 2", "món cuối" vào đúng vị trí tương ứng.
- Giữ nguyên amount, date, description, merchant và type, trừ khi yêu cầu nói rõ cần đổi trường đó.
- Nếu người dùng chỉ nói mục đích như "là tiền ăn", hãy đổi category của giao dịch được nhắc tới sang hũ phù hợp, không thay đổi số tiền.
- type = "expense" chọn danh mục chi trong: ${categoryPolicy.expenseCategories.join(', ')}.
- type = "income" chỉ được chọn danh mục: ${categoryPolicy.incomeCategories.join(', ') || '(chưa có danh mục)'}.
- Không tự tạo danh mục. Nếu yêu cầu không thể áp dụng, giữ nguyên giao dịch đó.
Ngày hiện tại theo múi giờ Việt Nam (Asia/Ho_Chi_Minh) là ${today}. Chỉ đổi ngày nếu nội dung yêu cầu rõ; "hôm nay" là ${today}. Ngày d/M hoặc dd/MM được hiểu là ngày/tháng.
Lịch sử tham chiếu:
${historyContext || 'Chưa có lịch sử.'}
Mỗi phần tử gồm amount, description, category, merchant, date (YYYY-MM-DD), type ("income" | "expense"). Chỉ trả JSON array hợp lệ.`;

  const text = await callGeminiWithFallback([prompt], userId);
  const explicitDate = resolveMentionedDate(message);
  return parseJsonArrayResponse(text)
    .map((item) => normalizeTransaction(item))
    .map((item) => explicitDate ? { ...item, date: explicitDate } : item)
    .filter((item) => item.amount > 0);
}

export async function analyzeExpenseImage(
  base64Data: string,
  mimeType: string,
  userMessage?: string,
  userId?: number,
): Promise<ParsedTransaction> {
  const today = getVietnamToday();
  const prompt = `Phân tích ảnh chụp màn hình giao dịch/chuyển khoản/hóa đơn này và trả về JSON:
- amount: số tiền (số nguyên dương, KHÔNG có dấu phân cách)
- description: mô tả ngắn gọn về giao dịch
- category: phân loại (Ăn uống, Di chuyển, Mua sắm, Giải trí, Hóa đơn, Sức khỏe, Giáo dục, Tiết kiệm, Thu nhập, Khác)
- merchant: tên người nhận/gửi hoặc cửa hàng
- date: ngày giao dịch theo YYYY-MM-DD
- type: "income" nếu là NHẬN TIỀN/tiền vào/cộng tiền/lương/thưởng, "expense" nếu là CHUYỂN KHOẢN/chi tiêu/thanh toán/trừ tiền

QUAN TRỌNG: Phân biệt rõ:
- Nếu ảnh hiển thị "NHẬN TIỀN", "+xxx.xxxđ", "Tiền vào", "Chuyển đến bạn" → type = "income"
- Nếu ảnh hiển thị "CHUYỂN KHOẢN", "-xxx.xxxđ", "Thanh toán", "Chi tiêu" → type = "expense"
Ngày hiện tại theo múi giờ Việt Nam (Asia/Ho_Chi_Minh) là ${today}. Nếu người dùng nói "hôm nay" hoặc ảnh không có ngày thì dùng ${today}. Ngày d/M hoặc dd/MM trong nội dung người dùng được hiểu là ngày/tháng.
${userMessage ? 'Ghi chú từ người dùng: ' + userMessage : ''}
Chỉ trả về JSON hợp lệ, KHÔNG bọc trong markdown.`;

  const text = await callGeminiWithFallback([
    prompt,
    { inlineData: { data: base64Data, mimeType } },
  ], userId);

  const parsed = parseJsonResponse(text);
  const explicitDate = resolveMentionedDate(userMessage || '');
  return {
    amount: Math.abs(Number(parsed.amount)) || 0,
    description: (parsed.description as string) || '',
    category: (parsed.category as string) || 'Khác',
    merchant: (parsed.merchant as string) || '',
    date: explicitDate || (isValidIsoDate(parsed.date) ? parsed.date : today),
    type: (parsed.type as string) === 'income' ? 'income' : 'expense',
  };
}

export interface ParsedExpenseText {
  amount: number;
  description: string;
  category: string;
  type: 'income' | 'expense';
}

export async function parseExpenseText(
  message: string,
  userId?: number,
): Promise<ParsedExpenseText> {
  const prompt = `Trích xuất thông tin giao dịch từ tin nhắn. Trả về JSON:
- amount: số tiền (số nguyên dương). "k" = x1000, "tr" = x1000000
- description: mô tả giao dịch
- category: phân loại (Ăn uống, Di chuyển, Mua sắm, Giải trí, Hóa đơn, Sức khỏe, Giáo dục, Tiết kiệm, Thu nhập, Khác)
- type: "income" nếu nhận tiền/lương/thưởng/thu nhập, "expense" nếu chi tiêu/mua/trả

Ví dụ:
- "ăn phở 50k" → {"amount":50000,"description":"ăn phở","category":"Ăn uống","type":"expense"}
- "nhận lương 15tr" → {"amount":15000000,"description":"nhận lương","category":"Thu nhập","type":"income"}
- "bán hàng được 500k" → {"amount":500000,"description":"bán hàng","category":"Thu nhập","type":"income"}

Tin nhắn: "${message}"
Chỉ trả về JSON hợp lệ.`;

  const text = await callGeminiWithFallback([prompt], userId);
  const parsed = parseJsonResponse(text);

  return {
    amount: Math.abs(Number(parsed.amount)) || 0,
    description: (parsed.description as string) || message,
    category: (parsed.category as string) || 'Khác',
    type: (parsed.type as string) === 'income' ? 'income' : 'expense',
  };
}

export async function parseDebtPayment(
  message: string,
  debtNames: string[],
  userId?: number,
  images: TransactionImage[] = [],
): Promise<{ debt_name: string; amount: number; payment_date?: string; note?: string }> {
  const today = getVietnamToday();
  const prompt = `Trích xuất thông tin trả nợ / thu nợ từ tin nhắn hoặc ảnh chuyển khoản/biên lai. Danh sách công nợ hiện có: ${debtNames.join(', ') || '(chưa có)'}.
Trả về JSON:
- debt_name: tên khoản nợ tương ứng nhất trong danh sách (hoặc tên người/chủ nợ nếu phù hợp)
- amount: số tiền nguyên dương (k = x1000, tr/triệu = x1000000)
- payment_date: YYYY-MM-DD (hôm nay theo Asia/Ho_Chi_Minh là ${today})
- note: ghi chú ngắn nếu có
Tin nhắn: "${message || '(xem ảnh)'}"
Chỉ trả về JSON hợp lệ.`;

  const parts: ContentPart[] = [
    prompt,
    ...images.map((image) => ({
      inlineData: { data: image.base64Data, mimeType: image.mimeType },
    })),
  ];

  const text = await callGeminiWithFallback(parts, userId);
  const parsed = parseJsonResponse(text);
  const explicitDate = resolveMentionedDate(message);

  return {
    debt_name: (parsed.debt_name as string) || '',
    amount: Math.abs(Number(parsed.amount)) || 0,
    payment_date: explicitDate || (isValidIsoDate(parsed.payment_date) ? parsed.payment_date : today),
    note: typeof parsed.note === 'string' ? parsed.note.trim() : '',
  };
}

export type UnifiedDebtAiAction =
  | 'create_payable'
  | 'create_receivable'
  | 'pay_principal'
  | 'pay_interest'
  | 'pay_installment'
  | 'collect_receivable'
  | 'none';

export interface ParsedUnifiedDebtAction {
  action: UnifiedDebtAiAction;
  debt_name: string;
  counterparty: string;
  debt_type: 'standard' | 'credit' | 'installment';
  amount: number;
  interest_rate: number;
  interest_rate_period: 'monthly' | 'yearly';
  statement_day: number;
  payment_due_day: number;
  installment_months: number;
  installment_amount: number;
  due_date: string;
  sync_wallet: boolean;
  date: string;
  period_month: string;
  note: string;
}

export async function parseUnifiedDebtAction(
  message: string,
  activeDebtsSummary: string[],
  userId?: number,
  images: TransactionImage[] = [],
): Promise<ParsedUnifiedDebtAction> {
  const today = getVietnamToday();
  const prompt = `Phân tích tin nhắn hoặc ảnh để xác định thao tác CÔNG NỢ (đi vay / mượn tiền / vay tín dụng / trả góp / cho vay / trả nợ / trả lãi / thu nợ).
Danh sách công nợ hiện có: ${activeDebtsSummary.join('; ') || '(chưa có)'}.

Trả về duy nhất 1 JSON object với các trường:
- action: một trong:
  + "create_payable": người dùng ĐI VAY / MƯỢN tiền / mở khoản vay tín dụng / mua trả góp mới
  + "create_receivable": người dùng CHO AI ĐÓ VAY / MƯỢN tiền
  + "pay_principal": người dùng TRẢ NỢ gốc cho khoản đi vay hiện có
  + "pay_interest": người dùng TRẢ LÃI / ĐÓNG LÃI hàng tháng (thường cho vay tín dụng)
  + "pay_installment": người dùng ĐÓNG / THANH TOÁN KỲ TRẢ GÓP
  + "collect_receivable": người dùng THU NỢ / NGƯỜI VAY TRẢ LẠI TIỀN
  + "none": nếu đây là chi tiêu/thu nhập thông thường, KHÔNG liên quan công nợ
- debt_name: tên ngắn gọn, sạch sẽ (KHÔNG chép lại số tiền, lãi suất hay ngày sao kê vào tên!). Nếu trả/thu nợ hiện có, chọn tên khớp nhất trong danh sách. VD: "Vay tín dụng ACB", "Mượn Vợ", "Trả góp iPhone", "Cho Bạn An mượn".
- counterparty: tên chủ nợ / ngân hàng / người vay ngắn gọn. VD: "ACB", "Vợ", "VPBank", "Bạn An", "Home Credit".
- debt_type: "credit" (vay tín dụng, thẻ tín dụng, vay có sao kê/trả lãi hàng tháng — kể cả khi người dùng gõ nhầm thành "tính dụng"), "installment" (trả góp nhiều kỳ/tháng), hoặc "standard" (vay/mượn/cho vay thường).
- amount: số tiền gốc nguyên dương (k=1000, tr/triệu/củ=1000000). Có thể 0 nếu người dùng chỉ xác nhận đã trả kỳ/lãi mà không nêu số tiền.
- interest_rate: số phần trăm lãi suất (VD: 1.8 nếu ghi "1.8% tháng", 12 nếu ghi "12%/năm", 0 nếu không nêu).
- interest_rate_period: "monthly" nếu lãi suất tính theo tháng (VD "1.8% tháng", "1.8%/tháng"), "yearly" nếu tính theo năm hoặc không rõ.
- statement_day: số nguyên 1..31 nếu có ngày sao kê hàng tháng (VD "sao kê ngày 20" => 20), không có thì 0.
- payment_due_day: số nguyên 1..31 nếu có ngày hạn trả lãi/trả góp hàng tháng (kể cả khi gõ nhầm "hạng trả ngày 5" => 5), không có thì 0.
- installment_months: số kỳ trả góp theo tháng (VD "12 tháng" => 12), không phải trả góp thì 0.
- installment_amount: số tiền trả góp mỗi tháng nếu nêu rõ (VD "mỗi tháng 2tr" => 2000000), không rõ thì 0.
- due_date: YYYY-MM-DD CHỈ KHI người dùng nêu rõ 1 ngày đáo hạn cụ thể duy nhất (VD "hạn 30/12/2026"); nếu không biết ngày trả hoặc là lịch lặp hàng tháng ("hàng tháng", "tháng sau") thì để "" (chuỗi rỗng).
- sync_wallet: true nếu khoản vay/cho vay này làm tăng/giảm tiền ví thực tế ngay (BẮT BUỘC true cho các khoản vay tiền mặt, vay tín dụng/thẻ tín dụng như "Vay tín dụng ACB 34tr...", mượn tiền, cho vay tiền; false nếu là mua hàng trả góp chưa xuất tiền mặt một cục, trừ khi người dùng bảo trừ ví; false nếu người dùng ghi rõ không cộng/trừ ví).
- date: YYYY-MM-DD ngày phát sinh (hôm nay theo Asia/Ho_Chi_Minh là ${today}).
- period_month: YYYY-MM nếu trả lãi/trả góp cho tháng cụ thể (mặc định "${today.slice(0, 7)}").
- note: ghi chú tóm tắt các điều khoản quan trọng nếu có (VD "Hạn trả ngày 5 tháng sau hàng tháng"), KHÔNG lặp lại nguyên câu dài dòng.

Ví dụ mẫu:
1) "vay tính dụng ACB 20tr lãi 1.8% tháng, sao kê ngày 20 và hạng trả ngày 5 tháng sau hàng tháng"
=> {"action":"create_payable","debt_name":"Vay tín dụng ACB","counterparty":"ACB","debt_type":"credit","amount":20000000,"interest_rate":1.8,"interest_rate_period":"monthly","statement_day":20,"payment_due_day":5,"installment_months":0,"installment_amount":0,"due_date":"","sync_wallet":true,"date":"${today}","period_month":"${today.slice(0, 7)}","note":"Hạn trả ngày 5 tháng sau hàng tháng"}
2) "mua trả góp iPhone 24tr 12 tháng mỗi tháng 2tr đóng ngày 10"
=> {"action":"create_payable","debt_name":"Trả góp iPhone","counterparty":"Trả góp","debt_type":"installment","amount":24000000,"interest_rate":0,"interest_rate_period":"yearly","statement_day":0,"payment_due_day":10,"installment_months":12,"installment_amount":2000000,"due_date":"","sync_wallet":false,"date":"${today}","period_month":"${today.slice(0, 7)}","note":"Đóng ngày 10 hàng tháng"}

Tin nhắn: "${message || '(xem ảnh)'}"
Chỉ trả JSON hợp lệ.`;

  const parts: ContentPart[] = [
    prompt,
    ...images.map((image) => ({
      inlineData: { data: image.base64Data, mimeType: image.mimeType },
    })),
  ];

  const text = await callGeminiWithFallback(parts, userId);
  const parsed = parseJsonResponse(text);
  const explicitDate = resolveMentionedDate(message);
  const validActions: UnifiedDebtAiAction[] = [
    'create_payable',
    'create_receivable',
    'pay_principal',
    'pay_interest',
    'pay_installment',
    'collect_receivable',
    'none',
  ];
  const rawAction = String(parsed.action || 'none') as UnifiedDebtAiAction;
  const action: UnifiedDebtAiAction = validActions.includes(rawAction) ? rawAction : 'none';
  const debtType = parsed.debt_type === 'credit' || parsed.debt_type === 'installment'
    ? parsed.debt_type
    : 'standard';
  const interestPeriod = parsed.interest_rate_period === 'monthly' || (debtType === 'credit' && parsed.interest_rate_period !== 'yearly')
    ? 'monthly'
    : 'yearly';
  const periodMonth = typeof parsed.period_month === 'string' && /^\d{4}-\d{2}$/.test(parsed.period_month)
    ? parsed.period_month
    : today.slice(0, 7);
  const clampDay = (val: unknown) => {
    const n = Math.round(Number(val) || 0);
    return n >= 1 && n <= 31 ? n : 0;
  };

  const explicitNoWalletSync = /không\s+(?:cộng|trừ|đồng\s+bộ)\s+ví|chỉ\s+theo\s+dõi/iu.test(message);
  const syncWallet = explicitNoWalletSync
    ? false
    : debtType === 'installment'
      ? parsed.sync_wallet === true
      : debtType === 'credit'
        ? true
        : parsed.sync_wallet !== false;

  return {
    action,
    debt_name: String(parsed.debt_name || '').trim().slice(0, 120),
    counterparty: String(parsed.counterparty || '').trim().slice(0, 120),
    debt_type: debtType,
    amount: Math.max(0, Math.round(Math.abs(Number(parsed.amount)) || 0)),
    interest_rate: Math.max(0, Math.min(1000, Number(parsed.interest_rate) || 0)),
    interest_rate_period: interestPeriod,
    statement_day: clampDay(parsed.statement_day),
    payment_due_day: clampDay(parsed.payment_due_day),
    installment_months: Math.max(0, Math.min(600, Math.round(Number(parsed.installment_months) || 0))),
    installment_amount: Math.max(0, Math.round(Math.abs(Number(parsed.installment_amount)) || 0)),
    due_date: isValidIsoDate(parsed.due_date) ? parsed.due_date : '',
    sync_wallet: syncWallet,
    date: explicitDate || (isValidIsoDate(parsed.date) ? parsed.date : today),
    period_month: periodMonth,
    note: typeof parsed.note === 'string' ? parsed.note.trim().slice(0, 500) : '',
  };
}

export async function transcribeAudio(
  base64Data: string,
  mimeType: string,
  userId?: number,
): Promise<string> {
  const cleanMimeType = mimeType.split(';')[0].trim() || 'audio/webm';
  if (userId) {
    const whisperText = await transcribeWithConfiguredWhisper(userId, base64Data, cleanMimeType);
    if (whisperText !== null) {
      return whisperText;
    }
  }
  const prompt = `Nghe đoạn âm thanh tiếng Việt này và chép lại CHÍNH XÁC nội dung người dùng vừa nói (thường là ghi chép thu/chi tài chính như "ăn trưa 50k", "cà phê 35 nghìn", "nhận lương 15 triệu").
Quy tắc bắt buộc:
- Chỉ trả về đúng câu chữ tiếng Việt nghe được, ưu tiên viết số tiền gọn rõ (ví dụ: 50k, 100 nghìn, 15 triệu).
- Tuyệt đối KHÔNG thêm giải thích, không bọc dấu ngoặc kép, không markdown.
- Nếu đoạn âm thanh chỉ có tiếng ồn hoặc im lặng không có lời nói, trả về duy nhất từ: EMPTY`;

  const text = await callGeminiWithFallback(
    [
      prompt,
      { inlineData: { data: base64Data, mimeType: cleanMimeType } },
    ],
    userId,
  );

  const cleaned = text.trim().replace(/^["'“”`]+|["'“”`]+$/g, '').trim();
  if (!cleaned || /^empty$/i.test(cleaned)) return '';
  return cleaned;
}
