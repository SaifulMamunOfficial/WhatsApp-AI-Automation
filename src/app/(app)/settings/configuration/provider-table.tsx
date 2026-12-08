"use client";

import { CheckCircle2, ExternalLink, KeyRound, Loader2, Pencil, PlugZap, Plus, Trash2 } from "lucide-react";
import { startTransition, useActionState, useState } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { Modal } from "@/components/modal";
import { Alert, Badge, Card, EmptyState, Field, buttonClass, cn, fieldClass } from "@/components/ui";
import { removeKeyAction, saveProviderAction, testProviderAction, type ConfigFormState } from "@/core/ai/config-actions";
import { useI18n } from "@/lib/i18n/client";

export type ProviderName = "anthropic" | "openai" | "gemini";

export interface ProviderView {
  provider: ProviderName;
  label: string;
  vendor: string;
  hasKey: boolean;
  keyHint: string | null;
  envKey: boolean;
  model: string | null;
  defaultModel: string;
  active: boolean;
  keyUrl: string;
  /** Model ids offered in the picker (the first is the default). */
  models: string[];
}

const CUSTOM = "__custom__";

/** The AI services the bot can use: a table of the ones set up, and a popup to add or change one. */
export function ProviderTable({ providers }: { providers: ProviderView[] }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState<ProviderName | "new" | null>(null);
  const configured = providers.filter((p) => p.hasKey || p.envKey);
  const editingView = editing && editing !== "new" ? providers.find((p) => p.provider === editing) : undefined;

  const addButton = (
    <button type="button" onClick={() => setEditing("new")} className={buttonClass("primary", "md")}>
      <Plus aria-hidden className="size-4" />
      {t("নতুন AI যোগ করুন")}
    </button>
  );

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">{t("AI provider ও API key")}</h2>
          <p className="max-w-prose text-sm text-muted">{t("Key সার্ভারে এনক্রিপ্ট করে রাখা হয় এবং এখানে আর কখনো দেখানো হয় না (শুধু শেষ ৪ অক্ষর)। একবারে একটাই provider চালু থাকে।")}</p>
        </div>
        {configured.length > 0 && addButton}
      </div>

      {configured.length === 0 ? (
        <Card>
          <EmptyState icon={<KeyRound className="size-6" />} title={t("এখনো কোনো AI যোগ করা হয়নি")} hint={t("Claude, ChatGPT বা Gemini বেছে তার API key দিন।")} />
          <div className="flex justify-center pb-6">{addButton}</div>
        </Card>
      ) : (
        <Card className="overflow-hidden p-0">
          {/* Phones: one block per provider. */}
          <ul className="divide-y divide-border lg:hidden">
            {configured.map((p) => (
              <li key={p.provider} className="space-y-3 p-4">
                <div className="flex items-start gap-2">
                  <ProviderName p={p} />
                  <span className="ml-auto">
                    <StatusCell p={p} />
                  </span>
                </div>
                <dl className="grid grid-cols-2 gap-2 text-sm">
                  <div className="min-w-0">
                    <dt className="text-xs text-muted">{t("মডেল")}</dt>
                    <dd>
                      <ModelCell p={p} />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">API key</dt>
                    <dd>
                      <KeyCell p={p} />
                    </dd>
                  </div>
                </dl>
                <RowActions p={p} onEdit={() => setEditing(p.provider)} />
              </li>
            ))}
          </ul>

          {/* Larger screens: a table. */}
          <table className="hidden w-full text-sm lg:table">
            <thead className="border-b border-border bg-surface-2 text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">{t("Provider")}</th>
                <th scope="col" className="px-4 py-3 font-semibold">{t("মডেল")}</th>
                <th scope="col" className="px-4 py-3 font-semibold">API key</th>
                <th scope="col" className="px-4 py-3 font-semibold">{t("অবস্থা")}</th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">{t("কাজ")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {configured.map((p) => (
                <tr key={p.provider} className={cn("align-top", p.active && "bg-success-soft/40")}>
                  <td className="px-4 py-3.5">
                    <ProviderName p={p} />
                  </td>
                  <td className="px-4 py-3.5">
                    <ModelCell p={p} />
                  </td>
                  <td className="px-4 py-3.5">
                    <KeyCell p={p} />
                  </td>
                  <td className="px-4 py-3.5">
                    <StatusCell p={p} />
                  </td>
                  <td className="px-4 py-3.5">
                    <RowActions p={p} onEdit={() => setEditing(p.provider)} alignEnd />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editingView ? t("{name} বদলান", { name: editingView.label }) : t("নতুন AI যোগ করুন")}>
        <ProviderForm providers={providers} initial={editingView} anyActive={providers.some((p) => p.active && p.hasKey)} onDone={() => setEditing(null)} />
      </Modal>
    </section>
  );
}

function ProviderName({ p }: { p: ProviderView }) {
  return (
    <span className="min-w-0">
      <span className="block font-semibold">{p.label}</span>
      <span className="block text-xs text-muted">{p.vendor}</span>
    </span>
  );
}

function ModelCell({ p }: { p: ProviderView }) {
  const { t } = useI18n();
  return (
    <span className="block min-w-0 break-all font-mono text-[13px]">
      {p.model ?? p.defaultModel}
      {!p.model && <span className="block font-sans text-xs text-muted">{t("ডিফল্ট")}</span>}
    </span>
  );
}

function KeyCell({ p }: { p: ProviderView }) {
  const { t } = useI18n();
  if (p.hasKey) return <span className="font-mono text-[13px]">••••{p.keyHint ?? ""}</span>;
  return <Badge tone="info">{t("সার্ভারের .env-এ")}</Badge>;
}

function StatusCell({ p }: { p: ProviderView }) {
  const { t } = useI18n();
  const [, save, pending] = useActionState<ConfigFormState, FormData>(saveProviderAction, {});
  if (p.active && p.hasKey)
    return (
      <Badge tone="success" className="whitespace-nowrap">
        <CheckCircle2 aria-hidden className="size-3.5" />
        {t("bot এটা ব্যবহার করছে")}
      </Badge>
    );
  if (!p.hasKey) return <span className="text-xs text-muted">{t("key সেভ করলে চালু করা যাবে")}</span>;
  return (
    <form action={save}>
      <input type="hidden" name="provider" value={p.provider} />
      <input type="hidden" name="model" value={p.model ?? ""} />
      <input type="hidden" name="active" value="on" />
      <button type="submit" disabled={pending} className={buttonClass("secondary", "sm")}>
        {pending ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <PlugZap aria-hidden className="size-4" />}
        {t("এটা ব্যবহার করুন")}
      </button>
    </form>
  );
}

function RowActions({ p, onEdit, alignEnd }: { p: ProviderView; onEdit: () => void; alignEnd?: boolean }) {
  const { t } = useI18n();
  const [tested, test, testing] = useActionState<ConfigFormState, FormData>(testProviderAction, {});
  return (
    <div className={cn("space-y-1.5", alignEnd && "text-right")}>
      <div className={cn("flex items-center gap-1.5", alignEnd ? "justify-end" : "flex-wrap")}>
        <form action={test}>
          <input type="hidden" name="provider" value={p.provider} />
          <button type="submit" disabled={testing} className={buttonClass("secondary", "sm")}>
            {testing ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <PlugZap aria-hidden className="size-4" />}
            {testing ? t("পরীক্ষা চলছে…") : t("পরীক্ষা করুন")}
          </button>
        </form>
        <button type="button" onClick={onEdit} aria-label={t("সম্পাদনা")} title={t("সম্পাদনা")} className={buttonClass("ghost", "sm", "px-2.5")}>
          <Pencil aria-hidden className="size-4" />
        </button>
        {p.hasKey && (
          <ConfirmAction
            action={removeKeyAction}
            fields={{ provider: p.provider }}
            title={t("Key মুছবেন?")}
            message={t("{name}-এর সেভ করা key মুছে যাবে। এটা চালু থাকলে AI উত্তর বন্ধ হবে।", { name: p.label })}
            confirmLabel={t("Key মুছুন")}
            danger
            ariaLabel={t("Key মুছুন")}
            tooltip={t("Key মুছুন")}
            className={buttonClass("ghost", "sm", "px-2.5 text-danger hover:bg-danger-soft")}
          >
            <Trash2 aria-hidden className="size-4" />
          </ConfirmAction>
        )}
      </div>
      {tested.ok && <p role="status" className="text-xs font-medium text-success">{t(tested.ok)}</p>}
      {tested.error && <p role="alert" className="break-words text-xs font-medium text-danger">{t(tested.error)}</p>}
    </div>
  );
}

/** Add (pick the AI, then the model, then the key) or change one provider. Rendered only while the popup is open. */
function ProviderForm({ providers, initial, anyActive, onDone }: { providers: ProviderView[]; initial?: ProviderView; anyActive: boolean; onDone: () => void }) {
  const { t } = useI18n();
  // When adding, start with an AI that has no key yet.
  const [name, setName] = useState<ProviderName>(initial?.provider ?? providers.find((p) => !p.hasKey)?.provider ?? providers[0].provider);
  const p = providers.find((x) => x.provider === name)!;
  const startModel = p.model ?? p.defaultModel;
  const [choice, setChoice] = useState(p.models.includes(startModel) ? startModel : CUSTOM);
  const [custom, setCustom] = useState(p.models.includes(startModel) ? "" : startModel);
  const [state, save, saving] = useActionState<ConfigFormState, FormData>(async (prev, fd) => {
    const r = await saveProviderAction(prev, fd);
    if (r.ok) onDone();
    return r;
  }, {});

  function pickProvider(next: ProviderName) {
    setName(next);
    const n = providers.find((x) => x.provider === next)!;
    const m = n.model ?? n.defaultModel;
    setChoice(n.models.includes(m) ? m : CUSTOM);
    setCustom(n.models.includes(m) ? "" : m);
  }

  const needsKey = !p.hasKey && !p.envKey;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        fd.set("provider", name);
        const model = choice === CUSTOM ? custom.trim() : choice;
        // The default model is stored as "none", so a later default change still applies.
        fd.set("model", model === p.defaultModel ? "" : model);
        startTransition(() => save(fd));
      }}
      className="space-y-4"
    >
      <Field label={t("১. কোন AI")}>
        <select value={name} disabled={!!initial} onChange={(e) => pickProvider(e.target.value as ProviderName)} className={fieldClass}>
          {providers.map((x) => (
            <option key={x.provider} value={x.provider}>
              {x.label} ({x.vendor}){x.hasKey ? " · " + t("key আছে") : ""}
            </option>
          ))}
        </select>
      </Field>

      <Field label={t("২. মডেল")} hint={t("না জানলে প্রথমটাই রাখুন।")}>
        <div className="space-y-2">
          <select value={choice} onChange={(e) => setChoice(e.target.value)} className={cn(fieldClass, "font-mono")}>
            {p.models.map((m) => (
              <option key={m} value={m}>
                {m}
                {m === p.defaultModel ? " (" + t("ডিফল্ট") + ")" : ""}
              </option>
            ))}
            <option value={CUSTOM}>{t("অন্য মডেল লিখব…")}</option>
          </select>
          {choice === CUSTOM && (
            <input value={custom} onChange={(e) => setCustom(e.target.value)} required maxLength={100} spellCheck={false} placeholder={p.defaultModel} aria-label={t("মডেলের নাম")} className={cn(fieldClass, "font-mono")} />
          )}
        </div>
      </Field>

      <Field
        label={t("৩. API key")}
        hint={p.hasKey ? t("সেভ করা key নিরাপত্তার জন্য আর দেখানো হয় না। নতুন key দিলে বদলাবে; ফাঁকা রাখলে আগেরটাই থাকবে।") : undefined}
      >
        <input
          key={name}
          name="apiKey"
          type="password"
          autoComplete="off"
          spellCheck={false}
          required={needsKey}
          placeholder={p.hasKey ? `••••••••••••${p.keyHint ?? ""}` : t("এখানে API key বসান")}
          className={cn(fieldClass, "font-mono")}
        />
        <a href={p.keyUrl} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline">
          {t("{name}-এর API key কোথায় পাবেন", { name: p.label })}
          <ExternalLink aria-hidden className="size-3" />
        </a>
      </Field>

      {!(p.active && p.hasKey) && (
        <label className="flex items-start gap-2.5 rounded-xl border border-border p-3 text-sm">
          <input key={name} type="checkbox" name="active" defaultChecked={!anyActive || !initial} className="mt-0.5 size-4 accent-[var(--brand)]" />
          <span>
            <span className="block font-semibold">{t("bot এই AI ব্যবহার করবে")}</span>
            <span className="block text-xs text-muted">{t("অন্য কোনোটা চালু থাকলে সেটা বন্ধ হবে।")}</span>
          </span>
        </label>
      )}

      {state.error && <Alert tone="danger">{t(state.error)}</Alert>}

      <div className="flex justify-end gap-2 border-t border-border pt-4">
        <button type="button" onClick={onDone} className={buttonClass("secondary", "md")}>
          {t("বাতিল করুন")}
        </button>
        <button type="submit" disabled={saving} className={buttonClass("primary", "md")}>
          {saving && <Loader2 aria-hidden className="size-4 animate-spin" />}
          {t("সংরক্ষণ")}
        </button>
      </div>
    </form>
  );
}
