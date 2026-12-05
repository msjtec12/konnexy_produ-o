"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertOctagon,
  Camera,
  CheckCircle2,
  CheckSquare,
  CloudOff,
  FileText,
  HelpCircle,
  KeyRound,
  Pause,
  Play,
  QrCode,
  RefreshCw,
  RotateCcw,
  Square,
  Tablet,
  UserCheck,
  Wifi,
  WifiOff,
} from "lucide-react";
import { Badge, PriorityBadge, StatusBadge } from "@/components/ui/primitives";
import { QrScannerModal } from "@/components/operacao/QrScannerModal";
import {
  createMutationId,
  enqueueOfflineMutation,
  flushOfflineMutations,
  listOfflineMutations,
  loadTasksSnapshot,
  removeOfflineMutation,
  saveTasksSnapshot,
  type OfflineMutation,
} from "@/lib/offline-queue";

interface OperationalTask {
  id: string;
  title: string;
  status: string;
  priority: string;
  plannedQuantity: number;
  completedQuantity: number;
  isPartial: boolean;
  isRework: boolean;
  dueDate: string | null;
  version: number;
  sector?: { id: string; name: string; code: string; color: string } | null;
  stageNode: {
    id: string;
    name: string;
    requiresConfirmation: boolean;
    isQualityGate: boolean;
  };
  checklistItems: Array<{
    id: string;
    label: string;
    required: boolean;
    completed: boolean;
  }>;
  productionOrder: {
    id: string;
    code: string;
    qrCodePayload: string;
    status: string;
    priority: string;
    promisedDeliveryDate: string;
    commercialOrder: {
      orderNumber: string;
      title: string;
      description: string | null;
      productsJson: string;
    };
    attachments: Array<{
      id: string;
      kind: string;
      title: string;
      fileUrl: string;
      mimeType: string;
    }>;
  };
}

interface AuthMe {
  user: {
    userId: string;
    name: string;
    role: string;
    sectorId: string | null;
    autoLogoutAt?: number | null;
  } | null;
  terminal: {
    terminalId: string;
    name: string;
    code: string;
    autoLogoutMinutes: number;
  } | null;
}

export default function OperacaoPage() {
  const [auth, setAuth] = useState<AuthMe>({ user: null, terminal: null });
  const [loading, setLoading] = useState(true);
  const [tasks, setTasks] = useState<OperationalTask[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [scope, setScope] = useState<"mine" | "sector" | "all">("mine");
  const [priorityFilter, setPriorityFilter] = useState<string>("ALL");
  const [dueFilter, setDueFilter] = useState<string>("all");
  const [qrInput, setQrInput] = useState("");
  const [qrSearch, setQrSearch] = useState("");
  const [isOnline, setIsOnline] = useState(true);
  const [pendingQueue, setPendingQueue] = useState<OfflineMutation[]>([]);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [autoLogoutSeconds, setAutoLogoutSeconds] = useState<number | null>(
    null
  );

  // Terminal + PIN Auth (sem credenciais hardcoded em produção comercial)
  const isDemoMode = process.env.NEXT_PUBLIC_DEMO_MODE === "true";
  const [terminalCode, setTerminalCode] = useState(
    isDemoMode ? "TERM-FABRICA-01" : ""
  );
  const [terminalToken, setTerminalToken] = useState(
    isDemoMode ? "AURORA-TERM-KEY-01" : ""
  );
  const [pin, setPin] = useState("");
  const [emailLogin, setEmailLogin] = useState(
    isDemoMode ? "carlos@aurora.com.br" : ""
  );
  const [passwordLogin, setPasswordLogin] = useState(
    isDemoMode ? "Aurora@2026" : ""
  );
  const [authMode, setAuthMode] = useState<"pin" | "email">("pin");
  const [authError, setAuthError] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);

  // Modais/Ações de tarefa
  const [partialQty, setPartialQty] = useState<number>(1);
  const [showIssueForm, setShowIssueForm] = useState(false);
  const [issueTitle, setIssueTitle] = useState("");
  const [issueDesc, setIssueDesc] = useState("");
  const [issueBlocking, setIssueBlocking] = useState(true);
  const [confirmCompleteOpen, setConfirmCompleteOpen] = useState(false);

  const refreshQueue = useCallback(async () => {
    try {
      const items = await listOfflineMutations();
      setPendingQueue(items);
    } catch {
      // IndexedDB indisponível em SSR
    }
  }, []);

  const loadTasks = useCallback(async () => {
    const params = new URLSearchParams({ scope });
    if (priorityFilter !== "ALL") params.set("priority", priorityFilter);
    if (dueFilter !== "all") params.set("due", dueFilter);
    if (qrSearch.trim()) params.set("qr", qrSearch.trim());

    try {
      const res = await fetch(`/api/operacao/tasks?${params.toString()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const json = await res.json();
        setTasks(json.tasks || []);
        await saveTasksSnapshot(json.tasks || []).catch(() => {});
      }
    } catch {
      const snapshot = await loadTasksSnapshot<OperationalTask>().catch(
        () => null
      );
      if (snapshot) {
        setTasks(snapshot.tasks);
        setSyncMessage(
          `Modo offline ativo — exibindo snapshot local salvo em ${new Date(
            snapshot.savedAt
          ).toLocaleTimeString("pt-BR")}.`
        );
      }
    }
  }, [scope, priorityFilter, dueFilter, qrSearch]);

  const loadSession = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as AuthMe;
        setAuth(json);
        if (json.user) {
          await loadTasks();
        }
      }
    } finally {
      setLoading(false);
    }
  }, [loadTasks]);

  useEffect(() => {
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    const onOnline = async () => {
      setIsOnline(true);
      try {
        const res = await flushOfflineMutations();
        await refreshQueue();
        if (res.applied + res.conflicts + res.rejected > 0) {
          setSyncMessage(
            `Sincronização concluída: ${res.applied} aplicada(s), ${res.conflicts} conflito(s), ${res.rejected} rejeitada(s).`
          );
          loadTasks();
        }
      } catch {
        // Mantém fila para próxima tentativa
      }
    };
    const onOffline = () => setIsOnline(false);

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    loadSession();
    refreshQueue();

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [loadSession, loadTasks, refreshQueue]);

  useEffect(() => {
    if (auth.user) {
      loadTasks();
    }
  }, [auth.user, loadTasks]);

  // Encerramento automático de sessão em terminal compartilhado
  useEffect(() => {
    const expiresAt = auth.user?.autoLogoutAt;
    if (!expiresAt) {
      setAutoLogoutSeconds(null);
      return;
    }
    const timer = setInterval(async () => {
      const remaining = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
      setAutoLogoutSeconds(remaining);
      if (remaining === 0) {
        await fetch("/api/auth/logout", { method: "POST" });
        setAuth((prev) => ({ ...prev, user: null }));
        setTasks([]);
        setPin("");
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [auth.user?.autoLogoutAt]);

  async function handleAuthorizeTerminal(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    const res = await fetch("/api/auth/terminal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: terminalCode, token: terminalToken }),
    });
    const body = await res.json();
    if (!res.ok) {
      setAuthError(body.error || "Falha ao autorizar terminal.");
      return;
    }
    setAuth((prev) => ({ ...prev, terminal: body.terminal }));
  }

  async function handlePinLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    const res = await fetch("/api/auth/pin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin }),
    });
    const body = await res.json();
    if (!res.ok) {
      setAuthError(body.error || "PIN inválido.");
      return;
    }
    setPin("");
    await loadSession();
  }

  async function handleEmailLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: emailLogin, password: passwordLogin }),
    });
    const body = await res.json();
    if (!res.ok) {
      setAuthError(body.error || "Falha no login.");
      return;
    }
    await loadSession();
  }

  async function handleSwitchOperator() {
    await fetch("/api/auth/logout", { method: "POST" });
    setAuth((prev) => ({ ...prev, user: null }));
    setTasks([]);
    setSelectedTaskId(null);
    setQrInput("");
    setQrSearch("");
    setShowIssueForm(false);
    setConfirmCompleteOpen(false);
    setScannerOpen(false);
    setIssueTitle("");
    setIssueDesc("");
    setSyncMessage(null);
    setPin("");
  }

  async function executeOrQueueTaskAction(
    task: OperationalTask,
    action: "START" | "PAUSE" | "RESUME" | "PARTIAL" | "COMPLETE",
    extra?: { completedQuantity?: number; confirmed?: boolean }
  ) {
    const payload = {
      taskId: task.id,
      action,
      expectedVersion: task.version,
      ...extra,
    };

    // Operações que exigem validação online (ex.: COMPLETE com checklist/confirmação)
    // nunca são confirmadas localmente sem resposta do servidor
    const requiresOnlineValidation = action === "COMPLETE";

    if (!navigator.onLine) {
      await enqueueOfflineMutation({
        clientMutationId: createMutationId(),
        kind: "TASK_ACTION",
        payload,
        label: `${action} — ${task.productionOrder.code} (${task.title})`,
        requiresOnlineValidation,
      });
      await refreshQueue();
      setSyncMessage(
        requiresOnlineValidation
          ? "Sem conexão: conclusão registrada na fila como PENDENTE DE VALIDAÇÃO ONLINE (não confirmada até o servidor responder)."
          : "Sem conexão: operação salva com segurança no IndexedDB (pendente de sincronização)."
      );
      return;
    }

    try {
      const res = await fetch(`/api/operacao/tasks/${task.id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          expectedVersion: task.version,
          ...extra,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        setSyncMessage(`Atenção: ${body.error}`);
        return;
      }
      setConfirmCompleteOpen(false);
      setSyncMessage(
        action === "COMPLETE"
          ? `Etapa "${task.title}" concluída no servidor!`
          : `Status atualizado: ${action}.`
      );
      await loadTasks();
    } catch {
      await enqueueOfflineMutation({
        clientMutationId: createMutationId(),
        kind: "TASK_ACTION",
        payload,
        label: `${action} — ${task.productionOrder.code} (${task.title})`,
        requiresOnlineValidation,
      });
      await refreshQueue();
      setSyncMessage(
        "Falha de rede: ação enfileirada no IndexedDB para sincronização idempotente."
      );
    }
  }

  async function handleChecklistToggle(
    task: OperationalTask,
    checklistItemId: string,
    completed: boolean
  ) {
    if (!navigator.onLine) {
      await enqueueOfflineMutation({
        clientMutationId: createMutationId(),
        kind: "CHECKLIST_TOGGLE",
        payload: { checklistItemId, completed },
        label: `Checklist — ${task.title}`,
        requiresOnlineValidation: false,
      });
      await refreshQueue();
      setSyncMessage("Item de checklist salvo na fila offline.");
      return;
    }

    const res = await fetch(`/api/operacao/tasks/${task.id}/checklist`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ checklistItemId, completed }),
    });
    if (res.ok) loadTasks();
  }

  async function handlePhotoUpload(
    task: OperationalTask,
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || "");
      const res = await fetch(`/api/operacao/tasks/${task.id}/attachments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: `Evidência ${task.title} — ${file.name}`,
          fileUrl: dataUrl,
          mimeType: file.type || "image/jpeg",
          kind: "PHOTO_EVIDENCE",
        }),
      });
      if (res.ok) {
        setSyncMessage("Evidência fotográfica enviada com sucesso.");
        loadTasks();
      } else {
        const body = await res.json();
        setSyncMessage(`Erro no upload: ${body.error}`);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleReportIssue(
    task: OperationalTask,
    e: React.FormEvent
  ) {
    e.preventDefault();
    const payload = {
      productionOrderId: task.productionOrder.id,
      taskId: task.id,
      type: issueBlocking ? "BLOCKER" : "SUPPORT_REQUEST",
      severity: issueBlocking ? "HIGH" : "MEDIUM",
      title: issueTitle,
      description: issueDesc,
      isBlocking: issueBlocking,
    };

    if (!navigator.onLine) {
      await enqueueOfflineMutation({
        clientMutationId: createMutationId(),
        kind: "REPORT_ISSUE",
        payload,
        label: `Ocorrência — ${task.productionOrder.code}`,
        requiresOnlineValidation: true,
      });
      await refreshQueue();
      setShowIssueForm(false);
      setSyncMessage("Ocorrência salva na fila offline para envio ao reconectar.");
      return;
    }

    const res = await fetch("/api/operacao/issues", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      setShowIssueForm(false);
      setIssueTitle("");
      setIssueDesc("");
      setSyncMessage(
        issueBlocking
          ? "Bloqueio registrado! Supervisor notificado imediatamente."
          : "Solicitação de suporte enviada ao supervisor."
      );
      loadTasks();
    }
  }

  async function handleManualSync() {
    try {
      const res = await flushOfflineMutations();
      await refreshQueue();
      setSyncMessage(
        `Sincronização: ${res.applied} aplicada(s), ${res.conflicts} conflito(s), ${res.rejected} rejeitada(s).`
      );
      loadTasks();
    } catch (err) {
      setSyncMessage(
        err instanceof Error ? err.message : "Erro ao sincronizar."
      );
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-base font-bold text-white">
        Iniciando modo operacional...
      </div>
    );
  }

  // Tela de Identificação (PIN em terminal autorizado OU login individual)
  if (!auth.user) {
    return (
      <div className="min-h-screen bg-slate-950 p-4 text-white">
        <div className="mx-auto max-w-md space-y-5 pt-6">
          <div className="text-center">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500 text-slate-950">
              <KeyRound className="h-7 w-7" />
            </div>
            <h1 className="text-2xl font-extrabold">Modo Operacional</h1>
            <p className="mt-1 text-sm text-slate-400">
              Alto contraste • Botões grandes • Suporte offline PWA
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-900 p-1.5">
            <button
              onClick={() => setAuthMode("pin")}
              className={`rounded-xl py-3 text-sm font-bold ${
                authMode === "pin"
                  ? "bg-amber-500 text-slate-950"
                  : "text-slate-300"
              }`}
            >
              PIN (Terminal)
            </button>
            <button
              onClick={() => setAuthMode("email")}
              className={`rounded-xl py-3 text-sm font-bold ${
                authMode === "email"
                  ? "bg-amber-500 text-slate-950"
                  : "text-slate-300"
              }`}
            >
              Login Individual
            </button>
          </div>

          {authError && (
            <div className="rounded-xl border border-rose-500/50 bg-rose-950 px-4 py-3 text-sm font-semibold text-rose-200">
              {authError}
            </div>
          )}

          {authMode === "pin" ? (
            !auth.terminal ? (
              <form
                onSubmit={handleAuthorizeTerminal}
                className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-5"
              >
                <div className="flex items-center gap-2 text-sm font-bold text-amber-400">
                  <Tablet className="h-5 w-5" /> 1. Autorizar este Terminal
                </div>
                <input
                  value={terminalCode}
                  onChange={(e) => setTerminalCode(e.target.value)}
                  placeholder="Código do Terminal"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3.5 text-base font-mono uppercase text-white"
                />
                <input
                  value={terminalToken}
                  onChange={(e) => setTerminalToken(e.target.value)}
                  placeholder="Token de Autorização"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3.5 text-base font-mono text-white"
                />
                <button
                  type="submit"
                  className="w-full rounded-xl bg-amber-500 py-4 text-base font-extrabold text-slate-950 hover:bg-amber-400"
                >
                  Autorizar Terminal
                </button>
                {isDemoMode && (
                  <p className="text-xs text-slate-400">
                    Modo demo: TERM-FABRICA-01 / AURORA-TERM-KEY-01
                  </p>
                )}
              </form>
            ) : (
              <form
                onSubmit={handlePinLogin}
                className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-5"
              >
                <div className="flex items-center justify-between text-xs text-emerald-400">
                  <span className="font-bold">
                    ✓ Terminal: {auth.terminal.name}
                  </span>
                  <span>Auto-logout: {auth.terminal.autoLogoutMinutes}m</span>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase text-slate-400">
                    Digite seu PIN de Operador
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    placeholder="••••"
                    className="w-full rounded-xl border-2 border-amber-500 bg-slate-950 px-4 py-4 text-center text-3xl font-extrabold tracking-[0.5em] text-white"
                  />
                </div>
                {/* Teclado numérico grande para tablets/toque */}
                <div className="grid grid-cols-3 gap-2">
                  {["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "⌫"].map(
                    (key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          if (key === "C") setPin("");
                          else if (key === "⌫") setPin((p) => p.slice(0, -1));
                          else if (pin.length < 8) setPin((p) => p + key);
                        }}
                        className="rounded-xl bg-slate-800 py-4 text-xl font-extrabold text-white active:bg-amber-500 active:text-slate-950"
                      >
                        {key}
                      </button>
                    )
                  )}
                </div>
                <button
                  type="submit"
                  className="w-full rounded-xl bg-emerald-500 py-4 text-lg font-extrabold text-slate-950 hover:bg-emerald-400"
                >
                  ENTRAR NO TURNO
                </button>
                {isDemoMode && (
                  <p className="text-center text-xs text-slate-400">
                    Modo demo: PIN 1234 ou 5678
                  </p>
                )}
              </form>
            )
          ) : (
            <form
              onSubmit={handleEmailLogin}
              className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-5"
            >
              <input
                type="email"
                value={emailLogin}
                onChange={(e) => setEmailLogin(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3.5 text-base text-white"
              />
              <input
                type="password"
                value={passwordLogin}
                onChange={(e) => setPasswordLogin(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3.5 text-base text-white"
              />
              <button
                type="submit"
                className="w-full rounded-xl bg-amber-500 py-4 text-base font-extrabold text-slate-950"
              >
                Entrar com E-mail
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const selectedTask = tasks.find((t) => t.id === selectedTaskId) ?? null;

  return (
    <div className="min-h-screen bg-slate-950 pb-10 text-white">
      {/* Barra superior alto contraste com troca rápida de operador e status offline */}
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-900 px-4 py-3">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500 font-extrabold text-slate-950">
              <UserCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-extrabold leading-tight">
                {auth.user.name}
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    isOnline ? "text-emerald-400" : "text-amber-400"
                  }`}
                >
                  {isOnline ? (
                    <>
                      <Wifi className="h-3.5 w-3.5" /> Online
                    </>
                  ) : (
                    <>
                      <WifiOff className="h-3.5 w-3.5" /> Offline
                    </>
                  )}
                </span>
                {autoLogoutSeconds !== null && (
                  <span>
                    • Sessão: {Math.floor(autoLogoutSeconds / 60)}:
                    {String(autoLogoutSeconds % 60).padStart(2, "0")}
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            onClick={handleSwitchOperator}
            className="rounded-xl bg-slate-800 px-3.5 py-2.5 text-xs font-extrabold text-amber-400 hover:bg-slate-700"
          >
            Trocar Operador
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-4 px-4 pt-4">
        {/* Banner de fila offline / sincronização pendente / conflitos */}
        {pendingQueue.length > 0 && (
          <div className="rounded-2xl border-2 border-amber-500 bg-amber-950/80 p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-extrabold text-amber-300">
                <CloudOff className="h-5 w-5" />
                Sincronização pendente ({pendingQueue.length})
              </div>
              <button
                onClick={handleManualSync}
                disabled={!isOnline}
                className="inline-flex items-center gap-1 rounded-xl bg-amber-500 px-3 py-2 text-xs font-extrabold text-slate-950 disabled:opacity-50"
              >
                <RefreshCw className="h-4 w-4" /> Sincronizar agora
              </button>
            </div>
            <div className="space-y-1.5 text-xs">
              {pendingQueue.map((item) => (
                <div
                  key={item.clientMutationId}
                  className="flex items-center justify-between gap-2 rounded-xl bg-slate-900/90 px-3 py-2"
                >
                  <div>
                    <div className="font-bold text-white">{item.label}</div>
                    <div className="text-slate-400">
                      Status: {item.status}
                      {item.errorMessage ? ` — ${item.errorMessage}` : ""}
                    </div>
                  </div>
                  {(item.status === "CONFLICT" || item.status === "REJECTED") && (
                    <div className="flex gap-1.5">
                      <button
                        onClick={async () => {
                          await removeOfflineMutation(item.clientMutationId);
                          await refreshQueue();
                          await loadTasks();
                          setSyncMessage("Estado atualizado a partir do servidor.");
                        }}
                        className="rounded-lg bg-sky-500 px-2.5 py-1 text-[11px] font-bold text-slate-950"
                      >
                        Usar Servidor
                      </button>
                      <button
                        onClick={async () => {
                          await removeOfflineMutation(item.clientMutationId);
                          refreshQueue();
                        }}
                        className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white"
                      >
                        Descartar
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {syncMessage && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-500/40 bg-sky-950 px-4 py-3 text-xs font-semibold text-sky-200">
            <span>{syncMessage}</span>
            <button onClick={() => setSyncMessage(null)} className="underline">
              OK
            </button>
          </div>
        )}

        {/* Leitura / Busca por QR Code da Ordem (Câmera + Leitor USB/Bluetooth + Digitação) */}
        <form className="flex flex-wrap gap-2" onSubmit={(event) => {
          event.preventDefault();
          setSelectedTaskId(null);
          const next = qrInput.trim();
          if (next === qrSearch) void loadTasks();
          else setQrSearch(next);
        }}>
          <div className="relative min-w-[180px] flex-1">
            <QrCode className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-amber-400" />
            <input
              value={qrInput}
              aria-label="Código da ordem de produção"
              onChange={(e) => setQrInput(e.target.value)}
              placeholder="Ler QR Code ou código (ex: OP-2026-0001)"
              className="w-full rounded-2xl border border-slate-700 bg-slate-900 py-3.5 pl-11 pr-4 text-sm font-semibold text-white placeholder:text-slate-500"
            />
          </div>
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-2xl bg-amber-500 px-4 text-xs font-extrabold text-slate-950 hover:bg-amber-400"
            aria-label="Abrir scanner QR Code por câmera"
          >
            <Camera className="h-4 w-4" /> Câmera
          </button>
          <button
            type="submit"
            className="rounded-2xl bg-slate-800 px-4 py-3 text-xs font-bold text-white hover:bg-slate-700"
          >
            Buscar
          </button>
          {qrSearch && <button type="button" onClick={() => { setQrInput(""); setQrSearch(""); setSelectedTaskId(null); }} className="w-full rounded-xl border border-slate-700 py-2 text-sm text-slate-300">Limpar busca por ordem</button>}
        </form>

        {scannerOpen && (
          <QrScannerModal
            onDetected={(val) => {
              setQrInput(val);
              setQrSearch(val.trim());
              setSelectedTaskId(null);
              setScannerOpen(false);
              setSyncMessage("Código recebido. Consultando as tarefas da ordem.");
            }}
            onClose={() => setScannerOpen(false)}
          />
        )}

        {/* Filtros grandes (Minhas / Setor / Prioridade / Prazo) */}
        <div className="grid grid-cols-3 gap-2">
          {[
            { id: "mine", label: "Minhas Tarefas" },
            { id: "sector", label: "Meu Setor" },
            { id: "all", label: "Fábrica" },
          ].map((s) => (
            <button
              key={s.id}
              onClick={() => setScope(s.id as "mine" | "sector" | "all")}
              className={`rounded-xl py-3 text-xs font-extrabold ${
                scope === s.id
                  ? "bg-amber-500 text-slate-950"
                  : "bg-slate-900 text-slate-300 border border-slate-800"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1 text-xs">
          {["ALL", "URGENT", "HIGH", "NORMAL"].map((p) => (
            <button
              key={p}
              onClick={() => setPriorityFilter(p)}
              className={`shrink-0 rounded-full px-3.5 py-2 font-bold ${
                priorityFilter === p
                  ? "bg-sky-500 text-slate-950"
                  : "bg-slate-900 text-slate-300 border border-slate-800"
              }`}
            >
              {{ ALL: "Todas prioridades", URGENT: "Urgente", HIGH: "Alta", NORMAL: "Normal" }[p] ?? p}
            </button>
          ))}
          {["all", "today", "late"].map((d) => (
            <button
              key={d}
              onClick={() => setDueFilter(d)}
              className={`shrink-0 rounded-full px-3.5 py-2 font-bold ${
                dueFilter === d
                  ? "bg-rose-500 text-white"
                  : "bg-slate-900 text-slate-300 border border-slate-800"
              }`}
            >
              {d === "all"
                ? "Todos Prazos"
                : d === "today"
                ? "Vence Hoje"
                : "Atrasadas"}
            </button>
          ))}
        </div>

        {/* Lista de Tarefas ou Detalhe de Execução (<= 3 toques) */}
        {selectedTask ? (
          <div className="space-y-4 rounded-3xl border border-slate-800 bg-slate-900 p-5">
            <button
              onClick={() => {
                setSelectedTaskId(null);
                setShowIssueForm(false);
                setConfirmCompleteOpen(false);
              }}
              className="text-xs font-bold text-amber-400 underline"
            >
              ← Voltar para lista de tarefas
            </button>

            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="font-mono text-sm font-bold text-amber-400">
                  {selectedTask.productionOrder.code}
                </div>
                <h2 className="text-xl font-extrabold text-white">
                  {selectedTask.title}
                </h2>
                <p className="text-sm text-slate-300">
                  {selectedTask.productionOrder.commercialOrder.title}
                </p>
              </div>
              <div className="flex flex-col items-end gap-1">
                <StatusBadge status={selectedTask.status} />
                <PriorityBadge priority={selectedTask.priority} />
              </div>
            </div>

            {/* Botões GIGANTES de ação principal (máximo 2 toques!) */}
            <div className="grid grid-cols-2 gap-3">
              {(selectedTask.status === "READY" ||
                selectedTask.status === "PAUSED") && (
                <button
                  onClick={() =>
                    executeOrQueueTaskAction(
                      selectedTask,
                      selectedTask.status === "PAUSED" ? "RESUME" : "START"
                    )
                  }
                  className="col-span-2 flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-5 text-lg font-extrabold text-slate-950 active:scale-[0.99]"
                >
                  <Play className="h-6 w-6 fill-current" />
                  {selectedTask.status === "PAUSED"
                    ? "RETOMAR TAREFA"
                    : "INICIAR TAREFA"}
                </button>
              )}

              {selectedTask.status === "IN_PROGRESS" && (
                <>
                  <button
                    onClick={() =>
                      executeOrQueueTaskAction(selectedTask, "PAUSE")
                    }
                    className="flex items-center justify-center gap-2 rounded-2xl bg-amber-500 py-5 text-base font-extrabold text-slate-950"
                  >
                    <Pause className="h-5 w-5" /> PAUSAR
                  </button>
                  <button
                    onClick={() => {
                      if (selectedTask.stageNode.requiresConfirmation) {
                        setConfirmCompleteOpen(true);
                      } else {
                        executeOrQueueTaskAction(selectedTask, "COMPLETE", {
                          completedQuantity: selectedTask.plannedQuantity,
                          confirmed: true,
                        });
                      }
                    }}
                    className="flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-5 text-base font-extrabold text-slate-950"
                  >
                    <CheckCircle2 className="h-5 w-5" /> CONCLUIR
                  </button>
                </>
              )}
            </div>

            {confirmCompleteOpen && (
              <div className="rounded-2xl border-2 border-emerald-400 bg-emerald-950 p-4 space-y-3">
                <div className="text-sm font-extrabold text-emerald-200">
                  Confirmação Obrigatória de Movimentação
                </div>
                <p className="text-xs text-emerald-100">
                  Confirma a conclusão de &ldquo;{selectedTask.title}&rdquo; (
                  {selectedTask.plannedQuantity} un) e liberação da próxima
                  etapa?
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setConfirmCompleteOpen(false)}
                    className="rounded-xl bg-slate-800 py-3 text-xs font-bold text-white"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={() =>
                      executeOrQueueTaskAction(selectedTask, "COMPLETE", {
                        completedQuantity: selectedTask.plannedQuantity,
                        confirmed: true,
                      })
                    }
                    className="rounded-xl bg-emerald-500 py-3 text-xs font-extrabold text-slate-950"
                  >
                    SIM, CONFIRMAR
                  </button>
                </div>
              </div>
            )}

            {/* Quantidades Previstas x Realizadas + Conclusão Parcial */}
            <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-slate-300">
                <span>PRODUÇÃO REALIZADA / PREVISTA</span>
                <span className="text-base text-amber-400">
                  {selectedTask.completedQuantity} /{" "}
                  {selectedTask.plannedQuantity} un
                </span>
              </div>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={1}
                  max={selectedTask.plannedQuantity}
                  value={partialQty}
                  onChange={(e) => setPartialQty(Number(e.target.value))}
                  className="w-24 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-center text-base font-bold text-white"
                />
                <button
                  onClick={() =>
                    executeOrQueueTaskAction(selectedTask, "PARTIAL", {
                      completedQuantity: partialQty,
                    })
                  }
                  className="flex-1 rounded-xl bg-sky-500 py-2.5 text-xs font-extrabold text-slate-950"
                >
                  Registrar Conclusão Parcial
                </button>
              </div>
            </div>

            {/* Checklist Obrigatório */}
            <div className="space-y-2">
              <div className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
                Checklist Obrigatório da Etapa
              </div>
              {selectedTask.checklistItems.map((item) => (
                <button
                  key={item.id}
                  onClick={() =>
                    handleChecklistToggle(selectedTask, item.id, !item.completed)
                  }
                  className={`flex w-full items-center gap-3 rounded-2xl border p-4 text-left text-sm font-bold ${
                    item.completed
                      ? "border-emerald-600 bg-emerald-950/60 text-emerald-200"
                      : "border-slate-700 bg-slate-950 text-white"
                  }`}
                >
                  {item.completed ? (
                    <CheckSquare className="h-6 w-6 shrink-0 text-emerald-400" />
                  ) : (
                    <Square className="h-6 w-6 shrink-0 text-slate-400" />
                  )}
                  <span>{item.label}</span>
                  {item.required && (
                    <Badge tone="warning" className="ml-auto">
                      Obrigatório
                    </Badge>
                  )}
                </button>
              ))}
            </div>

            {/* Documentos/Projetos + Upload Foto + Ocorrência/Suporte */}
            <div className="grid grid-cols-2 gap-2">
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-slate-700 bg-slate-800 py-4 text-xs font-extrabold text-white hover:bg-slate-700">
                <Camera className="h-5 w-5 text-sky-400" />
                Foto Evidência
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => handlePhotoUpload(selectedTask, e)}
                  className="hidden"
                />
              </label>

              <button
                onClick={() => {
                  setIssueBlocking(true);
                  setShowIssueForm(true);
                }}
                className="flex items-center justify-center gap-2 rounded-2xl border border-rose-500/50 bg-rose-950 py-4 text-xs font-extrabold text-rose-200"
              >
                <AlertOctagon className="h-5 w-5 text-rose-400" />
                Registrar Bloqueio
              </button>

              <button
                onClick={() => {
                  setIssueBlocking(false);
                  setShowIssueForm(true);
                }}
                className="col-span-2 flex items-center justify-center gap-2 rounded-2xl border border-amber-500/40 bg-slate-800 py-3.5 text-xs font-extrabold text-amber-300"
              >
                <HelpCircle className="h-5 w-5" /> Solicitar Suporte ao
                Supervisor
              </button>
            </div>

            {showIssueForm && (
              <form
                onSubmit={(e) => handleReportIssue(selectedTask, e)}
                className="space-y-3 rounded-2xl border border-rose-500/40 bg-slate-950 p-4"
              >
                <div className="text-sm font-extrabold text-rose-300">
                  {issueBlocking
                    ? "Registrar Ocorrência Bloqueante"
                    : "Solicitar Suporte ao Supervisor"}
                </div>
                <input
                  required
                  value={issueTitle}
                  onChange={(e) => setIssueTitle(e.target.value)}
                  placeholder="Resumo rápido do problema"
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-3 text-sm text-white"
                />
                <textarea
                  required
                  rows={3}
                  value={issueDesc}
                  onChange={(e) => setIssueDesc(e.target.value)}
                  placeholder="Detalhes para o supervisor atuar..."
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-3 text-sm text-white"
                />
                <button
                  type="submit"
                  className="w-full rounded-xl bg-rose-600 py-3.5 text-sm font-extrabold text-white"
                >
                  Enviar ao Supervisor
                </button>
              </form>
            )}

            {/* Projetos e Documentos da Ordem */}
            <div className="space-y-2">
              <div className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
                Projetos e Documentos ({selectedTask.productionOrder.attachments.length})
              </div>
              {selectedTask.productionOrder.attachments.map((att) => (
                <a
                  key={att.id}
                  href={att.fileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs font-semibold text-sky-300"
                >
                  <FileText className="h-4 w-4" />
                  <span>{att.title}</span>
                </a>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {tasks.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center text-sm text-slate-400">
                Nenhuma tarefa liberada neste filtro.
                <button
                  onClick={() => setScope("all")}
                  className="mt-3 block mx-auto rounded-xl bg-slate-800 px-4 py-2 text-xs font-bold text-amber-400"
                >
                  <RotateCcw className="mr-1 inline h-3.5 w-3.5" /> Ver todas da
                  fábrica
                </button>
              </div>
            ) : (
              tasks.map((task) => (
                <div
                  key={task.id}
                  className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3"
                >
                  <div
                    onClick={() => {
                      setSelectedTaskId(task.id);
                      setPartialQty(
                        Math.max(1, task.completedQuantity || 1)
                      );
                    }}
                    className="cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-extrabold text-amber-400">
                        {task.productionOrder.code}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <PriorityBadge priority={task.priority} />
                        <StatusBadge status={task.status} />
                      </div>
                    </div>
                    <div className="mt-1 text-lg font-extrabold text-white">
                      {task.title}
                    </div>
                    <div className="text-xs text-slate-300">
                      {task.productionOrder.commercialOrder.title} •{" "}
                      {task.completedQuantity}/{task.plannedQuantity} un
                    </div>
                  </div>

                  {/* Ação direta em 1 toque direto no card */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => {
                        setSelectedTaskId(task.id);
                        setPartialQty(Math.max(1, task.completedQuantity || 1));
                      }}
                      className="rounded-xl bg-slate-800 py-3 text-xs font-extrabold text-white"
                    >
                      Abrir Detalhes / Checklist
                    </button>
                    {task.status === "READY" || task.status === "PAUSED" ? (
                      <button
                        onClick={() =>
                          executeOrQueueTaskAction(
                            task,
                            task.status === "PAUSED" ? "RESUME" : "START"
                          )
                        }
                        className="rounded-xl bg-emerald-500 py-3 text-xs font-extrabold text-slate-950"
                      >
                        {task.status === "PAUSED" ? "▶ RETOMAR" : "▶ INICIAR"}
                      </button>
                    ) : task.status === "IN_PROGRESS" ? (
                      <button
                        onClick={() => executeOrQueueTaskAction(task, "PAUSE")}
                        className="rounded-xl bg-amber-500 py-3 text-xs font-extrabold text-slate-950"
                      >
                        ❚❚ PAUSAR
                      </button>
                    ) : (
                      <div className="flex items-center justify-center rounded-xl bg-slate-800/50 py-3 text-xs font-bold text-slate-400">
                        {task.status}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </main>
    </div>
  );
}
