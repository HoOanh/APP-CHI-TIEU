"use client"

import * as React from "react"
import * as PopoverPrimitive from "radix-ui/popover"
import { CalendarDays, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, X } from "lucide-react"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

interface DatePickerProps {
  id?: string
  value: string
  onChange: (value: string) => void
  label?: string
  placeholder?: string
  min?: string
  max?: string
  disabled?: boolean
  invalid?: boolean
  clearable?: boolean
  className?: string
}

type PickerView = "day" | "month" | "year"

const MONTH_SHORT_LABELS = [
  "Thg 1",
  "Thg 2",
  "Thg 3",
  "Thg 4",
  "Thg 5",
  "Thg 6",
  "Thg 7",
  "Thg 8",
  "Thg 9",
  "Thg 10",
  "Thg 11",
  "Thg 12",
]

function isValidYmd(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return false
  const check = new Date(Date.UTC(year, month - 1, day))
  return (
    check.getUTCFullYear() === year
    && check.getUTCMonth() === month - 1
    && check.getUTCDate() === day
  )
}

function parseIsoParts(value: string): { year: number; month: number; day: number } | null {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  return isValidYmd(year, month, day) ? { year, month, day } : null
}

function formatDisplayDate(value: string): string {
  const parts = parseIsoParts(value)
  if (!parts) return ""
  return `${String(parts.day).padStart(2, "0")}/${String(parts.month).padStart(2, "0")}/${parts.year}`
}

function parseUserTypedDate(raw: string): string | null {
  const text = raw.trim()
  if (!text) return ""

  // dd/mm/yyyy or dd-mm-yyyy or d/m/yyyy
  const dmy = text.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/)
  if (dmy) {
    const day = Number(dmy[1])
    const month = Number(dmy[2])
    const year = Number(dmy[3])
    if (!isValidYmd(year, month, day)) return null
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
  }

  // yyyy-mm-dd or yyyy/mm/dd
  const ymd = text.match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})$/)
  if (ymd) {
    const year = Number(ymd[1])
    const month = Number(ymd[2])
    const day = Number(ymd[3])
    if (!isValidYmd(year, month, day)) return null
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
  }

  return null
}

function toIsoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
}

function getTodayParts(): { year: number; month: number; day: number; iso: string } {
  const now = new Date()
  const year = now.getFullYear()
  const month = now.getMonth() + 1
  const day = now.getDate()
  return { year, month, day, iso: toIsoDate(year, month, day) }
}

export function DatePicker({
  id,
  value,
  onChange,
  label,
  placeholder = "dd/mm/yyyy",
  min,
  max,
  disabled,
  invalid,
  clearable = true,
  className,
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false)
  const [view, setView] = React.useState<PickerView>("day")
  const [viewYear, setViewYear] = React.useState(() => parseIsoParts(value)?.year ?? getTodayParts().year)
  const [viewMonth, setViewMonth] = React.useState(() => parseIsoParts(value)?.month ?? getTodayParts().month)
  const [draftText, setDraftText] = React.useState(() => formatDisplayDate(value))
  const [isEditingText, setIsEditingText] = React.useState(false)
  const anchorRef = React.useRef<HTMLDivElement>(null)

  const syncCalendarToValue = (iso: string) => {
    const parts = parseIsoParts(iso) ?? getTodayParts()
    setViewYear(parts.year)
    setViewMonth(parts.month)
  }

  const openPicker = () => {
    if (disabled) return
    syncCalendarToValue(value)
    setView("day")
    setOpen(true)
  }

  const commitDraftText = () => {
    setIsEditingText(false)
    const trimmed = draftText.trim()
    if (!trimmed) {
      if (clearable) {
        onChange("")
      } else {
        setDraftText(formatDisplayDate(value))
      }
      return
    }
    const parsed = parseUserTypedDate(trimmed)
    if (!parsed) {
      setDraftText(formatDisplayDate(value))
      return
    }
    if ((min && parsed < min) || (max && parsed > max)) {
      setDraftText(formatDisplayDate(value))
      return
    }
    onChange(parsed)
    syncCalendarToValue(parsed)
    setDraftText(formatDisplayDate(parsed))
  }

  const shiftMonth = (delta: number) => {
    const d = new Date(Date.UTC(viewYear, viewMonth - 1 + delta, 1))
    setViewYear(d.getUTCFullYear())
    setViewMonth(d.getUTCMonth() + 1)
  }

  const today = getTodayParts()
  const firstWeekday = (new Date(Date.UTC(viewYear, viewMonth - 1, 1)).getUTCDay() + 6) % 7
  const calendarDays = Array.from({ length: 42 }, (_, index) => {
    const dt = new Date(Date.UTC(viewYear, viewMonth - 1, index - firstWeekday + 1))
    return {
      year: dt.getUTCFullYear(),
      month: dt.getUTCMonth() + 1,
      day: dt.getUTCDate(),
      iso: toIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()),
    }
  })

  const decadeStart = Math.floor(viewYear / 10) * 10
  const yearCells = Array.from({ length: 12 }, (_, idx) => decadeStart - 1 + idx)

  return (
    <div className="min-w-0 space-y-2">
      {label ? <Label htmlFor={id}>{label}</Label> : null}
      <PopoverPrimitive.Root
        open={open}
        onOpenChange={(nextOpen) => {
          if (nextOpen) {
            syncCalendarToValue(value)
            setView("day")
          }
          setOpen(nextOpen)
        }}
      >
        <PopoverPrimitive.Anchor asChild>
          <div
            ref={anchorRef}
            data-invalid={invalid || undefined}
            className={cn(
              "flex h-11 w-full min-w-0 items-center gap-1.5 rounded-xl border border-input bg-white px-3 shadow-xs transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 data-[invalid=true]:border-destructive data-[invalid=true]:ring-3 data-[invalid=true]:ring-destructive/20",
              disabled && "cursor-not-allowed opacity-50",
              className,
            )}
          >
            <input
              id={id}
              type="text"
              inputMode="numeric"
              disabled={disabled}
              value={isEditingText ? draftText : formatDisplayDate(value)}
              placeholder={placeholder}
              aria-label={label || "Nhập hoặc chọn ngày"}
              onFocus={() => {
                setIsEditingText(true)
                setDraftText(formatDisplayDate(value))
                openPicker()
              }}
              onClick={() => {
                if (!open) openPicker()
              }}
              onChange={(event) => {
                const next = event.target.value
                setDraftText(next)
                const parsed = parseUserTypedDate(next)
                if (parsed && (!min || parsed >= min) && (!max || parsed <= max)) {
                  syncCalendarToValue(parsed)
                }
              }}
              onBlur={commitDraftText}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault()
                  commitDraftText()
                  setOpen(false)
                } else if (event.key === "Escape" || event.key === "Tab") {
                  setOpen(false)
                }
              }}
              className="h-full min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground md:text-sm tabular-nums"
            />
            {value && clearable && !disabled ? (
              <button
                type="button"
                aria-label="Xóa ngày"
                onMouseDown={(event) => event.preventDefault()}
                onClick={(event) => {
                  event.stopPropagation()
                  onChange("")
                  setDraftText("")
                }}
                className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="size-3.5" />
              </button>
            ) : null}
            <button
              type="button"
              disabled={disabled}
              aria-label={label ? `Mở lịch ${label}` : "Mở lịch chọn ngày"}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                if (disabled) return
                if (open) setOpen(false)
                else openPicker()
              }}
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
            >
              <CalendarDays aria-hidden className="size-4" />
            </button>
          </div>
        </PopoverPrimitive.Anchor>
        <PopoverPrimitive.Portal>
          <PopoverPrimitive.Content
            side="bottom"
            align="start"
            sideOffset={6}
            collisionPadding={12}
            onOpenAutoFocus={(event) => event.preventDefault()}
            onInteractOutside={(event) => {
              if (anchorRef.current?.contains(event.target as Node)) {
                event.preventDefault()
              }
            }}
            onMouseDown={(event) => {
              if ((event.target as HTMLElement).closest("button")) {
                event.preventDefault()
              }
            }}
            className="z-[90] w-[min(20.5rem,calc(100vw-1.5rem))] rounded-2xl border border-slate-200 bg-white p-3 shadow-[0_16px_48px_-18px_rgba(15,23,42,.35)] outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
          >
            {view === "day" ? (
              <>
                <div className="mb-2.5 flex items-center justify-between gap-1">
                  <div className="flex items-center">
                    <button
                      type="button"
                      aria-label="Năm trước"
                      onClick={() => setViewYear((y) => y - 1)}
                      className="inline-flex size-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    >
                      <ChevronsLeft className="size-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Tháng trước"
                      onClick={() => shiftMonth(-1)}
                      className="inline-flex size-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    >
                      <ChevronLeft className="size-4" />
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setView("month")}
                      className="rounded-lg px-2 py-1 text-sm font-semibold text-slate-900 transition hover:bg-emerald-50 hover:text-emerald-800"
                    >
                      Thg {viewMonth}
                    </button>
                    <button
                      type="button"
                      onClick={() => setView("year")}
                      className="rounded-lg px-2 py-1 text-sm font-semibold tabular-nums text-slate-900 transition hover:bg-emerald-50 hover:text-emerald-800"
                    >
                      {viewYear}
                    </button>
                  </div>
                  <div className="flex items-center">
                    <button
                      type="button"
                      aria-label="Tháng sau"
                      onClick={() => shiftMonth(1)}
                      className="inline-flex size-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    >
                      <ChevronRight className="size-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Năm sau"
                      onClick={() => setViewYear((y) => y + 1)}
                      className="inline-flex size-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    >
                      <ChevronsRight className="size-4" />
                    </button>
                  </div>
                </div>
                <div className="mb-1 grid grid-cols-7 text-center text-[11px] font-medium text-slate-500">
                  {["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((weekday) => (
                    <span key={weekday} className="py-1">{weekday}</span>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {calendarDays.map((cell) => {
                    const outsideMonth = cell.month !== viewMonth || cell.year !== viewYear
                    const selected = cell.iso === value
                    const isToday = cell.iso === today.iso
                    const tooEarly = min ? cell.iso < min : false
                    const tooLate = max ? cell.iso > max : false
                    return (
                      <button
                        key={cell.iso}
                        type="button"
                        disabled={tooEarly || tooLate}
                        aria-label={`${cell.day}/${cell.month}/${cell.year}`}
                        aria-pressed={selected}
                        onClick={() => {
                          setIsEditingText(false)
                          onChange(cell.iso)
                          setDraftText(formatDisplayDate(cell.iso))
                          setOpen(false)
                        }}
                        className={cn(
                          "mx-auto inline-flex size-9 items-center justify-center rounded-lg text-sm tabular-nums transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-30",
                          selected
                            ? "bg-emerald-700 font-semibold text-white"
                            : isToday
                              ? "border border-emerald-300 bg-emerald-50 font-semibold text-emerald-800"
                              : outsideMonth
                                ? "text-slate-300 hover:bg-slate-50"
                                : "text-slate-700 hover:bg-emerald-50 hover:text-emerald-900",
                        )}
                      >
                        {cell.day}
                      </button>
                    )
                  })}
                </div>
              </>
            ) : null}

            {view === "month" ? (
              <>
                <div className="mb-3 flex items-center justify-between">
                  <button
                    type="button"
                    aria-label="Năm trước"
                    onClick={() => setViewYear((y) => y - 1)}
                    className="inline-flex size-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
                  >
                    <ChevronsLeft className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setView("year")}
                    className="rounded-lg px-2.5 py-1 text-sm font-semibold tabular-nums text-slate-900 hover:bg-emerald-50 hover:text-emerald-800"
                  >
                    Năm {viewYear}
                  </button>
                  <button
                    type="button"
                    aria-label="Năm sau"
                    onClick={() => setViewYear((y) => y + 1)}
                    className="inline-flex size-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
                  >
                    <ChevronsRight className="size-4" />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2 py-1">
                  {MONTH_SHORT_LABELS.map((monthName, index) => {
                    const mNum = index + 1
                    const isSelectedMonth = parseIsoParts(value)?.year === viewYear && parseIsoParts(value)?.month === mNum
                    const isCurrentMonth = today.year === viewYear && today.month === mNum
                    return (
                      <button
                        key={monthName}
                        type="button"
                        onClick={() => {
                          setViewMonth(mNum)
                          setView("day")
                        }}
                        className={cn(
                          "flex h-10 items-center justify-center rounded-xl text-xs font-medium transition",
                          isSelectedMonth
                            ? "bg-emerald-700 font-semibold text-white"
                            : isCurrentMonth
                              ? "border border-emerald-200 bg-emerald-50 font-semibold text-emerald-800"
                              : "text-slate-700 hover:bg-slate-100",
                        )}
                      >
                        {monthName}
                      </button>
                    )
                  })}
                </div>
              </>
            ) : null}

            {view === "year" ? (
              <>
                <div className="mb-3 flex items-center justify-between">
                  <button
                    type="button"
                    aria-label="Thập kỷ trước"
                    onClick={() => setViewYear((y) => y - 10)}
                    className="inline-flex size-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
                  >
                    <ChevronsLeft className="size-4" />
                  </button>
                  <span className="text-sm font-semibold tabular-nums text-slate-900">
                    {decadeStart} – {decadeStart + 9}
                  </span>
                  <button
                    type="button"
                    aria-label="Thập kỷ sau"
                    onClick={() => setViewYear((y) => y + 10)}
                    className="inline-flex size-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
                  >
                    <ChevronsRight className="size-4" />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2 py-1">
                  {yearCells.map((yr) => {
                    const outOfDecade = yr < decadeStart || yr > decadeStart + 9
                    const isSelectedYear = parseIsoParts(value)?.year === yr
                    const isCurrentYear = today.year === yr
                    return (
                      <button
                        key={yr}
                        type="button"
                        onClick={() => {
                          setViewYear(yr)
                          setView("month")
                        }}
                        className={cn(
                          "flex h-10 items-center justify-center rounded-xl text-xs font-medium tabular-nums transition",
                          isSelectedYear
                            ? "bg-emerald-700 font-semibold text-white"
                            : isCurrentYear
                              ? "border border-emerald-200 bg-emerald-50 font-semibold text-emerald-800"
                              : outOfDecade
                                ? "text-slate-400 hover:bg-slate-50"
                                : "text-slate-700 hover:bg-slate-100",
                        )}
                      >
                        {yr}
                      </button>
                    )
                  })}
                </div>
              </>
            ) : null}

            <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2">
              <button
                type="button"
                onClick={() => {
                  setIsEditingText(false)
                  onChange(today.iso)
                  setDraftText(formatDisplayDate(today.iso))
                  setOpen(false)
                }}
                className="rounded-md px-2 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
              >
                Hôm nay
              </button>
              <div className="flex items-center gap-1">
                {view !== "day" ? (
                  <button
                    type="button"
                    onClick={() => setView("day")}
                    className="rounded-md px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                  >
                    Xem ngày
                  </button>
                ) : null}
                {value && clearable ? (
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditingText(false)
                      onChange("")
                      setDraftText("")
                      setOpen(false)
                    }}
                    className="rounded-md px-2 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100"
                  >
                    Xóa ngày
                  </button>
                ) : null}
              </div>
            </div>
          </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
      </PopoverPrimitive.Root>
    </div>
  )
}
