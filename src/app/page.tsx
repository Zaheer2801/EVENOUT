import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import Link from "next/link";

export default async function Home() {
  const session = await getServerSession(authOptions);
  if (session) redirect("/dashboard");

  return (
    <main className="min-h-screen bg-gradient-to-br from-slate-900 via-purple-950 to-slate-900 flex flex-col items-center justify-center p-6">
      {/* Hero */}
      <div className="max-w-2xl text-center space-y-6">
        <div className="inline-flex items-center gap-2 bg-purple-500/20 border border-purple-500/30 rounded-full px-4 py-1.5 text-sm text-purple-300">
          <span className="w-2 h-2 rounded-full bg-purple-400 animate-pulse" />
          Receipt-first expense splitting
        </div>

        <h1 className="text-5xl sm:text-7xl font-bold text-white tracking-tight">
          Even<span className="text-purple-400">Out</span>
        </h1>

        <p className="text-xl text-slate-300 leading-relaxed">
          Upload a receipt, assign line items in seconds, and split expenses
          fairly — without the tedious one-by-one wizard.
        </p>

        <div className="flex flex-col sm:flex-row gap-4 justify-center pt-4">
          <Link
            href="/register"
            className="px-8 py-3 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-semibold transition-colors"
          >
            Get started free
          </Link>
          <Link
            href="/login"
            className="px-8 py-3 rounded-xl border border-white/20 hover:bg-white/10 text-white font-semibold transition-colors"
          >
            Sign in
          </Link>
        </div>
      </div>

      {/* Feature grid */}
      <div className="mt-24 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 max-w-5xl w-full">
        {[
          {
            icon: "📸",
            title: "Snap & Split",
            desc: "Upload a receipt photo. OCR extracts every line item automatically.",
          },
          {
            icon: "⚡",
            title: "Quick Split",
            desc: "One tap to split the whole bill evenly. Done in 5 seconds.",
          },
          {
            icon: "🎯",
            title: "Tap-to-Assign",
            desc: "Grid view — assign multiple items to multiple people at once.",
          },
          {
            icon: "🔁",
            title: "Recurring Bills",
            desc: "Set up rent, WiFi, subscriptions. Auto-charges every cycle.",
          },
          {
            icon: "💡",
            title: "Smart Rules",
            desc: "\"Milk → always split with roommates.\" Rules auto-assign items.",
          },
          {
            icon: "📊",
            title: "Spend Insights",
            desc: "Category breakdowns and monthly trends per person.",
          },
          {
            icon: "🤝",
            title: "Settle Up",
            desc: "Debt simplification collapses circular debts into fewest transfers.",
          },
          {
            icon: "🔔",
            title: "Notifications",
            desc: "Push, email, and WhatsApp alerts for every split and payment.",
          },
        ].map((f) => (
          <div
            key={f.title}
            className="bg-white/5 border border-white/10 rounded-2xl p-5 space-y-2"
          >
            <span className="text-2xl">{f.icon}</span>
            <h3 className="text-white font-semibold">{f.title}</h3>
            <p className="text-slate-400 text-sm">{f.desc}</p>
          </div>
        ))}
      </div>

      <p className="mt-16 text-slate-600 text-sm">
        © {new Date().getFullYear()} EvenOut. Split fair, live easy.
      </p>
    </main>
  );
}
