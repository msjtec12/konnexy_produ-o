"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Building2,
  GitBranch,
  LogOut,
  Palette,
  Plus,
  ShoppingBag,
  Tablet,
  Users,
  Radio,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { LoginGate } from "@/components/auth/LoginGate";
import { Badge, Card, StatusBadge } from "@/components/ui/primitives";
import {
  WorkflowFlowEditor,
  type WorkflowDto,
} from "@/components/admin/WorkflowFlowEditor";

interface AdminOverview {
  tenant: {
    id: string;
    name: string;
    slug: string;
    plan: string;
    logoUrl: string | null;
    primaryColor: string;
    accentColor: string;
  };
  customers: Array<{
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    verificationCode: string;
    consentWhatsapp: boolean;
    consentEmail: boolean;
    consentWebPush: boolean;
  }>;
  sectors: Array<{
    id: string;
    name: string;
    code: string;
    dailyCapacityHours: number;
    dailyCapacityUnits: number;
    color: string;
  }>;
  users: Array<{
    id: string;
    name: string;
    email: string;
    role: string;
    sectorId: string | null;
    hasPin: boolean;
  }>;
  terminals: Array<{
    id: string;
    name: string;
    code: string;
    autoLogoutMinutes: number;
    active: boolean;
    sector?: { name: string } | null;
  }>;
  commercialOrders: Array<{
    id: string;
    orderNumber: string;
    title: string;
    status: string;
    promisedDeliveryDate: string;
    totalValueCents: number;
    internalCostCents: number;
    customer: { name: string };
    productionOrder?: {
      id: string;
      code: string;
      status: string;
      currentPublicStage?: { name: string } | null;
    } | null;
  }>;
  workflows: WorkflowDto[];
  notifications: Array<{
    id: string;
    channel: string;
    title: string;
    status: string;
    providerDetails: string | null;
    createdAt: string;
  }>;
  integrations: {
    inngest: boolean;
    whatsapp: boolean;
    email: boolean;
    webPush: boolean;
    activepieces: boolean;
  };
}

type AdminTab = "orders" | "workflows" | "customers" | "terminals" | "branding";

export default function AdminPage() {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<AdminTab>("orders");
  const [toast, setToast] = useState<string | null>(null);

  // Form Pedido Comercial
  const [orderCustomerId, setOrderCustomerId] = useState("");
  const [orderNumber, setOrderNumber] = useState("");
  const [orderTitle, setOrderTitle] = useState("");
  const [productName, setProductName] = useState("");
  const [productQty, setProductQty] = useState(1);
  const [totalReais, setTotalReais] = useState(12500);
  const [costReais, setCostReais] = useState(6400);
  const [promisedDate, setPromisedDate] = useState(
    new Date(Date.now() + 10 * 86400 * 1000).toISOString().slice(0, 10)
  );

  // Form Cliente
  const [custName, setCustName] = useState("");
  const [custEmail, setCustEmail] = useState("");
  const [custPhone, setCustPhone] = useState("");
  const [custCode, setCustCode] = useState("1234");
  const [custConsentWa, setCustConsentWa] = useState(true);
  const [custConsentEmail, setCustConsentEmail] = useState(true);

  // Form Terminal
  const [termName, setTermName] = useState("");
  const [termCode, setTermCode] = useState("");
  const [termLogoutMin, setTermLogoutMin] = useState(15);
  const [createdTermSecret, setCreatedTermSecret] = useState<string | null>(null);

  // Branding
  const [brandName, setBrandName] = useState("");
  const [brandLogo, setBrandLogo] = useState("");
  const [brandPrimary, setBrandPrimary] = useState("#0f172a");
  const [brandAccent, setBrandAccent] = useState("#0284c7");
  const [rotatedTvToken, setRotatedTvToken] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/overview", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        setAuthRequired(true);
        setData(null);
      } else if (res.ok) {
        const json = (await res.json()) as AdminOverview;
        setAuthRequired(false);
        setData(json);
        if (!orderCustomerId && json.customers[0]) {
          setOrderCustomerId(json.customers[0].id);
        }
        setBrandName(json.tenant.name);
        setBrandLogo(json.tenant.logoUrl || "");
        setBrandPrimary(json.tenant.primaryColor);
        setBrandAccent(json.tenant.accentColor);
      }
    } finally {
      setLoading(false);
    }
  }, [orderCustomerId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setAuthRequired(true);
    setData(null);
  }

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customerId: orderCustomerId,
        orderNumber:
          orderNumber.trim() || `PED-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`,
        title: orderTitle,
        products: [
          { name: productName || orderTitle, quantity: Number(productQty), unit: "un" },
        ],
        totalValueCents: Math.round(Number(totalReais) * 100),
        internalCostCents: Math.round(Number(costReais) * 100),
        promisedDeliveryDate: new Date(`${promisedDate}T18:00:00`).toISOString(),
      }),
    });
    const body = await res.json();
    if (!res.ok) {
      setToast(`Erro: ${body.error}`);
      return;
    }
    setToast(`Pedido ${body.order.orderNumber} criado e enviado para a fila do supervisor.`);
    setOrderNumber("");
    setOrderTitle("");
    setProductName("");
    loadData();
  }

  async function handleCreateCustomer(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/customers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: custName,
        email: custEmail,
        phone: custPhone,
        verificationCode: custCode,
        consentWhatsapp: custConsentWa,
        consentEmail: custConsentEmail,
      }),
    });
    const body = await res.json();
    if (!res.ok) {
      setToast(`Erro: ${body.error}`);
      return;
    }
    setToast(`Cliente ${body.customer.name} cadastrado.`);
    setCustName("");
    setCustEmail("");
    setCustPhone("");
    loadData();
  }

  async function handleCreateTerminal(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/terminals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: termName,
        code: termCode,
        autoLogoutMinutes: Number(termLogoutMin),
      }),
    });
    const body = await res.json();
    if (!res.ok) {
      setToast(`Erro: ${body.error}`);
      return;
    }
    setCreatedTermSecret(
      `Terminal ${body.terminal.code} criado! Token único (salve agora): ${body.rawToken}`
    );
    setTermName("");
    setTermCode("");
    loadData();
  }

  async function handleSaveBranding(rotateTv = false) {
    const res = await fetch("/api/admin/branding", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: brandName,
        logoUrl: brandLogo,
        primaryColor: brandPrimary,
        accentColor: brandAccent,
        rotateTvToken: rotateTv,
      }),
    });
    const body = await res.json();
    if (res.ok) {
      setToast("Identidade white-label atualizada.");
      if (body.newTvToken) setRotatedTvToken(body.newTvToken);
      loadData();
    }
  }

  if (authRequired) {
    const isDemo = process.env.NEXT_PUBLIC_DEMO_MODE === "true";
    return (
      <LoginGate
        title="Administração da Empresa"
        subtitle="Acesso exclusivo para gestores e equipe comercial (/admin)"
        defaultEmail={isDemo ? "admin@aurora.com.br" : ""}
        defaultPassword={isDemo ? "Aurora@2026" : ""}
        onSuccess={loadData}
        extraHint={
          isDemo
            ? "Modo demonstração ativo: admin@aurora.com.br ou comercial@aurora.com.br"
            : undefined
        }
      />
    );
  }

  if (loading || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        Carregando ambiente administrativo...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-3.5">
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-xl text-white"
              style={{ backgroundColor: data.tenant.primaryColor }}
            >
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold text-slate-900">
                  {data.tenant.name}
                </h1>
                <Badge tone="info">ADMIN • {data.tenant.plan}</Badge>
              </div>
              <p className="text-xs text-slate-500">
                Gestão comercial, fluxos React Flow, terminais e white-label
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs font-semibold">
            <Link
              href="/supervisor"
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-slate-700 hover:bg-slate-50"
            >
              Ir p/ /supervisor
            </Link>
            <Link
              href="/operacao"
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-slate-700 hover:bg-slate-50"
            >
              /operacao
            </Link>
            <Link
              href="/tv"
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-slate-700 hover:bg-slate-50"
            >
              /tv
            </Link>
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-1.5 text-slate-700 hover:bg-slate-200"
            >
              <LogOut className="h-3.5 w-3.5" /> Sair
            </button>
          </div>
        </div>

        <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-6 pb-2">
          {[
            { id: "orders", label: "Pedidos Comerciais", icon: ShoppingBag },
            { id: "workflows", label: "Fluxo Visual (React Flow)", icon: GitBranch },
            { id: "customers", label: "Clientes & Consentimento", icon: Users },
            { id: "terminals", label: "Terminais & Equipe", icon: Tablet },
            { id: "branding", label: "White-Label & Integrações", icon: Palette },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id as AdminTab)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  tab === item.id
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-6 py-6">
        {toast && (
          <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
            <span>{toast}</span>
            <button
              onClick={() => setToast(null)}
              className="text-xs underline"
            >
              Fechar
            </button>
          </div>
        )}

        {tab === "orders" && (
          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="p-5">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
                <Plus className="h-4 w-4 text-sky-600" /> Registrar Pedido Comercial
              </h2>
              <form onSubmit={handleCreateOrder} className="space-y-3 text-xs">
                <div>
                  <label className="font-semibold text-slate-600">Cliente</label>
                  <select
                    required
                    value={orderCustomerId}
                    onChange={(e) => setOrderCustomerId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                  >
                    {data.customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="font-semibold text-slate-600">Nº Pedido</label>
                    <input
                      value={orderNumber}
                      onChange={(e) => setOrderNumber(e.target.value)}
                      placeholder="PED-2026-0102"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-slate-600">
                      Prazo Prometido
                    </label>
                    <input
                      type="date"
                      required
                      value={promisedDate}
                      onChange={(e) => setPromisedDate(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </div>
                </div>
                <div>
                  <label className="font-semibold text-slate-600">
                    Título do Pedido
                  </label>
                  <input
                    required
                    value={orderTitle}
                    onChange={(e) => setOrderTitle(e.target.value)}
                    placeholder="Ex: Closet Master Residência Vila Nova"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <label className="font-semibold text-slate-600">
                      Produto principal
                    </label>
                    <input
                      required
                      value={productName}
                      onChange={(e) => setProductName(e.target.value)}
                      placeholder="Módulos MDF Carvalho"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-slate-600">Qtd</label>
                    <input
                      type="number"
                      min={1}
                      value={productQty}
                      onChange={(e) => setProductQty(Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-amber-50 p-2.5">
                  <div>
                    <label className="font-semibold text-amber-900">
                      Valor Venda (R$)
                    </label>
                    <input
                      type="number"
                      value={totalReais}
                      onChange={(e) => setTotalReais(Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-amber-200 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-amber-900">
                      Custo Interno (R$)
                    </label>
                    <input
                      type="number"
                      value={costReais}
                      onChange={(e) => setCostReais(Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-amber-200 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <p className="col-span-2 text-[11px] text-amber-800">
                    Restrito ao /admin — nunca exibido no /operacao ou portal do
                    cliente.
                  </p>
                </div>
                <button
                  type="submit"
                  className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Salvar Pedido Comercial
                </button>
              </form>
            </Card>

            <Card className="p-5 lg:col-span-2">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">
                  Pedidos Comerciais ({data.commercialOrders.length})
                </h2>
                <Link
                  href="/supervisor"
                  className="text-xs font-semibold text-sky-600 hover:underline"
                >
                  Abrir ordens no /supervisor →
                </Link>
              </div>
              <div className="space-y-3">
                {data.commercialOrders.map((order) => (
                  <div
                    key={order.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-500">
                          {order.orderNumber}
                        </span>
                        <StatusBadge status={order.status} />
                        {order.productionOrder && (
                          <Badge tone="purple">
                            {order.productionOrder.code} •{" "}
                            {order.productionOrder.currentPublicStage?.name ||
                              order.productionOrder.status}
                          </Badge>
                        )}
                      </div>
                      <div className="mt-1 text-sm font-semibold text-slate-900">
                        {order.title}
                      </div>
                      <div className="text-xs text-slate-500">
                        Cliente: {order.customer.name} • Prazo prometido:{" "}
                        {new Date(order.promisedDeliveryDate).toLocaleDateString(
                          "pt-BR"
                        )}
                      </div>
                    </div>
                    <div className="text-right text-xs">
                      <div className="font-bold text-slate-900">
                        Venda: R${" "}
                        {(order.totalValueCents / 100).toLocaleString("pt-BR", {
                          minimumFractionDigits: 2,
                        })}
                      </div>
                      <div className="text-slate-500">
                        Custo: R${" "}
                        {(order.internalCostCents / 100).toLocaleString(
                          "pt-BR",
                          { minimumFractionDigits: 2 }
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}

        {tab === "workflows" && data.workflows[0] && (
          <Card className="p-5">
            <WorkflowFlowEditor
              workflow={data.workflows[0]}
              sectors={data.sectors}
              onSaved={loadData}
            />
          </Card>
        )}

        {tab === "customers" && (
          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="p-5">
              <h2 className="mb-3 text-sm font-bold text-slate-900">
                Novo Cliente (Consentimentos LGPD + Código Verificação)
              </h2>
              <form onSubmit={handleCreateCustomer} className="space-y-3 text-xs">
                <input
                  required
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  placeholder="Nome completo / Empresa"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
                <input
                  type="email"
                  value={custEmail}
                  onChange={(e) => setCustEmail(e.target.value)}
                  placeholder="E-mail do cliente"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
                <input
                  value={custPhone}
                  onChange={(e) => setCustPhone(e.target.value)}
                  placeholder="WhatsApp (+5511999998888)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
                <div>
                  <label className="font-semibold text-slate-600">
                    Código de verificação (4 dígitos p/ ações sensíveis no portal)
                  </label>
                  <input
                    required
                    minLength={4}
                    maxLength={8}
                    value={custCode}
                    onChange={(e) => setCustCode(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                  />
                </div>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={custConsentEmail}
                    onChange={(e) => setCustConsentEmail(e.target.checked)}
                  />
                  Consentimento para notificações por E-mail
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={custConsentWa}
                    onChange={(e) => setCustConsentWa(e.target.checked)}
                  />
                  Consentimento para notificações via WhatsApp
                </label>
                <button
                  type="submit"
                  className="w-full rounded-xl bg-slate-900 py-2.5 font-semibold text-white"
                >
                  Cadastrar Cliente
                </button>
              </form>
            </Card>

            <Card className="p-5 lg:col-span-2">
              <h2 className="mb-3 text-sm font-bold text-slate-900">
                Clientes Cadastrados ({data.customers.length})
              </h2>
              <div className="space-y-2.5">
                {data.customers.map((c) => (
                  <div
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-900">{c.name}</div>
                      <div className="text-slate-500">
                        {c.email || "Sem e-mail"} • {c.phone || "Sem telefone"} •
                        Verificação: <span className="font-mono">{c.verificationCode}</span>
                      </div>
                    </div>
                    <div className="flex gap-1.5">
                      <Badge tone={c.consentEmail ? "success" : "neutral"}>
                        E-mail {c.consentEmail ? "ON" : "OFF"}
                      </Badge>
                      <Badge tone={c.consentWhatsapp ? "success" : "neutral"}>
                        WhatsApp {c.consentWhatsapp ? "ON" : "OFF"}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}

        {tab === "terminals" && (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="p-5">
              <h2 className="mb-3 text-sm font-bold text-slate-900">
                Autorizar Novo Terminal Compartilhado (/operacao)
              </h2>
              <form onSubmit={handleCreateTerminal} className="space-y-3 text-xs">
                <input
                  required
                  value={termName}
                  onChange={(e) => setTermName(e.target.value)}
                  placeholder="Nome do terminal (ex: Tablet Bancada Pintura)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    required
                    value={termCode}
                    onChange={(e) => setTermCode(e.target.value)}
                    placeholder="Código (ex: TERM-PINT-02)"
                    className="rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase"
                  />
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={termLogoutMin}
                    onChange={(e) => setTermLogoutMin(Number(e.target.value))}
                    placeholder="Auto-logout (min)"
                    className="rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full rounded-xl bg-slate-900 py-2.5 font-semibold text-white"
                >
                  Gerar Terminal Autorizado
                </button>
              </form>

              {createdTermSecret && (
                <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 font-mono text-xs text-amber-900">
                  {createdTermSecret}
                </div>
              )}

              <div className="mt-5 space-y-2">
                <div className="text-xs font-bold uppercase text-slate-500">
                  Terminais Ativos
                </div>
                {data.terminals.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-900">{t.name}</div>
                      <div className="font-mono text-slate-500">
                        {t.code} • Auto-logout: {t.autoLogoutMinutes} min
                      </div>
                    </div>
                    <Badge tone={t.active ? "success" : "danger"}>
                      {t.active ? "Autorizado" : "Revogado"}
                    </Badge>
                  </div>
                ))}
              </div>
            </Card>

            <Card className="p-5">
              <h2 className="mb-3 text-sm font-bold text-slate-900">
                Usuários e Operadores com PIN ({data.users.length})
              </h2>
              <div className="space-y-2 text-xs">
                {data.users.map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center justify-between rounded-xl border border-slate-200 p-3"
                  >
                    <div>
                      <div className="font-bold text-slate-900">{u.name}</div>
                      <div className="text-slate-500">{u.email}</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Badge tone="info">{u.role}</Badge>
                      {u.hasPin && <Badge tone="success">PIN ativo</Badge>}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}

        {tab === "branding" && (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="p-5 space-y-3 text-xs">
              <h2 className="text-sm font-bold text-slate-900">
                White-Label do Portal do Cliente e TV
              </h2>
              <div>
                <label className="font-semibold text-slate-600">
                  Nome exibido ao cliente
                </label>
                <input
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-600">
                  URL do Logotipo (opcional)
                </label>
                <input
                  value={brandLogo}
                  onChange={(e) => setBrandLogo(e.target.value)}
                  placeholder="https://..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-600">
                    Cor Primária
                  </label>
                  <input
                    type="color"
                    value={brandPrimary}
                    onChange={(e) => setBrandPrimary(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-600">
                    Cor de Destaque
                  </label>
                  <input
                    type="color"
                    value={brandAccent}
                    onChange={(e) => setBrandAccent(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300"
                  />
                </div>
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => handleSaveBranding(false)}
                  className="flex-1 rounded-xl bg-slate-900 py-2.5 font-semibold text-white"
                >
                  Salvar White-Label
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveBranding(true)}
                  className="rounded-xl border border-slate-300 px-3 py-2.5 font-semibold text-slate-700"
                >
                  Rotacionar Token TV
                </button>
              </div>
              {rotatedTvToken && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 font-mono text-amber-900">
                  Novo token TV: {rotatedTvToken} → /tv?token={rotatedTvToken}
                </div>
              )}
            </Card>

            <Card className="p-5 space-y-4">
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Radio className="h-4 w-4 text-sky-600" /> Status Real das
                Integrações (Sem Simulação)
              </h2>
              <div className="space-y-2 text-xs">
                {[
                  {
                    name: "Inngest Cloud (Eventos Duráveis)",
                    active: data.integrations.inngest,
                    hint: "Quando não configurado em dev, o Transactional Outbox usa o mesmo consumidor idempotente local.",
                  },
                  {
                    name: "WhatsApp Business Platform",
                    active: data.integrations.whatsapp,
                    hint: "Exige WHATSAPP_ACCESS_TOKEN e WHATSAPP_PHONE_NUMBER_ID.",
                  },
                  {
                    name: "E-mail Transacional",
                    active: data.integrations.email,
                    hint: "Exige SMTP_HOST, SMTP_USER, SMTP_PASS, EMAIL_FROM e EMAIL_RELAY_WEBHOOK_URL.",
                  },
                  {
                    name: "Web Push (VAPID)",
                    active: data.integrations.webPush,
                    hint: "Exige VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY e VAPID_SUBJECT.",
                  },
                  {
                    name: "Activepieces (Camada Opcional)",
                    active: data.integrations.activepieces,
                    hint: "Opcional via ACTIVEPIECES_WEBHOOK_URL. Nunca é fonte de verdade.",
                  },
                ].map((item) => (
                  <div
                    key={item.name}
                    className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 p-3"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">
                        {item.name}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {item.hint}
                      </div>
                    </div>
                    <Badge tone={item.active ? "success" : "warning"}>
                      {item.active ? (
                        <>
                          <CheckCircle2 className="h-3 w-3" /> Configurado
                        </>
                      ) : (
                        <>
                          <AlertCircle className="h-3 w-3" /> Pendente
                        </>
                      )}
                    </Badge>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}
      </main>
    </div>
  );
}
