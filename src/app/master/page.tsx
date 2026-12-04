"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Building2, LogOut, Plus, ShieldCheck } from "lucide-react";
import { LoginGate } from "@/components/auth/LoginGate";
import { Badge, Card } from "@/components/ui/primitives";

interface MasterOverview {
  tenants: Array<{
    id: string;
    name: string;
    slug: string;
    plan: string;
    active: boolean;
    primaryColor: string;
    accentColor: string;
    createdAt: string;
    _count: {
      users: number;
      productionOrders: number;
      commercialOrders: number;
      terminals: number;
      issues: number;
    };
  }>;
  platformHealth: {
    totalTenants: number;
    activeTenants: number;
    totalOutboxPending: number;
    totalOutboxFailed: number;
  };
}

export default function MasterPage() {
  const [data, setData] = useState<MasterOverview | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [plan, setPlan] = useState<"STARTER" | "PRO" | "ENTERPRISE">("PRO");
  const [adminName, setAdminName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("Empresa@2026");

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/master/tenants", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        setAuthRequired(true);
        setData(null);
      } else if (res.ok) {
        setAuthRequired(false);
        setData(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleCreateTenant(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch("/api/master/tenants", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        slug,
        plan,
        adminName,
        adminEmail,
        adminPassword,
      }),
    });
    const body = await res.json();
    if (!res.ok) {
      setFeedback(`Erro: ${body.error}`);
      return;
    }
    setFeedback(
      `Empresa ${body.tenant.name} criada! Admin: ${body.adminEmail} • Token TV: ${body.tvToken}`
    );
    setName("");
    setSlug("");
    setAdminName("");
    setAdminEmail("");
    loadData();
  }

  async function handleToggleTenant(tenantId: string, active: boolean) {
    const res = await fetch("/api/master/tenants", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tenantId, active }),
    });
    if (res.ok) loadData();
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setAuthRequired(true);
    setData(null);
  }

  if (authRequired) {
    const isDemo = process.env.NEXT_PUBLIC_DEMO_MODE === "true";
    return (
      <LoginGate
        title="Konnexy Master"
        subtitle="Administração multi-tenant da plataforma (/master)"
        defaultEmail={isDemo ? "master@konnexy.com.br" : ""}
        defaultPassword={isDemo ? "Konnexy@2026" : ""}
        accentClass="bg-rose-700 hover:bg-rose-600"
        onSuccess={loadData}
        extraHint={
          isDemo ? "Modo demonstração ativo: master@konnexy.com.br" : undefined
        }
      />
    );
  }

  if (loading || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        Carregando console Konnexy Master...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-slate-950 text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-600">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-extrabold">
                Konnexy Master — Governança Multi-Tenant
              </h1>
              <p className="text-xs text-slate-400">
                Isolamento por empresa, provisionamento e saúde de eventos
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <Link
              href="/"
              className="rounded-lg bg-slate-800 px-3 py-1.5 font-semibold text-slate-200"
            >
              Início
            </Link>
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-600/20 px-3 py-1.5 font-semibold text-rose-200"
            >
              <LogOut className="h-3.5 w-3.5" /> Sair
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-6 py-6">
        <div className="grid gap-4 sm:grid-cols-4">
          <Card className="p-4">
            <div className="text-xs font-semibold text-slate-500">
              Total Empresas
            </div>
            <div className="mt-1 text-2xl font-extrabold text-slate-900">
              {data.platformHealth.totalTenants}
            </div>
          </Card>
          <Card className="p-4">
            <div className="text-xs font-semibold text-slate-500">
              Empresas Ativas
            </div>
            <div className="mt-1 text-2xl font-extrabold text-emerald-700">
              {data.platformHealth.activeTenants}
            </div>
          </Card>
          <Card className="p-4">
            <div className="text-xs font-semibold text-slate-500">
              Outbox Pendente
            </div>
            <div className="mt-1 text-2xl font-extrabold text-amber-600">
              {data.platformHealth.totalOutboxPending}
            </div>
          </Card>
          <Card className="p-4">
            <div className="text-xs font-semibold text-slate-500">
              Outbox com Falha
            </div>
            <div className="mt-1 text-2xl font-extrabold text-rose-600">
              {data.platformHealth.totalOutboxFailed}
            </div>
          </Card>
        </div>

        {feedback && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900">
            {feedback}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="p-5">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
              <Plus className="h-4 w-4 text-rose-600" /> Provisionar Nova Empresa
            </h2>
            <form onSubmit={handleCreateTenant} className="space-y-3 text-xs">
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Razão / Nome da Empresa"
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
              <input
                required
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase())}
                placeholder="slug-empresa (ex: metalurgica-sol)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
              <select
                value={plan}
                onChange={(e) =>
                  setPlan(e.target.value as "STARTER" | "PRO" | "ENTERPRISE")
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              >
                <option value="STARTER">STARTER</option>
                <option value="PRO">PRO</option>
                <option value="ENTERPRISE">ENTERPRISE</option>
              </select>
              <input
                required
                value={adminName}
                onChange={(e) => setAdminName(e.target.value)}
                placeholder="Nome do Admin Inicial"
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
              <input
                required
                type="email"
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                placeholder="admin@novaempresa.com.br"
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
              <input
                required
                type="password"
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                placeholder="Senha inicial"
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
              <button
                type="submit"
                className="w-full rounded-xl bg-rose-700 py-2.5 font-bold text-white hover:bg-rose-600"
              >
                Criar Tenant Isolado
              </button>
            </form>
          </Card>

          <Card className="p-5 lg:col-span-2">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-bold text-slate-900">
              <Building2 className="h-4 w-4 text-slate-700" /> Empresas
              Cadastradas ({data.tenants.length})
            </h2>
            <div className="space-y-3">
              {data.tenants.map((t) => (
                <div
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-4 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        {t.name}
                      </span>
                      <Badge tone="info">{t.plan}</Badge>
                      <Badge tone={t.active ? "success" : "danger"}>
                        {t.active ? "Ativa" : "Suspensa"}
                      </Badge>
                    </div>
                    <div className="mt-1 font-mono text-slate-500">
                      slug: {t.slug} • {t._count.users} usuários •{" "}
                      {t._count.productionOrders} OPs • {t._count.terminals}{" "}
                      terminais • {t._count.issues} ocorrências
                    </div>
                  </div>
                  <button
                    onClick={() => handleToggleTenant(t.id, !t.active)}
                    className="rounded-xl border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {t.active ? "Suspender" : "Reativar"}
                  </button>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </main>
    </div>
  );
}
