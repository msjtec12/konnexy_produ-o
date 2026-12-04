import Link from "next/link";
import {
  Building2,
  ClipboardCheck,
  Factory,
  MonitorPlay,
  PackageCheck,
  ShieldCheck,
  ArrowRight,
} from "lucide-react";

const IS_DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === "true";

const ENVIRONMENTS = [
  {
    href: "/admin",
    title: "/admin — Administração & Fluxos",
    role: "Gestor & Comercial",
    description:
      "Pedidos comerciais, cadastro de clientes com consentimentos, terminais autorizados, white-label e editor visual React Flow (etapas internas → públicas).",
    icon: Building2,
    color: "from-slate-900 to-slate-700",
    hint: IS_DEMO ? "Demo: admin@aurora.com.br" : "Acesso restrito corporativo",
  },
  {
    href: "/supervisor",
    title: "/supervisor — Torre de Controle",
    role: "Supervisor Operacional",
    description:
      "Kanban de ordens, capacidade por setor, resolução de bloqueios, qualidade/retrabalho, calendário de entregas e KPIs reais com polling inteligente.",
    icon: ClipboardCheck,
    color: "from-sky-700 to-sky-500",
    hint: IS_DEMO ? "Demo: supervisor@aurora.com.br" : "Gestão operacional",
  },
  {
    href: "/operacao",
    title: "/operacao — Modo Operacional PWA",
    role: "Funcionários / Chão de Fábrica",
    description:
      "Mobile-first, botões grandes e alto contraste, PIN em terminal autorizado, troca rápida, QR Code por câmera e fila offline em IndexedDB.",
    icon: Factory,
    color: "from-amber-600 to-orange-500",
    hint: IS_DEMO ? "Terminal TERM-FABRICA-01 • PIN" : "Terminal autorizado + PIN",
  },
  {
    href: IS_DEMO ? "/acompanhar/aurora-demo-token-2026" : "/admin",
    title: "/acompanhar/[token] — Portal do Cliente",
    role: "Cliente Final (White-Label)",
    description:
      "Rastreamento estilo e-commerce com etapas públicas reais, fotos autorizadas, aprovação de projeto, confirmação de entrega e pesquisa de satisfação.",
    icon: PackageCheck,
    color: "from-emerald-600 to-teal-500",
    hint: IS_DEMO ? "Link demo disponível" : "Acesso via link seguro individual",
  },
  {
    href: "/tv",
    title: "/tv — Painel Televisor 16:9",
    role: "Fábrica / Read-Only",
    description:
      "Tipografia gigante de alto contraste, atualização automática, ordens prioritárias, capacidade por setor, alertas operacionais e entregas programadas.",
    icon: MonitorPlay,
    color: "from-violet-700 to-indigo-600",
    hint: "Token de TV dedicado ou sessão",
  },
  {
    href: "/master",
    title: "/master — Konnexy Master",
    role: "Administração Multi-Tenant",
    description:
      "Governança multi-empresa, provisionamento de tenants, planos, isolamento e monitoramento de eventos Outbox/Inngest.",
    icon: ShieldCheck,
    color: "from-rose-700 to-pink-600",
    hint: "Governança da plataforma",
  },
];

export default function HomePage() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-7xl px-6 py-14">
        <div className="mb-12 max-w-3xl">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-500/10 px-3.5 py-1 text-xs font-semibold tracking-wide text-sky-300">
            KONNEXY PRODUÇÃO • ARQUITETURA OPERACIONAL MULTI-PERFIL
          </div>
          <h1 className="text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
            6 ambientes reais, um único motor transacional de produção.
          </h1>
          <p className="mt-4 text-base text-slate-300">
            Cada público opera na interface desenhada para o seu fluxo — do
            pedido comercial e mapeamento visual React Flow ao tablet de chão de
            fábrica offline-first e portal white-label do cliente final.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {ENVIRONMENTS.map((env) => {
            const Icon = env.icon;
            return (
              <Link
                key={env.href}
                href={env.href}
                className="group flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/90 p-6 transition hover:-translate-y-0.5 hover:border-sky-500/60 hover:bg-slate-900"
              >
                <div>
                  <div
                    className={`mb-4 inline-flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow ${env.color}`}
                  >
                    <Icon className="h-6 w-6" />
                  </div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-sky-400">
                    {env.role}
                  </div>
                  <h2 className="mt-1 text-lg font-bold text-white">
                    {env.title}
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-slate-300">
                    {env.description}
                  </p>
                </div>

                <div className="mt-6 flex items-center justify-between border-t border-slate-800 pt-4">
                  <span className="text-xs font-mono text-slate-400">
                    {env.hint}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-sky-400 group-hover:translate-x-0.5 transition">
                    Abrir <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </main>
  );
}
