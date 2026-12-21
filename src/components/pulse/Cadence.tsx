import { CalendarDays, Mail, MessageSquare } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { hourLabel, previewReviews, type Frequency, type PulseCadence } from "@/lib/pulse/cadence";

const frequencies: Record<Frequency, string> = {
  weekly: "Weekly", fortnightly: "Every two weeks", monthly: "Monthly", off: "Off",
};
const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const control = "mt-1.5 h-10 w-full rounded-md border border-slate-200 bg-white px-2 text-sm font-normal text-slate-900 focus-visible:ring-2 focus-visible:ring-emerald-600";

export function Cadence({ value, onChange }: { value: PulseCadence; onChange: (v: PulseCadence) => void }) {
  const edit = (patch: Partial<PulseCadence>) => onChange({ ...value, ...patch });
  const reviews = previewReviews(value);
  return (
    <div className="grid items-start gap-5 text-sm text-slate-900 lg:grid-cols-[3fr_2fr]">
      <section className="min-w-0 space-y-5 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Communication preferences</h2>
          <label className="flex items-center gap-2 text-xs">
            Pause plan
            <Switch checked={value.paused} onCheckedChange={paused => edit({ paused })} />
          </label>
        </div>
        <fieldset>
          <legend className="mb-1.5 font-medium">Preferred channel</legend>
          <div className="grid grid-cols-2 gap-2">
            {(["sms", "email"] as const).map(channel => {
              const Icon = channel === "sms" ? MessageSquare : Mail;
              return (
                <button key={channel} type="button" aria-pressed={value.channel === channel}
                  onClick={() => edit({ channel })}
                  className="flex h-10 items-center justify-center gap-2 rounded-md border border-slate-200 font-medium aria-pressed:border-emerald-700 aria-pressed:bg-emerald-50 aria-pressed:text-emerald-800">
                  <Icon size={16} aria-hidden />{channel === "sms" ? "Text message" : "Email"}
                </button>
              );
            })}
          </div>
        </fieldset>
        <div className="grid gap-4 font-medium sm:grid-cols-2">
          {(["digest", "expertRequests"] as const).map(key => (
            <label key={key}>{key === "digest" ? "Pulse update" : "Expert questions"}
              <select className={control} value={value[key]} onChange={e => edit({ [key]: e.target.value })}>
                {Object.entries(frequencies).map(([f, label]) => <option key={f} value={f}>{label}</option>)}
              </select>
            </label>
          ))}
          <label>Review day
            <select className={control} value={value.weekday} onChange={e => edit({ weekday: Number(e.target.value) })}>
              {weekdays.map((day, i) => <option key={day} value={i + 1}>{day}</option>)}
            </select>
          </label>
          <label>Time (Eastern)
            <select className={control} value={value.hour} onChange={e => edit({ hour: Number(e.target.value) })}>
              {Array.from({ length: 8 }, (_, i) => <option key={i} value={9 + i}>{hourLabel(9 + i)}</option>)}
            </select>
          </label>
        </div>
        <div className="divide-y divide-slate-100">
          {([
            ["monthlyReport", "Monthly performance report"],
            ["leadCheckIn", "Monthly lead quality check-in"],
            ["urgentOpportunities", "Review urgent media opportunities as they arise"],
          ] as const).map(([key, label]) => (
            <label key={key} className="flex items-center justify-between gap-4 py-3">
              {label}<Switch checked={value[key]} onCheckedChange={checked => edit({ [key]: checked })} />
            </label>
          ))}
          <label className="block pt-3 font-medium">Follow up on unanswered requests
            <select className={control} value={value.reminderDays} onChange={e => edit({ reminderDays: Number(e.target.value) })}>
              {[0, 2, 3, 5, 7].map(days => <option key={days} value={days}>{days ? `After ${days} business days` : "Off"}</option>)}
            </select>
          </label>
        </div>
      </section>
      <aside className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <h2 className="flex items-center gap-2 font-semibold"><CalendarDays className="text-emerald-700" size={18} />Upcoming reviews</h2>
        <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-emerald-900">Drafts only. Saving this plan won’t schedule or send any messages.</p>
        <div aria-live="polite">
          {reviews.length ? (
            <ol className="divide-y divide-slate-100">
              {reviews.map(review => (
                <li key={review.label} className="py-4">
                  <div className="font-medium">{review.label}</div>
                  <p className="mt-1 text-slate-600">{review.topics.join(" · ")}</p>
                </li>
              ))}
            </ol>
          ) : <p className="py-4 text-slate-600">{value.paused ? "Plan paused." : "No recurring reviews selected."}</p>}
        </div>
        <p className="text-xs leading-relaxed text-slate-500">Routine topics share one weekly review at most. Monthly items fall on the first {weekdays[value.weekday - 1]} of the month. Urgent opportunities and reminders depend on activity.</p>
      </aside>
    </div>
  );
}
